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


def bump_and_warm(
    valkey: Valkey, api_base_url: str, district_ids: list[str], *, changed: bool
) -> None:
    """Publishes the run's changes and fills the API's cache again."""
    if changed:
        bump_epoch(valkey, DAILY)
    warm(api_base_url, district_ids)
