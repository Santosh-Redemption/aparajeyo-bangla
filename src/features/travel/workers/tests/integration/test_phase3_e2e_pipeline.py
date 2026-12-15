"""End-to-end Phase 3 -> Phase 2 -> Phase 1 integration verification."""

from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
import uuid
import zlib
from collections.abc import Iterator, Sequence
from datetime import date
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import httpx
import psycopg
import pytest
import respx
from psycopg.rows import DictRow, dict_row

from travel_photo_sync.commons import COMMONS_API, HttpCommonsClient
from travel_photo_sync.s3_store import GaragePhotoStore, S3Config
from travel_photo_sync.sync import sync_travel_photos
from travel_poi_import.osm_ingest import parse_overpass_elements
from travel_poi_import.pipeline import import_travel_candidates
from travel_shared.cache import get_travel_epoch
from travel_shared.config import TRAVEL_ROOT
from travel_video_match.match import match_travel_videos
from travel_youtube_index.client import PlaylistItemsPage, YouTubeVideoMetadata
from travel_youtube_index.index import index_travel_channels

pytestmark = pytest.mark.integration

DEFAULT_PG_ADMIN_URL = "postgresql://travel@127.0.0.1:55434/postgres?sslmode=disable"
DEFAULT_VALKEY_URL = "valkey://127.0.0.1:56381/0"
DEFAULT_GARAGE_ENDPOINT = "http://127.0.0.1:53900"
DEFAULT_IMGPROXY_URL = "http://127.0.0.1:58080"
DEFAULT_S3_BUCKET = "travel-media"
DEFAULT_S3_KEY_ID = "GK0102030405060708090a0b0c"
DEFAULT_S3_SECRET = "1112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30"
DEFAULT_IMGPROXY_KEY_HEX = "0101010101010101010101010101010101010101010101010101010101010101"
DEFAULT_IMGPROXY_SALT_HEX = "0202020202020202020202020202020202020202020202020202020202020202"


def _make_png(width: int = 400, height: int = 300) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    row = b"\x00" + (b"\x14\x66\x99\xff" * width)
    idat = zlib.compress(row * height)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


class _FakeE2EYouTubeClient:
    def __init__(self, playlist_id: str, video: YouTubeVideoMetadata) -> None:
        self._playlist_id = playlist_id
        self._video = video

    def list_playlist_items(
        self, playlist_id: str, page_token: str | None = None
    ) -> PlaylistItemsPage:
        if playlist_id == self._playlist_id and page_token is None:
            return PlaylistItemsPage(video_ids=[self._video.video_id], next_page_token=None)
        return PlaylistItemsPage(video_ids=[], next_page_token=None)

    def list_videos(self, video_ids: Sequence[str]) -> list[YouTubeVideoMetadata]:
        return [self._video] if self._video.video_id in video_ids else []


def _with_database(base_url: str, db_name: str) -> str:
    parsed = urlparse(base_url)
    return urlunparse(parsed._replace(path=f"/{db_name}"))


def _run_travel_migrations(db_url: str) -> None:
    bun = shutil.which("bun")
    if bun is None:
        raise RuntimeError("bun is required for Phase 3 E2E integration verification")
    script = str(Path(TRAVEL_ROOT) / "scripts" / "migrate.ts")
    for cmd_name in ("bootstrap-baseline", "up"):
        subprocess.run([bun, "run", script, cmd_name, db_url], check=True, timeout=60)  # noqa: S603


@pytest.fixture
def e2e_env() -> Iterator[tuple[psycopg.Connection[DictRow], str]]:
    admin_url = os.environ.get("TRAVEL_TEST_PG_URL", DEFAULT_PG_ADMIN_URL)
    db_name = f"travel_e2e_test_{uuid.uuid4().hex[:10]}"
    test_url = _with_database(admin_url, db_name)

    with psycopg.Connection[DictRow].connect(
        admin_url, row_factory=dict_row, autocommit=True
    ) as admin_conn:
        admin_conn.execute(f'CREATE DATABASE "{db_name}"')

    try:
        _run_travel_migrations(test_url)
        conn = psycopg.Connection[DictRow].connect(test_url, row_factory=dict_row, autocommit=False)
        try:
            with conn.transaction(), conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.geo_districts (id, name_en, name_bn, geom)
                    VALUES (
                      'BD3026', 'Dhaka', 'ঢাকা',
                      ST_GeomFromEWKT(
                        'SRID=4326;MULTIPOLYGON(((90.3 23.6,90.5 23.6,90.5 23.9,'
                        '90.3 23.9,90.3 23.6)))'
                      )
                    )
                    """
                )
                cur.execute(
                    """
                    INSERT INTO public.geo_upazilas (id, district_id, name_en, name_bn, geom)
                    VALUES (
                      'BD30260038', 'BD3026', 'Keraniganj', 'কেরাণীগঞ্জ',
                      ST_GeomFromEWKT(
                        'SRID=4326;MULTIPOLYGON(((90.35 23.70,90.42 23.70,90.42 23.75,'
                        '90.35 23.75,90.35 23.70)))'
                      )
                    )
                    """
                )
            yield conn, test_url
        finally:
            conn.close()
    finally:
        with psycopg.Connection[DictRow].connect(
            admin_url, row_factory=dict_row, autocommit=True
        ) as admin_conn:
            admin_conn.execute(
                """
                SELECT pg_terminate_backend(pid)
                FROM pg_stat_activity
                WHERE datname = %s AND pid <> pg_backend_pid()
                """,
                (db_name,),
            )
            admin_conn.execute(f'DROP DATABASE IF EXISTS "{db_name}"')


def test_full_phase3_to_hono_api_and_imgproxy_e2e(
    e2e_env: tuple[psycopg.Connection[DictRow], str],
) -> None:
    conn, test_db_url = e2e_env
    valkey_url = os.environ.get("TRAVEL_TEST_VALKEY_URL", DEFAULT_VALKEY_URL)
    imgproxy_base = os.environ.get("IMGPROXY_TEST_URL", DEFAULT_IMGPROXY_URL)
    bucket = os.environ.get("TRAVEL_TEST_S3_BUCKET", DEFAULT_S3_BUCKET)
    s3_store = GaragePhotoStore(
        S3Config(
            endpoint=os.environ.get("GARAGE_TEST_S3_URL", DEFAULT_GARAGE_ENDPOINT),
            region="garage",
            bucket=bucket,
            access_key_id=os.environ.get("TRAVEL_TEST_S3_ACCESS_KEY_ID", DEFAULT_S3_KEY_ID),
            secret_access_key=os.environ.get("TRAVEL_TEST_S3_SECRET", DEFAULT_S3_SECRET),
        )
    )

    # 1. Import OSM Travel POI.
    candidates, rejects = parse_overpass_elements(
        [
            {
                "type": "node",
                "id": 8801001,
                "lat": 23.7189,
                "lon": 90.3881,
                "tags": {
                    "historic": "fort",
                    "name": "Lalbagh Fort",
                    "name:bn": "লালবাগ কেল্লা",
                    "wikimedia_commons": "File:Lalbagh_E2E_Fort.png",
                    "best_seasons": "winter,year_round",
                    "fee": "yes",
                    "charge": "20 BDT",
                },
            }
        ]
    )
    import_res = import_travel_candidates(
        conn,
        candidates=[
            type(candidates[0])(
                source=candidates[0].source,
                source_id=candidates[0].source_id,
                name_en=candidates[0].name_en,
                name_bn=candidates[0].name_bn,
                category=candidates[0].category,
                lng=candidates[0].lng,
                lat=candidates[0].lat,
                tags=candidates[0].tags,
                source_license=candidates[0].source_license,
                source_confidence=candidates[0].source_confidence,
                is_featured=True,
                district_id=candidates[0].district_id,
                upazila_id=candidates[0].upazila_id,
            )
        ],
        rejected=rejects,
        valkey_url=valkey_url,
    )
    assert import_res.inserted_count == 1

    # 2. Sync verified free-license Wikimedia photo into Garage S3.
    png_bytes = _make_png(400, 300)
    media_url = "https://commons-test.example.test/e2e/lalbagh_fort.png"
    with respx.mock(assert_all_called=True) as mock_router:
        mock_router.get(COMMONS_API).mock(
            return_value=httpx.Response(
                200,
                json={
                    "query": {
                        "pages": [
                            {
                                "title": "File:Lalbagh E2E Fort.png",
                                "imageinfo": [
                                    {
                                        "thumburl": media_url,
                                        "thumbwidth": 400,
                                        "thumbheight": 300,
                                        "mime": "image/png",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC BY-SA 4.0"},
                                            "LicenseUrl": {
                                                "value": "https://creativecommons.org/licenses/by-sa/4.0/"
                                            },
                                            "Artist": {"value": "E2E Photographer"},
                                        },
                                    }
                                ],
                            }
                        ]
                    }
                },
            )
        )
        mock_router.get(media_url).mock(
            return_value=httpx.Response(
                200, content=png_bytes, headers={"Content-Type": "image/png"}
            )
        )
        with HttpCommonsClient() as commons:
            photo_res = sync_travel_photos(
                conn,
                s3_store,
                commons,
                max_places=10,
                valkey_url=valkey_url,
            )
    assert photo_res.photos_inserted == 1

    # 3. Index active Travel YouTube channel.
    channel_id = "UCtravelE2e0000000000001"
    playlist_id = "UUtravelE2e0000000000001"
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.youtube_channels (
              channel_id, uploads_playlist_id, title, overlay_type, is_active
            )
            VALUES (%s, %s, 'Bangladesh Heritage Travel', 'travel', true)
            """,
            (channel_id, playlist_id),
        )

    yt_video = YouTubeVideoMetadata(
        video_id="vidE2e00001",
        channel_id=channel_id,
        title="Lalbagh Fort Dhaka Complete Tour",
        description="0:00 Intro\n02:15 Lalbagh Fort Dhaka Heritage Tour",
        published_at="2026-12-01T10:00:00Z",
        duration_seconds=720,
        view_count=12500,
        privacy_status="public",
        embeddable=True,
        is_available=True,
    )
    run_date = date(2026, 12, 15)
    idx_res = index_travel_channels(
        conn,
        _FakeE2EYouTubeClient(playlist_id, yt_video),
        bst_date_override=run_date,
        valkey_url=valkey_url,
    )
    assert idx_res.videos_new == 1

    # 4. Run bilingual video-to-POI matcher.
    epoch_before_match = get_travel_epoch(valkey_url)
    match_res = match_travel_videos(conn, valkey_url=valkey_url)
    assert match_res.auto_approved_count == 1
    assert match_res.epoch is not None
    assert match_res.epoch >= epoch_before_match + 1

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT id::text AS id, wikimedia_s3_keys, youtube_video_ids
            FROM public.places
            WHERE overlay_type = 'travel' AND source_id = 'node/8801001'
            """
        )
        place_row = cur.fetchone()
        assert place_row is not None
        place_id = str(place_row["id"])
        assert len(place_row["wikimedia_s3_keys"]) == 1
        assert place_row["youtube_video_ids"] == ["vidE2e00001"]
        stored_s3_key = str(place_row["wikimedia_s3_keys"][0])

        cur.execute(
            "SELECT youtube_view_count FROM ugc.place_stats WHERE place_id = %s::uuid",
            (place_id,),
        )
        stats_row = cur.fetchone()
        assert stats_row is not None
        assert stats_row["youtube_view_count"] == 12500

    # 5. Live Bun Hono API verification (PostGIS + Valkey + ImgproxySigner).
    bun = shutil.which("bun")
    assert bun is not None
    probe_script = """
import assert from "node:assert/strict";
import { createTravelApp } from "./src/features/travel/api/app";
import { systemClock } from "./src/features/travel/api/clock";
import { createPgPool } from "./src/features/travel/api/db";
import { loadGeoDirectory } from "./src/features/travel/api/geo";
import { createImgproxySigner } from "./src/features/travel/api/imgproxy";
import { createPgTravelRepository } from "./src/features/travel/api/repository";
import {
  createValkeyRateLimiter,
  createValkeyTravelCache,
  createRespClient,
} from "./src/features/travel/api/valkey";

const sql = createPgPool(process.env.E2E_PG_URL);
const resp = createRespClient(process.env.E2E_VALKEY_URL);
try {
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f",
    },
    geo: loadGeoDirectory(),
    repo: createPgTravelRepository(sql, systemClock),
    cache: createValkeyTravelCache(resp),
    signer: createImgproxySigner({
      baseUrl: process.env.E2E_IMGPROXY_URL,
      keyHex: process.env.E2E_IMGPROXY_KEY,
      saltHex: process.env.E2E_IMGPROXY_SALT,
      bucket: process.env.E2E_S3_BUCKET,
    }),
    clock: systemClock,
    rateLimiter: createValkeyRateLimiter(resp),
  });

  const pinsRes = await app.request("/api/v1/pins?overlay=travel");
  assert.equal(pinsRes.status, 200);
  const pins = await pinsRes.json();
  assert.equal(pins.metadata.total_count, 1);
  assert.equal(pins.features[0].properties.has_video, true);
  assert.equal(pins.features[0].properties.view_count, 12500);

  const detailRes = await app.request(`/api/v1/pins/travel/${process.env.E2E_PLACE_ID}`);
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.deepEqual(detail.youtube_video_ids, ["vidE2e00001"]);
  assert.equal(detail.view_count, 12500);
  assert.equal(detail.photos.length, 1);
  console.log(JSON.stringify({ thumbUrl: detail.photos[0].thumb_url, url: detail.photos[0].url }));
} finally {
  await sql.end({ timeout: 5 });
  await resp.quit();
}
"""
    probe_env = os.environ | {
        "E2E_PG_URL": test_db_url,
        "E2E_VALKEY_URL": valkey_url,
        "E2E_IMGPROXY_URL": imgproxy_base,
        "E2E_IMGPROXY_KEY": os.environ.get("IMGPROXY_KEY", DEFAULT_IMGPROXY_KEY_HEX),
        "E2E_IMGPROXY_SALT": os.environ.get("IMGPROXY_SALT", DEFAULT_IMGPROXY_SALT_HEX),
        "E2E_S3_BUCKET": bucket,
        "E2E_PLACE_ID": place_id,
    }
    proc = subprocess.run(  # noqa: S603
        [bun, "-e", probe_script],
        cwd=str(Path(TRAVEL_ROOT).parents[2]),
        env=probe_env,
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    assert proc.returncode == 0, f"bun failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    probe_out = json.loads(proc.stdout.strip().splitlines()[-1])
    thumb_url = str(probe_out["thumbUrl"])

    img_resp = httpx.get(thumb_url, headers={"Accept": "image/webp"}, timeout=10.0)
    assert img_resp.status_code == 200
    assert "image/webp" in img_resp.headers.get("Content-Type", "")
    assert img_resp.content[:4] == b"RIFF"
    assert img_resp.content[8:12] == b"WEBP"

    s3_store.delete_object(stored_s3_key)
