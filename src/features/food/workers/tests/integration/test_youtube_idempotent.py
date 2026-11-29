"""Slice 3.3: running the same channel and day again is a no-op."""

from datetime import timedelta

import pytest
from youtube_api import NOW, FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.index import index_channel

CHANNEL = channel_id("a")


@pytest.fixture
def db(food_db):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    return food_db


@pytest.fixture
def api(http_mock):
    api = YouTubeApi(http_mock)
    api.playlist(uploads(CHANNEL), ["video000001"])
    return api


def run(db):
    return index_channel(
        db.conn, HttpxYouTubeClient("test-key"), FixedClock(), CHANNEL, daily_budget=500
    )


def units_used(db) -> int:
    return db.conn.execute("SELECT units_used FROM youtube_quota_ledger").fetchone()["units_used"]


def test_a_second_run_on_the_same_day_calls_nothing(db, api, http_mock):
    run(db)
    http_mock.reset()

    run(db)

    assert http_mock.calls.call_count == 0
    assert units_used(db) == 2
    row = db.conn.execute(
        "SELECT status, pages_fetched, videos_new, units_used, finished_at IS NOT NULL AS finished"
        " FROM youtube_index_runs"
    ).fetchone()
    assert row == {
        "status": "succeeded",
        "pages_fetched": 1,
        "videos_new": 1,
        "units_used": 2,
        "finished": True,
    }


@pytest.mark.parametrize(("age_minutes", "calls"), [(31, 2), (29, 0)])
def test_only_a_stale_running_run_is_resumed(db, api, http_mock, age_minutes, calls):
    db.conn.execute(
        "INSERT INTO youtube_index_runs (channel_id, bst_date, status, started_at)"
        " VALUES (%s, %s, 'running', %s)",
        (CHANNEL, NOW.date(), NOW - timedelta(minutes=age_minutes)),
    )

    run(db)

    assert http_mock.calls.call_count == calls
