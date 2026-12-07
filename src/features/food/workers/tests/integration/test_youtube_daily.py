"""Slice 3.16: the steps of the daily run that no earlier slice has (Guide §9.1)."""

import httpx
from youtube_api import NOW, FixedClock, add_channel, channel_id

from food_youtube_index.daily import bump_and_warm, plan_run, publish_changes, refresh_view_counts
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


def seed_video(db, video_id: str, views: int | None, *, available: bool = True) -> None:
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, description, published_at,"
        " duration_seconds, is_available, last_verified_at, view_count)"
        " VALUES (%s, %s, 'A food vlog', '', '2026-11-01T10:00:00Z', 600, %s, %s, %s)",
        (video_id, channel_id("a"), available, NOW, views),
    )


def match(db, video_id: str, place_id: str, status: str = "auto_approved") -> None:
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES (%s, %s, 0.95, 'chapter', %s)",
        (video_id, place_id, status),
    )


def youtube_shares(db) -> dict[str, int]:
    rows = db.conn.execute(
        "SELECT place_id::text AS place_id, youtube_view_count FROM ugc.place_stats"
    ).fetchall()
    return {row["place_id"]: row["youtube_view_count"] for row in rows}


def test_a_videos_views_are_shared_evenly_across_its_visible_places(food_db):
    food_db.migrate()
    food_db.seed_geo()
    add_channel(food_db, channel_id("a"))
    a, b = food_db.insert_place(), food_db.insert_place()
    hidden = food_db.insert_place(is_hidden=True)
    inactive = food_db.insert_place(is_active=False)
    seed_video(food_db, "video000001", 1001)  # shown on four places, but only two are visible
    seed_video(food_db, "video000002", 300)  # its match to `a` is rejected
    seed_video(food_db, "video000003", 50, available=False)  # unavailable: counts for nothing
    for place in (a, b, hidden, inactive):
        match(food_db, "video000001", place)
    match(food_db, "video000002", a, status="rejected")
    match(food_db, "video000003", b)

    changed = refresh_view_counts(food_db.conn)

    # floor(1001 / 2) each: a hidden or an inactive place neither dilutes the share nor gets a row.
    assert youtube_shares(food_db) == {a: 500, b: 500}
    assert changed == 2
    assert refresh_view_counts(food_db.conn) == 0

    # A place that turns hidden later gives its share back to the one that is left.
    food_db.conn.execute("UPDATE places SET is_hidden = true WHERE id = %s", (b,))
    assert refresh_view_counts(food_db.conn) == 2
    assert youtube_shares(food_db) == {a: 1001, b: 0}


def test_the_daily_publish_shares_youtube_views_and_bumps_the_epoch_for_them_alone(
    food_db, valkey_db, http_mock
):
    food_db.migrate()
    food_db.seed_geo()
    add_channel(food_db, channel_id("a"))
    place = food_db.insert_place()
    seed_video(food_db, "video000001", 600)
    match(food_db, "video000001", place)
    pins = http_mock.get(f"{API_BASE}/api/v1/pins").mock(return_value=httpx.Response(200))

    # Nothing else changed today, only the views of a video that is already on a place.
    publish_changes(food_db.conn, valkey_db, API_BASE, ["BD3026"], changed=False)

    assert youtube_shares(food_db) == {place: 600}
    assert (valkey_db.get("food:epoch"), pins.call_count) == ("1", 2)

    publish_changes(food_db.conn, valkey_db, API_BASE, ["BD3026"], changed=False)

    assert valkey_db.get("food:epoch") == "1"  # still the only bump: nothing changed again
