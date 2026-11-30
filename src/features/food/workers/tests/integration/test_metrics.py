"""Slice 4.8: the signals that the worker alerts of Guide §10.3 read exist."""

from collections.abc import Iterator

import pytest
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from signals import points
from youtube_api import FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_shared import telemetry
from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.dead_letters import on_failure
from food_youtube_index.index import index_channel

CHANNEL = channel_id("a")


@pytest.fixture
def reader() -> Iterator[InMemoryMetricReader]:
    reader = InMemoryMetricReader()
    telemetry.use([reader])
    yield reader
    telemetry.use([])


def test_an_index_run_counts_the_units_it_spends(food_db, http_mock, reader):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    YouTubeApi(http_mock).playlist(uploads(CHANNEL), ["video000001"])

    index_channel(
        food_db.conn, HttpxYouTubeClient("test-key"), FixedClock(), CHANNEL, daily_budget=500
    )

    assert http_mock.calls.call_count == 2
    units = points(reader, "food_youtube_units_used_total")
    assert sum(point.value for point in units) == 2
    assert {point.attributes["call"] for point in units} == {"playlistItems.list", "videos.list"}


def test_a_dead_letter_shows_as_open(food_db, reader):
    food_db.migrate()

    on_failure(
        food_db.conn,
        FixedClock(),
        workflow="food_youtube_daily",
        step="plan_run",
        idempotency_key="2026-11-28",
        payload={"bst_date": "2026-11-28"},
        error=RuntimeError("boom"),
    )

    # Read twice: the gauge keeps reporting until the count changes.
    for _ in range(2):
        assert [point.value for point in points(reader, "food_dead_letters_open")] == [1]
