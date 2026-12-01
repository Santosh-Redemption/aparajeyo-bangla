"""Slice 4.8: the signals that the worker alerts of Guide §10.3 read exist."""

from collections.abc import Iterator
from functools import partial

import pytest
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from signals import points
from youtube_api import FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_shared import telemetry
from food_shared.probes import import_reject_ratio, oldest_video_verification_days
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


def test_the_database_probes_show_as_gauges(food_db, reader):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    food_db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, published_at, duration_seconds,"
        " last_verified_at) VALUES ('video000001', %s, 'A food vlog', now(), 600,"
        " now() - interval '30 days')",
        (CHANNEL,),
    )
    telemetry.watch_database_probes(
        partial(oldest_video_verification_days, food_db.conn),
        partial(import_reject_ratio, food_db.conn),
    )

    (age,) = points(reader, "food_video_verification_age_days_max")
    assert age.value == pytest.approx(30, abs=0.01)
    # No import has run: nothing to measure, so nothing is reported.
    assert points(reader, "food_import_reject_ratio") == []
