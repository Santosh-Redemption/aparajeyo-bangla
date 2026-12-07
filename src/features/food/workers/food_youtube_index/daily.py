"""The steps of `food_youtube_daily` that open and close a run (Guide §9.1)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

import psycopg
from psycopg.rows import scalar_row
from valkey import Valkey

from food_cache_warm.warm import warm
from food_shared.cache import bump_epoch
from food_shared.clock import Clock, bst_date
from food_youtube_index.quota import QuotaLedger

DAILY = "food_youtube_daily"  # the workflow, its dead letters and its epoch bumps


@dataclass(frozen=True)
class RunPlan:
    bst_date: date
    channel_ids: list[str]


def plan_run(conn: psycopg.Connection[Any], clock: Clock, *, daily_budget: int) -> RunPlan:
    """Fixes the run's day, opens its quota ledger and lists the channels to index."""
    day = bst_date(clock)
    QuotaLedger(conn, day, daily_budget).open()
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute(
            "SELECT channel_id FROM youtube_channels WHERE is_active AND overlay_type = 'food'"
            " ORDER BY channel_id"
        )
        return RunPlan(day, cur.fetchall())


def refresh_view_counts(conn: psycopg.Connection[Any]) -> int:
    """Shares each visible video's YouTube views across its visible places (ugc.place_stats).
    Returns how many places' shares changed: what the API shows, so a reason to publish."""
    with conn.cursor(row_factory=scalar_row) as cur:
        cur.execute("SELECT ugc.refresh_youtube_view_counts()")
        changed = cur.fetchone()
    return changed or 0


def bump_and_warm(
    valkey: Valkey, api_base_url: str, district_ids: list[str], *, changed: bool
) -> None:
    """Publishes the run's changes and fills the API's cache again."""
    if changed:
        bump_epoch(valkey, DAILY)
    warm(api_base_url, district_ids)


def publish_changes(
    conn: psycopg.Connection[Any],
    valkey: Valkey,
    api_base_url: str,
    district_ids: list[str],
    *,
    changed: bool,
) -> None:
    """The last step of the run: shares the views of the videos on their places, then publishes.
    The shares count as a change of their own, since a place's view_count is what the API shows."""
    shares_changed = refresh_view_counts(conn) > 0
    bump_and_warm(valkey, api_base_url, district_ids, changed=changed or shares_changed)
