"""Slice 3.16: the steps of the daily run that no earlier slice has (Guide §9.1)."""

import httpx
from youtube_api import NOW, FixedClock, add_channel, channel_id

from food_youtube_index.daily import bump_and_warm, plan_run
from food_youtube_index.dead_letters import ReportedError, on_failure

API_BASE = "http://food-api.test"


def test_the_plan_opens_the_days_ledger_and_lists_the_active_food_channels(food_db):
    food_db.migrate()
    for letter in "abc":
        add_channel(food_db, channel_id(letter))
    food_db.conn.execute(
        "UPDATE youtube_channels SET is_active = false WHERE channel_id = %s", (channel_id("b"),)
    )

    planned = plan_run(food_db.conn, FixedClock(), daily_budget=500)

    assert (planned.bst_date, planned.channel_ids) == (
        NOW.date(),
        [channel_id("a"), channel_id("c")],
    )
    ledger = food_db.conn.execute(
        "SELECT bst_date, units_budget, units_used FROM youtube_quota_ledger"
    ).fetchall()
    assert ledger == [{"bst_date": NOW.date(), "units_budget": 500, "units_used": 0}]


def test_changed_data_bumps_the_epoch_and_warms_every_district(valkey_db, http_mock):
    pins = http_mock.get(f"{API_BASE}/api/v1/pins").mock(return_value=httpx.Response(200))

    bump_and_warm(valkey_db, API_BASE, ["BD3026", "BD5010"], changed=True)

    assert (valkey_db.get("food:epoch"), pins.call_count) == ("1", 3)


def test_unchanged_data_is_warmed_without_a_bump(valkey_db, http_mock):
    pins = http_mock.get(f"{API_BASE}/api/v1/pins").mock(return_value=httpx.Response(200))

    bump_and_warm(valkey_db, API_BASE, ["BD3026"], changed=False)

    assert (valkey_db.get("food:epoch"), pins.call_count) == (None, 2)


def test_a_failure_reported_as_text_keeps_its_class_name(food_db):
    food_db.migrate()

    on_failure(
        food_db.conn,
        FixedClock(),
        workflow="food_youtube_daily",
        step="revalidate_videos",
        idempotency_key="2026-11-28",
        payload={"bst_date": "2026-11-28"},
        error=ReportedError("YouTubeUnavailable", "videos: HTTP 503"),
    )

    row = food_db.conn.execute(
        "SELECT error_class, error_message FROM youtube_dead_letters"
    ).fetchone()
    assert row == {"error_class": "YouTubeUnavailable", "error_message": "videos: HTTP 503"}
