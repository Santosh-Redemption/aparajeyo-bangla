"""The daily re-verification of stored videos (Guide §9.3, Slice 3.8)."""

from __future__ import annotations

from datetime import date
from functools import partial
from typing import Any

import psycopg
from psycopg.rows import scalar_row
from valkey import Valkey

from food_shared.cache import bump_epoch
from food_shared.clock import Clock, bst_date
from food_youtube_index.client import PAGE_SIZE, YouTubeClient
from food_youtube_index.index import content_hash, is_publishable
from food_youtube_index.runs import STALE_AFTER, RunStatus, metered_run

# Every stored video is verified within this many days, inside YouTube's 30.
CYCLE_DAYS = 25


def _oldest_share(conn: psycopg.Connection[Any], available: bool) -> list[str]:
    """One day's share of the available or the unavailable videos, verified longest ago first."""
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute(
            "SELECT video_id FROM youtube_videos WHERE is_available = %(available)s"
            " ORDER BY last_verified_at, video_id"
            " LIMIT (SELECT ceil(count(*)::numeric / %(days)s) FROM youtube_videos"
            " WHERE is_available = %(available)s)",
            {"available": available, "days": CYCLE_DAYS},
        )
        return cur.fetchall()


def _oldest_batch(conn: psycopg.Connection[Any]) -> list[str]:
    """The available videos come first, so that a short budget goes to what the API shows. The
    unavailable ones are checked too, because a video can become showable again."""
    return _oldest_share(conn, True) + _oldest_share(conn, False)


def _claim_run(conn: psycopg.Connection[Any], clock: Clock, day: date, batch_size: int) -> bool:
    """Whether this call owns the day's run: a new one, a failed one, or an abandoned one."""
    now = clock.now()
    with conn.transaction():
        claimed = conn.execute(
            """
            INSERT INTO youtube_revalidate_runs AS r (bst_date, status, batch_size, started_at)
            VALUES (%s, 'running', %s, %s)
            ON CONFLICT (bst_date) DO UPDATE SET
              status = 'running', batch_size = EXCLUDED.batch_size,
              started_at = EXCLUDED.started_at, finished_at = NULL
            WHERE r.status = 'failed' OR (r.status = 'running' AND r.started_at < %s)
            RETURNING bst_date
            """,
            (day, batch_size, now, now - STALE_AFTER),
        ).fetchone()
    return claimed is not None


def _finish_run(
    conn: psycopg.Connection[Any],
    clock: Clock,
    day: date,
    status: RunStatus,
    units: int,
    _error: str | None,  # the run's row has no column for it; the dead letter keeps it
) -> None:
    with conn.transaction():
        conn.execute(
            "UPDATE youtube_revalidate_runs SET status = %s, units_used = units_used + %s,"
            " finished_at = %s WHERE bst_date = %s",
            (status, units, clock.now(), day),
        )


def _verify(
    conn: psycopg.Connection[Any],
    youtube: YouTubeClient,
    clock: Clock,
    day: date,
    video_ids: list[str],
) -> int:
    """Checks one call's worth of videos. Returns how many changed what the API shows: removed,
    restored or with new text."""
    usable = {v.video_id: v for v in youtube.list_videos(video_ids) if is_publishable(v)}
    gone = [video_id for video_id in video_ids if video_id not in usable]
    changed: set[str] = set()
    with conn.transaction():
        for video in usable.values():
            # Stored YouTube data is refreshed; the matcher picks up what changed.
            if conn.execute(
                "UPDATE youtube_videos SET title = %(title)s, description = %(description)s,"
                " content_hash = %(hash)s, content_changed_at = %(now)s"
                " WHERE video_id = %(video_id)s"
                " AND (title, description) IS DISTINCT FROM (%(title)s, %(description)s)",
                {
                    "title": video.title,
                    "description": video.description,
                    "hash": content_hash(video),
                    "now": clock.now(),
                    "video_id": video.video_id,
                },
            ).rowcount:
                changed.add(video.video_id)
        # Views are not what the matcher reads: refreshed, never "changed". A response without a
        # usable count keeps the last known one.
        views = [
            {"view_count": video.view_count, "video_id": video.video_id}
            for video in usable.values()
            if video.view_count is not None
        ]
        if views:
            with conn.cursor() as cur:
                cur.executemany(
                    "UPDATE youtube_videos SET view_count = %(view_count)s"
                    " WHERE video_id = %(video_id)s AND view_count IS DISTINCT FROM %(view_count)s",
                    views,
                )
        # A trigger takes an unavailable video off its places, and puts a restored one back.
        with conn.cursor(row_factory=scalar_row) as cur:
            cur.execute(
                "UPDATE youtube_videos SET is_available = false"
                " WHERE video_id = ANY(%s) AND is_available RETURNING video_id",
                (gone,),
            )
            removed = cur.fetchall()
            cur.execute(
                "UPDATE youtube_videos SET is_available = true"
                " WHERE video_id = ANY(%s) AND NOT is_available RETURNING video_id",
                (list(usable),),
            )
            changed.update(removed, cur.fetchall())
        conn.execute(
            "UPDATE youtube_videos SET last_verified_at = %s WHERE video_id = ANY(%s)",
            (clock.now(), video_ids),
        )
        conn.execute(
            "UPDATE youtube_revalidate_runs SET videos_checked = videos_checked + %s,"
            " videos_removed = videos_removed + %s WHERE bst_date = %s",
            (len(video_ids), len(removed), day),
        )
    return len(changed)


def revalidate_videos(
    conn: psycopg.Connection[Any],
    valkey: Valkey,
    youtube: YouTubeClient,
    clock: Clock,
    *,
    daily_budget: int,
    day: date | None = None,
) -> int:
    """Re-checks the videos verified longest ago and returns how many changed what the API shows.
    `day` is the run's BST date, today unless given. `conn` must not be in a transaction."""
    day = day or bst_date(clock)
    batch = _oldest_batch(conn)
    if not _claim_run(conn, clock, day, len(batch)):
        return 0
    changed = 0
    finish = partial(_finish_run, conn, clock, day)
    with metered_run(conn, day, daily_budget, "the re-verification", finish) as ledger:
        try:
            for start in range(0, len(batch), PAGE_SIZE):
                ledger.reserve("videos.list")
                changed += _verify(conn, youtube, clock, day, batch[start : start + PAGE_SIZE])
        finally:
            # Also when the run dies part way: the changes already committed must reach the API.
            if changed:
                bump_epoch(valkey, "food_youtube_revalidate")
    return changed
