"""Slice 3.4: the quota guard is atomic and per call."""

import logging
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from youtube_api import FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.index import index_channel

FIRST, SECOND = channel_id("a"), channel_id("b")


@pytest.fixture
def api(food_db, http_mock):
    """Two channels whose uploads need five calls or more."""
    food_db.migrate()
    api = YouTubeApi(http_mock)
    for letter, channel in (("a", FIRST), ("b", SECOND)):
        add_channel(food_db, channel)
        api.playlist(uploads(channel), *([f"{letter}-page{n}-01"] for n in range(3)))
    return api


def run(conn, channel: str, budget: int):
    index_channel(conn, HttpxYouTubeClient("test-key"), FixedClock(), channel, daily_budget=budget)


def units_used(db) -> int:
    return db.conn.execute("SELECT units_used FROM youtube_quota_ledger").fetchone()["units_used"]


def test_the_call_after_the_budget_is_not_made_and_the_run_is_deferred(
    food_db, api, http_mock, caplog
):
    caplog.set_level(logging.INFO, logger="food_youtube_index.quota")

    run(food_db.conn, FIRST, budget=3)

    assert http_mock.calls.call_count == 3
    assert units_used(food_db) == 3
    status = food_db.conn.execute("SELECT status FROM youtube_index_runs").fetchone()
    assert status == {"status": "deferred"}
    assert [r.getMessage() for r in caplog.records] == [
        'food_youtube_units_used_total{call="playlistItems.list"} +1',
        'food_youtube_units_used_total{call="videos.list"} +1',
        'food_youtube_units_used_total{call="playlistItems.list"} +1',
    ]


def test_two_workers_never_share_the_last_unit(food_db, api, http_mock):
    def index(channel: str) -> None:
        with psycopg.connect(food_db.url) as conn:
            run(conn, channel, budget=4)

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(index, (FIRST, SECOND)))

    assert http_mock.calls.call_count == 4
    assert units_used(food_db) == 4
