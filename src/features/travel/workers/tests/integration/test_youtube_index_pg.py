"""Live PostGIS + Valkey integration tests for Travel YouTube indexer and 25-day revalidator."""

from __future__ import annotations

import os
import shutil
import subprocess
import uuid
from collections.abc import Iterator, Sequence
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import psycopg
import pytest
from psycopg.rows import DictRow, dict_row

from travel_shared.cache import get_travel_epoch
from travel_shared.config import TRAVEL_ROOT
from travel_shared.db import now_bst
from travel_youtube_index.client import PlaylistItemsPage, YouTubeVideoMetadata
from travel_youtube_index.index import index_travel_channels
from travel_youtube_index.revalidate import revalidate_travel_videos

pytestmark = pytest.mark.integration

DEFAULT_PG_ADMIN_URL = "postgresql://travel@127.0.0.1:55434/postgres?sslmode=disable"
DEFAULT_VALKEY_URL = "valkey://127.0.0.1:56381/0"


class _FakeYouTubeClient:
    def __init__(
        self,
        *,
        playlists: dict[str, PlaylistItemsPage],
        videos: dict[str, YouTubeVideoMetadata],
    ) -> None:
        self.playlists = playlists
        self.videos = videos
        self.playlist_calls: list[str] = []
        self.video_calls: list[list[str]] = []

    def list_playlist_items(
        self, playlist_id: str, page_token: str | None = None
    ) -> PlaylistItemsPage:
        self.playlist_calls.append(playlist_id)
        return self.playlists.get(
            playlist_id, PlaylistItemsPage(video_ids=[], next_page_token=None)
        )

    def list_videos(self, video_ids: Sequence[str]) -> list[YouTubeVideoMetadata]:
        batch = list(video_ids)
        self.video_calls.append(batch)
        return [self.videos[vid] for vid in batch if vid in self.videos]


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
def isolated_yt_db() -> Iterator[psycopg.Connection[DictRow]]:
    admin_url = os.environ.get("TRAVEL_TEST_PG_URL", DEFAULT_PG_ADMIN_URL)
    db_name = f"travel_yt_test_{uuid.uuid4().hex[:10]}"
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


def test_youtube_index_revalidate_and_quota_isolation_pg(
    isolated_yt_db: psycopg.Connection[DictRow],
) -> None:
    conn = isolated_yt_db
    valkey_url = os.environ.get("TRAVEL_TEST_VALKEY_URL", DEFAULT_VALKEY_URL)

    travel_channel = "UCtravel0000000000000001"
    travel_playlist = "UUtravel0000000000000001"
    food_channel = "UCfood000000000000000002"
    food_playlist = "UUfood000000000000000002"
    place_id = "7a7e1001-0000-4000-8000-000000000001"

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.youtube_channels (
              channel_id, uploads_playlist_id, title, overlay_type, is_active
            )
            VALUES
              (%s, %s, 'Bangladesh Travel Vlogs', 'travel', true),
              (%s, %s, 'Dhaka Food Vlogs', 'food', true)
            """,
            (travel_channel, travel_playlist, food_channel, food_playlist),
        )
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
              'heritage_historical', '{}'::text[], '{"best_seasons": ["winter"]}'::jsonb,
              'ODbL-1.0', 'published'
            )
            """,
            (place_id,),
        )

    yt_fake = _FakeYouTubeClient(
        playlists={
            travel_playlist: PlaylistItemsPage(
                video_ids=["vidAvail001", "vidPrivat02"],
                next_page_token=None,
            ),
            food_playlist: PlaylistItemsPage(
                video_ids=["vidFood999"],
                next_page_token=None,
            ),
        },
        videos={
            "vidAvail001": YouTubeVideoMetadata(
                video_id="vidAvail001",
                channel_id=travel_channel,
                title="Exploring Lalbagh Fort Dhaka",
                description="Historical tour",
                published_at="2026-11-20T10:00:00Z",
                duration_seconds=600,
                view_count=10000,
                privacy_status="public",
                embeddable=True,
                is_available=True,
            ),
            "vidPrivat02": YouTubeVideoMetadata(
                video_id="vidPrivat02",
                channel_id=travel_channel,
                title="Private Upload",
                description="Hidden",
                published_at="2026-11-18T10:00:00Z",
                duration_seconds=120,
                view_count=None,
                privacy_status="private",
                embeddable=False,
                is_available=False,
            ),
        },
    )

    run_date = date(2026, 12, 15)
    before_epoch = get_travel_epoch(valkey_url)

    idx = index_travel_channels(
        conn,
        yt_fake,
        bst_date_override=run_date,
        valkey_url=valkey_url,
    )

    assert idx.channels_scanned == 1
    assert idx.videos_new == 2
    assert idx.units_used == 2
    assert idx.epoch is not None
    assert idx.epoch >= before_epoch + 1
    assert yt_fake.playlist_calls == [travel_playlist]

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT units_used FROM public.youtube_quota_ledger WHERE bst_date = %s",
            (run_date,),
        )
        ledger_row = cur.fetchone()
        assert ledger_row is not None
        assert ledger_row["units_used"] == 2

        cur.execute(
            "SELECT backfill_complete FROM public.youtube_channels WHERE channel_id = %s",
            (travel_channel,),
        )
        ch_row = cur.fetchone()
        assert ch_row is not None
        assert ch_row["backfill_complete"] is True

        cur.execute(
            "SELECT status, videos_new, units_used FROM public.youtube_index_runs "
            "WHERE channel_id = %s AND bst_date = %s",
            (travel_channel, run_date),
        )
        run_row = cur.fetchone()
        assert run_row is not None
        assert run_row["status"] == "succeeded"
        assert run_row["videos_new"] == 2

        # Link approved match for vidAvail001 -> Lalbagh Fort and refresh view stats.
        cur.execute(
            """
            INSERT INTO public.video_place_matches (
              video_id, place_id, confidence, method, status, reviewed_by, reviewed_at
            )
            VALUES ('vidAvail001', %s::uuid, 0.95, 'manual', 'approved', 'reviewer', now())
            """,
            (place_id,),
        )
        cur.execute("SELECT ugc.refresh_travel_youtube_view_counts()")
        cur.execute(
            "SELECT youtube_view_count FROM ugc.place_stats WHERE place_id = %s::uuid",
            (place_id,),
        )
        stats_row = cur.fetchone()
        assert stats_row is not None
        assert stats_row["youtube_view_count"] == 10000

        # Backdate last_verified_at by 30 days to trigger 25-day revalidation.
        stale_ts = now_bst() - timedelta(days=30)
        cur.execute(
            "UPDATE public.youtube_videos SET last_verified_at = %s WHERE video_id = 'vidAvail001'",
            (stale_ts,),
        )

    # Simulate vidAvail001 removed/privated on YouTube upstream.
    yt_fake_removed = _FakeYouTubeClient(playlists={}, videos={})
    rev = revalidate_travel_videos(
        conn,
        yt_fake_removed,
        stale_days=25,
        bst_date_override=run_date,
        valkey_url=valkey_url,
    )

    assert rev.status == "succeeded"
    assert rev.videos_checked == 1
    assert rev.videos_removed == 1
    assert rev.units_used == 1
    assert rev.epoch is not None
    assert rev.epoch > idx.epoch

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT is_available FROM public.youtube_videos WHERE video_id = 'vidAvail001'"
        )
        vid_row = cur.fetchone()
        assert vid_row is not None
        assert vid_row["is_available"] is False

        cur.execute(
            "SELECT status, videos_checked, videos_removed FROM public.youtube_revalidate_runs "
            "WHERE bst_date = %s",
            (run_date,),
        )
        rev_row = cur.fetchone()
        assert rev_row is not None
        assert rev_row["videos_removed"] == 1

        cur.execute(
            "SELECT youtube_video_ids FROM public.places WHERE id = %s::uuid",
            (place_id,),
        )
        place_row = cur.fetchone()
        assert place_row is not None
        assert place_row["youtube_video_ids"] == []

        cur.execute(
            "SELECT youtube_view_count FROM ugc.place_stats WHERE place_id = %s::uuid",
            (place_id,),
        )
        stats_after = cur.fetchone()
        assert stats_after is not None
        assert stats_after["youtube_view_count"] == 0

    # Quota exhaustion must defer cleanly without calling YouTube client.
    yt_should_not_call = _FakeYouTubeClient(playlists={}, videos={})
    deferred_idx = index_travel_channels(
        conn,
        yt_should_not_call,
        travel_unit_cap=3,  # already used 3 units (2 index + 1 revalidate) on run_date
        bst_date_override=run_date,
        valkey_url=valkey_url,
    )
    assert deferred_idx.channels_deferred == 1
    assert deferred_idx.units_used == 0
    assert yt_should_not_call.playlist_calls == []
