"""Slice 3.8: daily re-verification keeps every stored video fresher than 30 days."""

from datetime import timedelta

import httpx
import pytest
from youtube_api import NOW, FixedClock, YouTubeApi, add_channel, channel_id

from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.errors import NonRetryableException, YouTubeUnavailable
from food_youtube_index.revalidate import revalidate_videos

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


def seed_videos(db, api, count: int) -> None:
    """Videos 0..count-1, as stored and as served. A higher number was verified longer ago."""
    for n in range(count):
        api.video(vid(n))
        db.conn.execute(
            "INSERT INTO youtube_videos (video_id, channel_id, title, description,"
            " published_at, duration_seconds, last_verified_at)"
            " VALUES (%s, %s, 'A food vlog', '', '2026-11-01T10:00:00Z', 600, %s)",
            (vid(n), CHANNEL, NOW - timedelta(days=1, minutes=n)),
        )


def run(db, valkey, *, day: int = 0, budget: int = 500) -> int:
    clock = FixedClock(NOW + timedelta(days=day))
    return revalidate_videos(
        db.conn, valkey, HttpxYouTubeClient("test-key"), clock, daily_budget=budget
    )


def verified_now(db) -> list[str]:
    rows = db.conn.execute(
        "SELECT video_id FROM youtube_videos WHERE last_verified_at = %s ORDER BY 1", (NOW,)
    ).fetchall()
    return [row["video_id"] for row in rows]


def asked_for(api) -> list[list[str]]:
    return [c.request.url.params["id"].split(",") for c in api.video_calls.calls]


def test_the_batch_is_a_twenty_fifth_of_the_videos_oldest_first(db, api, valkey_db):
    seed_videos(db, api, 100)

    run(db, valkey_db)

    assert [sorted(ids) for ids in asked_for(api)] == [[vid(96), vid(97), vid(98), vid(99)]]
    assert verified_now(db) == [vid(96), vid(97), vid(98), vid(99)]


def test_unavailable_videos_are_checked_too_after_the_available_ones(db, api, valkey_db):
    seed_videos(db, api, 30)
    db.conn.execute(
        "UPDATE youtube_videos SET is_available = false WHERE video_id >= %s", (vid(26),)
    )

    run(db, valkey_db)

    # A twenty-fifth of the 26 available videos, then of the 4 unavailable ones, oldest first.
    assert asked_for(api) == [[vid(25), vid(24), vid(29)]]


def on_a_place(db, video_id: str) -> None:
    place_id = db.insert_place()
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES (%s, %s, 0.95, 'chapter', 'auto_approved')",
        (video_id, place_id),
    )


def shown(db) -> list[str]:
    return db.conn.execute("SELECT youtube_video_ids AS ids FROM places").fetchone()["ids"]


def availability(db, video_id: str) -> dict:
    return db.conn.execute(
        "SELECT is_available, last_verified_at FROM youtube_videos WHERE video_id = %s",
        (video_id,),
    ).fetchone()


@pytest.mark.parametrize(
    "gone",
    [None, {"embeddable": False}, {"privacy": "private"}],
    ids=["absent", "not-embeddable", "private"],
)
def test_a_video_that_can_no_longer_be_shown_leaves_its_place(db, api, valkey_db, gone):
    seed_videos(db, api, 1)
    on_a_place(db, vid(0))
    assert shown(db) == [vid(0)]
    if gone is None:
        api.remove(vid(0))
    else:
        api.video(vid(0), **gone)

    run(db, valkey_db)

    assert availability(db, vid(0)) == {"is_available": False, "last_verified_at": NOW}
    assert shown(db) == []
    assert valkey_db.get("food:epoch") == "1"


def test_a_video_that_is_unchanged_only_gets_a_new_verification_time(db, api, valkey_db):
    seed_videos(db, api, 1)
    on_a_place(db, vid(0))

    run(db, valkey_db)

    assert availability(db, vid(0)) == {"is_available": True, "last_verified_at": NOW}
    assert shown(db) == [vid(0)]
    assert valkey_db.get("food:epoch") is None


@pytest.mark.parametrize("edit", [{}, {"title": "New title"}], ids=["same-text", "edited"])
def test_a_video_that_can_be_shown_again_returns_to_its_place(db, api, valkey_db, edit):
    seed_videos(db, api, 1)
    on_a_place(db, vid(0))
    api.remove(vid(0))
    run(db, valkey_db)
    assert shown(db) == []
    api.video(vid(0), **edit)

    changed = run(db, valkey_db, day=1)

    assert changed == 1
    assert availability(db, vid(0)) == {
        "is_available": True,
        "last_verified_at": NOW + timedelta(days=1),
    }
    assert shown(db) == [vid(0)]
    assert valkey_db.get("food:epoch") == "2"


def test_a_video_that_stays_unavailable_is_not_removed_again(db, api, valkey_db):
    seed_videos(db, api, 1)
    api.remove(vid(0))
    run(db, valkey_db)

    changed = run(db, valkey_db, day=1)

    assert changed == 0
    assert availability(db, vid(0)) == {
        "is_available": False,
        "last_verified_at": NOW + timedelta(days=1),
    }
    assert valkey_db.get("food:epoch") == "1"
    removed = db.conn.execute(
        "SELECT videos_removed FROM youtube_revalidate_runs ORDER BY bst_date"
    ).fetchall()
    assert [row["videos_removed"] for row in removed] == [1, 0]


def test_one_call_asks_for_at_most_fifty_videos(db, api, valkey_db):
    seed_videos(db, api, 1275)  # a batch of 51

    run(db, valkey_db)

    assert [len(ids) for ids in asked_for(api)] == [50, 1]
    assert len(verified_now(db)) == 51


def run_row(db) -> dict:
    return db.conn.execute(
        "SELECT status, batch_size, videos_checked, videos_removed, units_used"
        " FROM youtube_revalidate_runs"
    ).fetchone()


def test_a_second_run_on_the_same_day_calls_nothing(db, api, valkey_db):
    seed_videos(db, api, 100)
    api.remove(vid(99))
    run(db, valkey_db)
    api.video_calls.reset()

    run(db, valkey_db)

    assert api.video_calls.call_count == 0
    assert run_row(db) == {
        "status": "succeeded",
        "batch_size": 4,
        "videos_checked": 4,
        "videos_removed": 1,
        "units_used": 1,
    }


def test_a_failed_run_is_resumed_by_the_retry(db, api, valkey_db, http_mock):
    seed_videos(db, api, 1)
    api.video_calls.mock(return_value=httpx.Response(500))
    with pytest.raises(YouTubeUnavailable):
        run(db, valkey_db)
    assert run_row(db)["status"] == "failed"
    api.recover()

    run(db, valkey_db)

    assert run_row(db) == {
        "status": "succeeded",
        "batch_size": 1,
        "videos_checked": 1,
        "videos_removed": 0,
        "units_used": 2,
    }


def test_a_spent_budget_defers_the_rest_of_the_batch(db, api, valkey_db):
    seed_videos(db, api, 1275)  # a batch of 51: two calls
    api.remove(vid(1274))

    run(db, valkey_db, budget=1)

    row = run_row(db)
    assert (row["status"], row["videos_checked"], row["units_used"]) == ("deferred", 50, 1)
    assert valkey_db.get("food:epoch") == "1"


def test_a_quota_refusal_closes_the_day(db, api, valkey_db):
    seed_videos(db, api, 1)
    api.video_calls.mock(
        return_value=httpx.Response(403, json={"error": {"errors": [{"reason": "quotaExceeded"}]}})
    )

    with pytest.raises(NonRetryableException):
        run(db, valkey_db)

    ledger = db.conn.execute("SELECT units_budget, units_used FROM youtube_quota_ledger").fetchone()
    assert ledger == {"units_budget": 1, "units_used": 1}
    assert run_row(db)["status"] == "failed"


def content(db, video_id: str) -> dict:
    return db.conn.execute(
        "SELECT title, description, content_changed_at FROM youtube_videos WHERE video_id = %s",
        (video_id,),
    ).fetchone()


def test_edited_text_is_refreshed_marked_as_changed_and_published(db, api, valkey_db):
    seed_videos(db, api, 1)
    api.video(vid(0), title="New title", description="12:34 Nanna Biryani")

    run(db, valkey_db)

    assert content(db, vid(0)) == {
        "title": "New title",
        "description": "12:34 Nanna Biryani",
        "content_changed_at": NOW,
    }
    assert valkey_db.get("food:epoch") == "1"


def stored(db, video_id: str) -> dict:
    return db.conn.execute(
        "SELECT view_count, content_changed_at, content_hash FROM youtube_videos"
        " WHERE video_id = %s",
        (video_id,),
    ).fetchone()


def test_revalidation_refreshes_the_view_count_without_marking_it_changed(db, api, valkey_db):
    seed_videos(db, api, 1)  # stored with an unknown view count
    api.video(vid(0), views=500)
    first = stored(db, vid(0))
    assert first["view_count"] is None

    run(db, valkey_db)

    after_first = stored(db, vid(0))
    assert after_first["view_count"] == 500
    api.video(vid(0), views=900)
    run(db, valkey_db, day=1)

    after_second = stored(db, vid(0))
    assert after_second["view_count"] == 900
    # Views are not the text the matcher reads: no re-match, and nothing to publish.
    assert after_second["content_changed_at"] == first["content_changed_at"]
    assert after_second["content_hash"] == first["content_hash"]
    assert valkey_db.get("food:epoch") is None


def test_a_response_without_a_view_count_keeps_the_last_known_one(db, api, valkey_db):
    seed_videos(db, api, 1)
    api.video(vid(0), views=500)
    run(db, valkey_db)
    api.video(vid(0), statistics={})  # the owner hides the count, or it is missing for a moment

    run(db, valkey_db, day=1)

    assert stored(db, vid(0))["view_count"] == 500
