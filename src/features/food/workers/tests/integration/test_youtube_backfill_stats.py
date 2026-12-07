"""`food-youtube-index --backfill-stats`: fills the view counts of stored videos that have none yet,
so that existing videos need not wait for the 25-day revalidation cycle."""

from __future__ import annotations

from datetime import timedelta

import httpx
import pytest
from youtube_api import NOW, FixedClock, YouTubeApi, add_channel, channel_id

from food_youtube_index.backfill import BackfillOutcome, backfill_stats
from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.errors import YouTubeUnavailable

CHANNEL = channel_id("a")


@pytest.fixture
def db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    add_channel(food_db, CHANNEL)
    return food_db


@pytest.fixture
def api(http_mock):
    return YouTubeApi(http_mock)


def vid(n: int) -> str:
    return f"vid{n:08d}"


def seed_videos(db, api, count: int, *, unavailable: int = 0) -> None:
    """Videos 0..count-1 whose view count is not stored yet, served with `n + 1` views. The last
    `unavailable` of them are unavailable, and the API is not asked about them."""
    for n in range(count):
        api.video(vid(n), views=n + 1)
        db.conn.execute(
            "INSERT INTO youtube_videos (video_id, channel_id, title, description, published_at,"
            " duration_seconds, is_available, last_verified_at)"
            " VALUES (%s, %s, 'A food vlog', '', '2026-11-01T10:00:00Z', 600, %s, %s)",
            (vid(n), CHANNEL, n < count - unavailable, NOW - timedelta(days=1)),
        )


def on_a_place(db, video_id: str) -> str:
    place_id = db.insert_place()
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES (%s, %s, 0.95, 'chapter', 'auto_approved')",
        (video_id, place_id),
    )
    return place_id


def run(db, valkey, *, budget: int = 500, day: int = 0) -> BackfillOutcome:
    clock = FixedClock(NOW + timedelta(days=day))
    return backfill_stats(
        db.conn, valkey, HttpxYouTubeClient("test-key"), clock, daily_budget=budget
    )


def asked_for(api) -> list[list[str]]:
    return [c.request.url.params["id"].split(",") for c in api.video_calls.calls]


def stored_views(db) -> dict[str, int | None]:
    rows = db.conn.execute("SELECT video_id, view_count FROM youtube_videos").fetchall()
    return {row["video_id"]: row["view_count"] for row in rows}


def test_missing_view_counts_are_filled_in_batches_and_published_with_one_epoch_bump(
    db, api, valkey_db
):
    seed_videos(db, api, 121, unavailable=1)  # 120 available, then one that is not
    first, second = on_a_place(db, vid(0)), on_a_place(db, vid(1))

    outcome = run(db, valkey_db)

    assert outcome == BackfillOutcome(videos_updated=120, places_changed=2, deferred=0)
    # Three calls of at most 50 ids with "statistics" requested; the unavailable one is not asked.
    calls = asked_for(api)
    assert sorted(len(ids) for ids in calls) == [20, 50, 50]
    assert vid(120) not in {video_id for ids in calls for video_id in ids}
    assert all(
        "statistics" in c.request.url.params["part"].split(",") for c in api.video_calls.calls
    )
    views = stored_views(db)
    assert {v: views[v] for v in (vid(0), vid(119))} == {vid(0): 1, vid(119): 120}
    assert views[vid(120)] is None
    shares = db.conn.execute(
        "SELECT place_id::text AS place_id, youtube_view_count FROM ugc.place_stats"
    ).fetchall()
    assert {row["place_id"]: row["youtube_view_count"] for row in shares} == {first: 1, second: 2}
    assert valkey_db.get("food:epoch") == "1"
    units = db.conn.execute("SELECT units_used FROM youtube_quota_ledger").fetchone()
    assert units == {"units_used": 3}


def test_a_spent_budget_leaves_the_rest_for_the_next_run_and_still_publishes_what_was_filled(
    db, api, valkey_db
):
    seed_videos(db, api, 120)
    on_a_place(db, vid(0))

    outcome = run(db, valkey_db, budget=1)

    assert outcome == BackfillOutcome(videos_updated=50, places_changed=1, deferred=70)
    assert len(asked_for(api)) == 1
    views = stored_views(db)
    assert sum(count is None for count in views.values()) == 70
    assert views[vid(0)] == 1
    assert valkey_db.get("food:epoch") == "1"

    # The next day's run, with a budget again, reads exactly the 70 that are left.
    api.video_calls.reset()
    later = run(db, valkey_db, day=1)

    assert later == BackfillOutcome(videos_updated=70, places_changed=0, deferred=0)
    assert sorted(len(ids) for ids in asked_for(api)) == [20, 50]
    assert valkey_db.get("food:epoch") == "1"  # nothing new reached a place: no second bump


# Guard: green on arrival. It pins the idle run, which the schedule makes the common one.
def test_with_nothing_to_fill_the_backfill_calls_nothing_and_does_not_bump_the_epoch(
    db, api, valkey_db
):
    seed_videos(db, api, 3)
    on_a_place(db, vid(0))
    db.conn.execute("UPDATE youtube_videos SET view_count = 10")
    db.conn.execute("SELECT ugc.refresh_youtube_view_counts()")  # the shares are up to date, too

    outcome = run(db, valkey_db)

    assert outcome == BackfillOutcome(videos_updated=0, places_changed=0, deferred=0)
    assert api.video_calls.call_count == 0
    assert valkey_db.get("food:epoch") is None
    assert db.conn.execute("SELECT * FROM youtube_quota_ledger").fetchall() == []


def test_a_video_whose_owner_hides_the_count_stays_without_one_and_is_not_asked_for_twice(
    db, api, valkey_db
):
    seed_videos(db, api, 2)
    api.video(vid(1), statistics={})  # reported without a viewCount

    outcome = run(db, valkey_db)

    assert outcome == BackfillOutcome(videos_updated=1, places_changed=0, deferred=0)
    assert stored_views(db) == {vid(0): 1, vid(1): None}
    assert asked_for(api) == [[vid(0), vid(1)]]


# Guard: green on arrival, because of the `finally` in backfill_stats.
def test_a_failure_part_way_still_publishes_the_counts_already_stored_and_is_raised(
    db, api, valkey_db
):
    seed_videos(db, api, 120)
    on_a_place(db, vid(0))
    real = HttpxYouTubeClient("test-key")

    class FailsOnTheSecondCall:
        calls = 0

        def list_playlist_items(self, playlist_id, page_token):
            return real.list_playlist_items(playlist_id, page_token)

        def list_videos(self, video_ids):
            self.calls += 1
            if self.calls == 2:
                raise YouTubeUnavailable("YouTube is down")
            return real.list_videos(video_ids)

    with pytest.raises(YouTubeUnavailable):
        backfill_stats(db.conn, valkey_db, FailsOnTheSecondCall(), FixedClock(), daily_budget=500)

    assert sum(count is not None for count in stored_views(db).values()) == 50
    shares = db.conn.execute("SELECT youtube_view_count FROM ugc.place_stats").fetchall()
    assert shares == [{"youtube_view_count": 1}]
    assert valkey_db.get("food:epoch") == "1"


def test_a_quota_refusal_stops_the_backfill_defers_the_rest_and_closes_the_day(db, api, valkey_db):
    seed_videos(db, api, 120)
    on_a_place(db, vid(0))
    serve = api.video_calls.side_effect
    served = []

    def refuses_after_the_first_call(request: httpx.Request) -> httpx.Response:
        served.append(request)
        if len(served) > 1:
            return httpx.Response(403, json={"error": {"errors": [{"reason": "quotaExceeded"}]}})
        return serve(request)

    api.video_calls.mock(side_effect=refuses_after_the_first_call)

    outcome = run(db, valkey_db)

    assert outcome == BackfillOutcome(videos_updated=50, places_changed=1, deferred=70)
    assert valkey_db.get("food:epoch") == "1"
    # The day is closed: a second run the same day defers everything without a call.
    api.video_calls.reset()
    assert run(db, valkey_db) == BackfillOutcome(videos_updated=0, places_changed=0, deferred=70)
    assert api.video_calls.call_count == 0
