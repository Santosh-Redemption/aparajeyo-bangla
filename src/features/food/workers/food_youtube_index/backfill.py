"""Fills the view counts that stored videos still lack (`food-youtube-index --backfill-stats`).

Revalidation refreshes a video's count only when its turn comes, about every 25 days. This reads the
counts of every available video that has none, in batches of 50 `videos.list` ids at one unit each
and against the same daily quota as the other steps, then shares them out to the places and
publishes.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import scalar_row
from valkey import Valkey

from food_shared.cache import bump_epoch
from food_shared.clock import Clock, bst_date
from food_youtube_index.client import PAGE_SIZE, YouTubeClient
from food_youtube_index.daily import refresh_view_counts
from food_youtube_index.errors import YouTubeQuotaRejected
from food_youtube_index.runs import metered_run

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class BackfillOutcome:
    videos_updated: int  # videos whose view count was filled
    places_changed: int  # places whose YouTube share changed: what the API shows
    deferred: int  # videos left without a count, for example because the quota ran out


def _missing(conn: psycopg.Connection[Any]) -> list[str]:
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute(
            "SELECT video_id FROM youtube_videos WHERE is_available AND view_count IS NULL"
            " ORDER BY video_id"
        )
        return cur.fetchall()


def _fill(conn: psycopg.Connection[Any], youtube: YouTubeClient, video_ids: list[str]) -> int:
    """One call's worth. Availability is revalidation's business, not this step's."""
    counts = [
        (video.view_count, video.video_id)
        for video in youtube.list_videos(video_ids)
        if video.view_count is not None
    ]
    if not counts:
        return 0
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany(
            "UPDATE youtube_videos SET view_count = %s WHERE video_id = %s AND view_count IS NULL",
            counts,
        )
        return cur.rowcount  # summed over the statements


def backfill_stats(
    conn: psycopg.Connection[Any],
    valkey: Valkey,
    youtube: YouTubeClient,
    clock: Clock,
    *,
    daily_budget: int,
) -> BackfillOutcome:
    """Ids the quota leaves unread are `deferred`, also when YouTube itself refuses for quota (the
    day is then closed). `conn` must not be in a transaction."""
    missing = _missing(conn)
    filled = attempted = 0
    try:
        day = bst_date(clock)
        with metered_run(conn, day, daily_budget, "the stats backfill", _no_record) as ledger:
            for start in range(0, len(missing), PAGE_SIZE):
                ledger.reserve("videos.list")
                filled += _fill(conn, youtube, missing[start : start + PAGE_SIZE])
                attempted = min(start + PAGE_SIZE, len(missing))
    except YouTubeQuotaRejected:
        log.warning("YouTube refused for quota; the stats backfill is deferred")
    finally:
        # Also when the run dies part way: the counts already committed must reach the API.
        places_changed = refresh_view_counts(conn)
        if places_changed:
            bump_epoch(valkey, "food_youtube_backfill_stats")
    return BackfillOutcome(filled, places_changed, deferred=len(missing) - attempted)


def _no_record(status: str, units: int, error: str | None) -> None:
    """The backfill has no run row of its own: its units are in the quota ledger."""
