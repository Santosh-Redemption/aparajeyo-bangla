"""Indexes a curated channel's uploads (Guide §9.1).

`food-youtube-index --replay-dead-letters [--since YYYY-MM-DD]` redoes the work of the open dead
letters and resolves those that now succeed (Guide §10.4 runbook).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import re
from dataclasses import asdict, dataclass
from datetime import date
from functools import partial
from typing import Any

import psycopg
from psycopg.rows import class_row, scalar_row
from valkey import Valkey

from food_shared import telemetry
from food_shared.clock import Clock, SystemClock, bst_date
from food_shared.config import load_env_files, load_youtube_config
from food_shared.db import get_pg_connection
from food_youtube_index.client import HttpxYouTubeClient, Video, YouTubeClient
from food_youtube_index.quota import QuotaLedger
from food_youtube_index.runs import STALE_AFTER, RunStatus, metered_run

ISO_DURATION_RE = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")

log = logging.getLogger(__name__)


def parse_iso_duration(duration: str) -> int:
    match = ISO_DURATION_RE.fullmatch(duration)
    if not match:
        return 0
    hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return hours * 3600 + minutes * 60 + seconds


def is_publishable(video: Video) -> bool:
    """Public, embeddable, processed and with a length: what a place card may show."""
    return (
        video.privacy_status == "public"
        and video.embeddable
        and video.upload_status == "processed"
        and parse_iso_duration(video.duration or "") > 0
    )


def _publishable(videos: list[Video]) -> list[Video]:
    """The videos worth storing. The others are counted, so that a change in what the API sends
    does not empty the index unnoticed."""
    kept = [video for video in videos if is_publishable(video)]
    if skipped := len(videos) - len(kept):
        log.info("food_youtube_videos_skipped_total +%d", skipped)
    return kept


def content_hash(video: Video) -> str:
    """Changes exactly when the text the matcher reads does."""
    return hashlib.sha256(f"{video.title}\x00{video.description}".encode()).hexdigest()


@dataclass(frozen=True)
class _Channel:
    channel_id: str
    uploads_playlist_id: str
    backfill_page_token: str | None
    backfill_complete: bool


def _channel(conn: psycopg.Connection[Any], channel_id: str) -> _Channel:
    with conn.transaction(), conn.cursor(row_factory=class_row(_Channel)) as cur:
        cur.execute(
            "SELECT channel_id, uploads_playlist_id, backfill_page_token, backfill_complete"
            " FROM youtube_channels WHERE channel_id = %s",
            (channel_id,),
        )
        channel = cur.fetchone()
    if channel is None:
        raise LookupError(f"unknown YouTube channel {channel_id}")
    return channel


def _known(conn: psycopg.Connection[Any], channel_id: str, video_ids: list[str]) -> set[str]:
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute(
            "SELECT video_id FROM youtube_videos WHERE channel_id = %s AND video_id = ANY(%s)",
            (channel_id, video_ids),
        )
        return set(cur.fetchall())


def _settled(conn: psycopg.Connection[Any], channel_id: str, video_ids: list[str]) -> set[str]:
    """The stored videos among these whose text is no newer than the channel's last successful
    walk. A walk that was cut short stored its videos after that."""
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute(
            "SELECT video_id FROM youtube_videos WHERE channel_id = %(channel)s"
            " AND video_id = ANY(%(videos)s) AND content_changed_at <= ("
            "SELECT max(finished_at) FROM youtube_index_runs"
            " WHERE channel_id = %(channel)s AND status = 'succeeded')",
            {"channel": channel_id, "videos": video_ids},
        )
        return set(cur.fetchall())


def _store(conn: psycopg.Connection[Any], clock: Clock, channel_id: str, video: Video) -> None:
    now = clock.now()
    conn.execute(
        """
        INSERT INTO youtube_videos (
          video_id, channel_id, title, description,
          published_at, duration_seconds, is_available, last_verified_at,
          content_hash, content_changed_at
        ) VALUES (%s, %s, %s, %s, %s, %s, true, %s, %s, %s)
        ON CONFLICT (video_id) DO NOTHING
        """,
        (
            video.video_id,
            channel_id,
            video.title,
            video.description,
            video.published_at,
            parse_iso_duration(video.duration or ""),
            now,
            content_hash(video),
            now,
        ),
    )


def _claim_run(conn: psycopg.Connection[Any], clock: Clock, channel_id: str, day: date) -> bool:
    """Whether this call owns the channel's run for the day: a new one, a failed one, or one
    left running for so long that its worker must be gone."""
    now = clock.now()
    with conn.transaction():
        claimed = conn.execute(
            """
            INSERT INTO youtube_index_runs AS r (channel_id, bst_date, status, started_at)
            VALUES (%s, %s, 'running', %s)
            ON CONFLICT (channel_id, bst_date) DO UPDATE SET
              status = 'running', attempts = r.attempts + 1, started_at = EXCLUDED.started_at,
              finished_at = NULL, error = NULL
            WHERE r.status = 'failed' OR (r.status = 'running' AND r.started_at < %s)
            RETURNING attempts
            """,
            (channel_id, day, now, now - STALE_AFTER),
        ).fetchone()
    return claimed is not None


def _finish_run(
    conn: psycopg.Connection[Any],
    clock: Clock,
    channel_id: str,
    day: date,
    status: RunStatus,
    units: int,
    error: str | None,
) -> None:
    with conn.transaction():
        conn.execute(
            "UPDATE youtube_index_runs SET status = %s, units_used = units_used + %s,"
            " finished_at = %s, error = %s WHERE channel_id = %s AND bst_date = %s",
            (status, units, clock.now(), error, channel_id, day),
        )


def _walk(
    conn: psycopg.Connection[Any],
    youtube: YouTubeClient,
    ledger: QuotaLedger,
    clock: Clock,
    channel: _Channel,
    day: date,
) -> None:
    """Reads the uploads playlist page by page, newest first.

    Until the backfill is complete, the walk continues from the saved token to the last page.
    Afterwards it starts at the top and ends at the first video already stored. A walk that is cut
    short leaves its token behind, so the next one finishes it. Uploads made in between push the
    videos it stored onto the pages still to be read, so a resumed walk ends only at a video that
    was settled before it began.
    """
    token = channel.backfill_page_token
    resumed = token is not None
    while True:
        ledger.reserve("playlistItems.list")
        page = youtube.list_playlist_items(channel.uploads_playlist_id, token)
        known = _known(conn, channel.channel_id, page.video_ids)
        ends = _settled(conn, channel.channel_id, page.video_ids) if resumed else known
        token = page.next_page_token
        new_ids: list[str] = []
        for video_id in page.video_ids:
            if video_id not in known:
                new_ids.append(video_id)
            elif channel.backfill_complete and video_id in ends:
                token = None
                break
        videos: list[Video] = []
        if new_ids:
            ledger.reserve("videos.list")
            videos = _publishable(youtube.list_videos(new_ids))
        # The videos and the place to resume from are saved together.
        with conn.transaction():
            for video in videos:
                _store(conn, clock, channel.channel_id, video)
            conn.execute(
                "UPDATE youtube_channels SET backfill_page_token = %s,"
                " backfill_complete = backfill_complete OR %s,"
                " last_polled_at = %s WHERE channel_id = %s",
                (token, token is None, clock.now(), channel.channel_id),
            )
            conn.execute(
                "UPDATE youtube_index_runs SET pages_fetched = pages_fetched + 1,"
                " videos_new = videos_new + %s WHERE channel_id = %s AND bst_date = %s",
                (len(videos), channel.channel_id, day),
            )
        if token is None:
            return


def index_channel(
    conn: psycopg.Connection[Any],
    youtube: YouTubeClient,
    clock: Clock,
    channel_id: str,
    *,
    daily_budget: int,
    day: date | None = None,
) -> None:
    """Stores the channel's new uploads. `day` is the run's BST date, today unless given.
    `conn` must not be in a transaction."""
    channel = _channel(conn, channel_id)
    day = day or bst_date(clock)
    if not _claim_run(conn, clock, channel_id, day):
        return
    finish = partial(_finish_run, conn, clock, channel_id, day)
    with metered_run(conn, day, daily_budget, f"channel {channel_id}", finish) as ledger:
        _walk(conn, youtube, ledger, clock, channel, day)


def main() -> None:
    # Here, because the replay imports this module.
    from food_youtube_index.replay import Replay

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(prog="food-youtube-index", description=__doc__)
    parser.add_argument("--replay-dead-letters", action="store_true", required=True)
    parser.add_argument(
        "--since",
        type=date.fromisoformat,
        help="only letters that last failed on or after this BST date",
    )
    args = parser.parse_args()
    load_env_files()
    telemetry.configure_from_env(os.environ)
    config = load_youtube_config(os.environ)

    with (
        get_pg_connection(config.database_url, autocommit=True) as conn,
        Valkey.from_url(config.valkey_url) as valkey,
        HttpxYouTubeClient(config.api_key) as youtube,
    ):
        outcome = Replay(conn, valkey, youtube, SystemClock(), config).run(args.since)
    print(json.dumps(asdict(outcome)))
    if outcome.failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
