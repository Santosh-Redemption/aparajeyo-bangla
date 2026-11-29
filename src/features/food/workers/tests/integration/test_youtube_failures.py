"""Slice 3.7: a failure stays in its channel, and a permanent one is dead-lettered."""

from datetime import timedelta

import httpx
import pytest
from youtube_api import API, NOW, FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.dead_letters import on_failure
from food_youtube_index.errors import NonRetryableException, YouTubeUnavailable
from food_youtube_index.index import index_channel

GOOD, BAD = channel_id("a"), channel_id("b")


@pytest.fixture
def db(food_db):
    food_db.migrate()
    add_channel(food_db, GOOD)
    add_channel(food_db, BAD)
    return food_db


def failing_playlist(http_mock, channel: str, response: httpx.Response):
    """Must be registered before YouTubeApi: the first matching route answers."""
    return http_mock.get(f"{API}/playlistItems", params={"playlistId": uploads(channel)}).mock(
        return_value=response
    )


def youtube_with(http_mock) -> YouTubeApi:
    api = YouTubeApi(http_mock)
    api.playlist(uploads(GOOD), ["good0000001"])
    api.playlist(uploads(BAD), ["bad00000001"])
    return api


def run(db, channel: str):
    index_channel(db.conn, HttpxYouTubeClient("test-key"), FixedClock(), channel, daily_budget=500)


def run_row(db, channel: str) -> dict:
    return db.conn.execute(
        "SELECT status, attempts, units_used, error FROM youtube_index_runs WHERE channel_id = %s",
        (channel,),
    ).fetchone()


def test_a_server_error_fails_that_channel_only_and_a_retry_resumes_it(db, http_mock):
    broken = failing_playlist(http_mock, BAD, httpx.Response(500))
    youtube_with(http_mock)
    run(db, GOOD)

    with pytest.raises(YouTubeUnavailable):
        run(db, BAD)

    videos = db.conn.execute("SELECT video_id FROM youtube_videos").fetchall()
    assert videos == [{"video_id": "good0000001"}]
    failed = run_row(db, BAD)
    assert (failed["status"], failed["units_used"]) == ("failed", 1)
    assert "500" in failed["error"]

    broken.mock(side_effect=None, return_value=httpx.Response(200, json={"items": []}))
    run(db, BAD)

    assert run_row(db, BAD) == {
        "status": "succeeded",
        "attempts": 2,
        "units_used": 2,
        "error": None,
    }


def refusal(status: int, reason: str) -> httpx.Response:
    """The Data API's error body."""
    return httpx.Response(status, json={"error": {"code": status, "errors": [{"reason": reason}]}})


def dead_letter(db, clock: FixedClock, error: Exception) -> None:
    key = f"{BAD}:2026-11-28"
    on_failure(
        db.conn,
        clock,
        workflow="food_youtube_daily",
        step="index_channel",
        idempotency_key=key,
        payload={"channel_id": BAD, "bst_date": "2026-11-28"},
        error=error,
    )


def test_a_quota_refusal_is_permanent_and_dead_lettered_once(db, http_mock):
    failing_playlist(http_mock, BAD, refusal(403, "quotaExceeded"))
    youtube_with(http_mock)

    with pytest.raises(NonRetryableException) as raised:
        run(db, BAD)
    later = NOW + timedelta(minutes=5)
    dead_letter(db, FixedClock(), raised.value)
    dead_letter(db, FixedClock(later), raised.value)

    rows = db.conn.execute(
        "SELECT workflow, step, idempotency_key, payload, error_class, error_message, attempts,"
        " first_failed_at, last_failed_at FROM youtube_dead_letters"
    ).fetchall()
    assert rows == [
        {
            "workflow": "food_youtube_daily",
            "step": "index_channel",
            "idempotency_key": f"{BAD}:2026-11-28",
            "payload": {"channel_id": BAD, "bst_date": "2026-11-28"},
            "error_class": "YouTubeQuotaRejected",
            "error_message": "playlistItems: HTTP 403 quotaExceeded",
            "attempts": 2,
            "first_failed_at": NOW,
            "last_failed_at": later,
        }
    ]


def test_after_a_quota_refusal_the_other_channels_are_deferred_without_a_call(db, http_mock):
    failing_playlist(http_mock, BAD, refusal(403, "quotaExceeded"))
    api = youtube_with(http_mock)
    with pytest.raises(NonRetryableException):
        run(db, BAD)

    run(db, GOOD)

    assert api.playlist_calls.call_count == 0
    assert run_row(db, GOOD)["status"] == "deferred"
    ledger = db.conn.execute("SELECT units_used FROM youtube_quota_ledger").fetchone()
    assert ledger == {"units_used": 1}


@pytest.mark.parametrize(
    ("outcome", "expected"),
    [
        (refusal(404, "playlistNotFound"), NonRetryableException),
        (refusal(400, "badRequest"), NonRetryableException),
        (httpx.Response(403, text="not json"), NonRetryableException),
        (refusal(429, "rateLimitExceeded"), YouTubeUnavailable),
        (refusal(403, "rateLimitExceeded"), YouTubeUnavailable),
        (httpx.ConnectError("connection reset"), YouTubeUnavailable),
        (httpx.ReadTimeout("timed out"), YouTubeUnavailable),
    ],
    ids=["404", "400", "403-unreadable", "429", "rate-limit", "reset", "timeout"],
)
def test_each_failure_is_classified_as_permanent_or_retryable(db, http_mock, outcome, expected):
    route = http_mock.get(f"{API}/playlistItems")
    if isinstance(outcome, httpx.Response):
        route.mock(return_value=outcome)
    else:
        route.mock(side_effect=outcome)

    with pytest.raises(expected):
        run(db, BAD)

    assert run_row(db, BAD)["status"] == "failed"
