"""Live integration tests for `travel_photo_sync` against PostGIS, Valkey, Garage S3, imgproxy."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import shutil
import struct
import subprocess
import uuid
import zlib
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import httpx
import psycopg
import pytest
import respx
from psycopg.rows import DictRow, dict_row

from travel_photo_sync.commons import COMMONS_API, HttpCommonsClient
from travel_photo_sync.purge import purge_nonfree_photos
from travel_photo_sync.s3_store import GaragePhotoStore, S3Config
from travel_photo_sync.sync import sync_travel_photos
from travel_shared.cache import get_travel_epoch
from travel_shared.config import TRAVEL_ROOT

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
    row = b"\x00" + (b"\x10\x70\xc0\xff" * width)
    idat = zlib.compress(row * height)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def _sign_imgproxy_url(base_url: str, bucket: str, s3_key: str, width: int = 320) -> str:
    key = bytes.fromhex(os.environ.get("IMGPROXY_KEY", DEFAULT_IMGPROXY_KEY_HEX))
    salt = bytes.fromhex(os.environ.get("IMGPROXY_SALT", DEFAULT_IMGPROXY_SALT_HEX))
    processing_path = f"/rs:fit:{width}:0/plain/s3://{bucket}/{s3_key}"
    mac = hmac.new(key, salt + processing_path.encode("utf-8"), hashlib.sha256).digest()
    sig = base64.urlsafe_b64encode(mac).rstrip(b"=").decode("ascii")
    return f"{base_url.rstrip('/')}/{sig}{processing_path}"


def _with_database(base_url: str, db_name: str) -> str:
    parsed = urlparse(base_url)
    return urlunparse(parsed._replace(path=f"/{db_name}"))


def _run_travel_migrations(db_url: str) -> None:
    bun = shutil.which("bun")
    if bun is None:
        raise RuntimeError("bun is required to run src/features/travel/scripts/migrate.ts")
    script = str(Path(TRAVEL_ROOT) / "scripts" / "migrate.ts")
    for cmd_name in ("bootstrap-baseline", "up"):
        subprocess.run([bun, "run", script, cmd_name, db_url], check=True, timeout=60)  # noqa: S603


@pytest.fixture
def live_photo_env() -> Iterator[psycopg.Connection[DictRow]]:
    admin_url = os.environ.get("TRAVEL_TEST_PG_URL", DEFAULT_PG_ADMIN_URL)
    db_name = f"travel_photo_test_{uuid.uuid4().hex[:10]}"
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
            yield conn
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


def test_sync_and_purge_with_real_postgis_garage_valkey_and_imgproxy(
    live_photo_env: psycopg.Connection[DictRow],
) -> None:
    conn = live_photo_env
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

    place_id = "7a7e1001-0000-4000-8000-000000000001"
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.places (
              id, overlay_type, source, source_id, district_id, geom,
              name_en, name_bn, name_norm, name_roman, category, cuisines,
              tags, source_license, publish_state
            )
            VALUES (
              %s::uuid, 'travel', 'osm', 'node/1001', 'BD3026',
              ST_SetSRID(ST_MakePoint(90.3881, 23.7189), 4326),
              'Lalbagh Fort', 'লালবাগ কেল্লা', 'lalbagh fort', 'lalbagh fort',
              'heritage_historical', '{}'::text[],
              '{"wikimedia_commons": "File:Lalbagh_Fort_Dhaka.jpg",
                "wikimedia_commons_candidates": ["File:NonFree_Restricted.jpg"],
                "best_seasons": ["winter"]}'::jsonb,
              'ODbL-1.0', 'published'
            )
            """,
            (place_id,),
        )

    png_bytes = _make_png(400, 300)
    free_media_url = "https://commons-test.example.test/media/lalbagh_400.png"
    before_epoch = get_travel_epoch(valkey_url)

    with respx.mock(assert_all_called=True) as mock_router:
        mock_router.get(COMMONS_API).mock(
            side_effect=[
                httpx.Response(
                    200,
                    json={
                        "query": {
                            "pages": [
                                {
                                    "title": "File:Lalbagh Fort Dhaka.jpg",
                                    "imageinfo": [
                                        {
                                            "thumburl": free_media_url,
                                            "thumbwidth": 400,
                                            "thumbheight": 300,
                                            "mime": "image/png",
                                            "extmetadata": {
                                                "LicenseShortName": {"value": "CC BY-SA 4.0"},
                                                "LicenseUrl": {
                                                    "value": "https://creativecommons.org/licenses/by-sa/4.0/"
                                                },
                                                "Artist": {"value": "Imam Contributor"},
                                            },
                                        }
                                    ],
                                }
                            ]
                        }
                    },
                ),
                httpx.Response(
                    200,
                    json={
                        "query": {
                            "pages": [
                                {
                                    "title": "File:NonFree Restricted.jpg",
                                    "imageinfo": [
                                        {
                                            "thumburl": "https://commons-test.example.test/media/blocked.png",
                                            "thumbwidth": 400,
                                            "thumbheight": 300,
                                            "mime": "image/png",
                                            "extmetadata": {
                                                "LicenseShortName": {"value": "CC BY-NC 4.0"},
                                                "Artist": {"value": "Blocked Author"},
                                            },
                                        }
                                    ],
                                }
                            ]
                        }
                    },
                ),
            ]
        )
        mock_router.get(free_media_url).mock(
            return_value=httpx.Response(
                200, content=png_bytes, headers={"Content-Type": "image/png"}
            )
        )

        with HttpCommonsClient() as commons:
            sync_summary = sync_travel_photos(
                conn,
                s3_store,
                commons,
                max_places=10,
                max_photos_per_place=5,
                valkey_url=valkey_url,
            )

    assert sync_summary.photos_inserted == 1
    assert sync_summary.photos_rejected == 1
    assert sync_summary.epoch is not None
    assert sync_summary.epoch >= before_epoch + 1

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT s3_key, source, source_page_url, license, author
            FROM public.place_photos
            WHERE place_id = %s::uuid
            """,
            (place_id,),
        )
        photo_rows = cur.fetchall()
        assert len(photo_rows) == 1
        stored_key = str(photo_rows[0]["s3_key"])
        assert photo_rows[0]["source"] == "wikimedia"
        assert str(photo_rows[0]["source_page_url"]).startswith(
            "https://commons.wikimedia.org/wiki/File:"
        )

        cur.execute(
            "SELECT wikimedia_s3_keys, photos_synced_at FROM public.places WHERE id = %s::uuid",
            (place_id,),
        )
        place_row = cur.fetchone()
        assert place_row is not None
        assert place_row["wikimedia_s3_keys"] == [stored_key]
        assert place_row["photos_synced_at"] is not None

        cur.execute("SELECT reason FROM public.travel_import_rejects ORDER BY id ASC")
        rejects = [r["reason"] for r in cur.fetchall()]
        assert "non_free_license" in rejects
    conn.commit()

    # Fetch stored object through live imgproxy container using HMAC-signed 320px WebP URL.
    signed_url = _sign_imgproxy_url(imgproxy_base, bucket, stored_key, width=320)
    resp = httpx.get(signed_url, headers={"Accept": "image/webp"}, timeout=10.0)
    assert resp.status_code == 200
    assert "image/webp" in resp.headers.get("Content-Type", "")
    webp_bytes = resp.content
    assert webp_bytes[:4] == b"RIFF"
    assert webp_bytes[8:12] == b"WEBP"

    # Seed a legacy dirty non-free row in the ephemeral test DB to prove purge_nonfree_photos.
    dirty_key = f"places/{place_id}/deadbeefdeadbeef.png"
    s3_store.put_if_absent(dirty_key, png_bytes, "image/png")
    assert s3_store.object_exists(dirty_key) is True

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "ALTER TABLE public.place_photos DROP CONSTRAINT IF EXISTS place_photos_license_chk"
        )
        cur.execute(
            """
            INSERT INTO public.place_photos (
              place_id, s3_key, sha256, source, commons_title,
              author, license, license_url, source_page_url,
              width, height, sort_order
            )
            VALUES (
              %s::uuid, %s, %s, 'wikimedia', 'File:Dirty_NonFree.png',
              'Restricted Owner', 'CC BY-NC 4.0',
              'https://creativecommons.org/licenses/by-nc/4.0/',
              'https://commons.wikimedia.org/wiki/File:Dirty_NonFree.png',
              400, 300, 1
            )
            """,
            (place_id, dirty_key, hashlib.sha256(b"dirty-nonfree-photo").hexdigest()),
        )

    purge_summary = purge_nonfree_photos(conn, s3_store, valkey_url=valkey_url)
    assert purge_summary.purged_count == 1
    assert purge_summary.epoch is not None
    assert purge_summary.epoch > sync_summary.epoch
    assert s3_store.object_exists(dirty_key) is False
    assert s3_store.object_exists(stored_key) is True

    with conn.cursor() as cur:
        cur.execute(
            "SELECT wikimedia_s3_keys FROM public.places WHERE id = %s::uuid",
            (place_id,),
        )
        after_purge_place = cur.fetchone()
        assert after_purge_place is not None
        assert after_purge_place["wikimedia_s3_keys"] == [stored_key]

    s3_store.delete_object(stored_key)
