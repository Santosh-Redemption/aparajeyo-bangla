"""Slice 3.6: only public, embeddable, processed videos with a duration are stored."""

import pytest
from youtube_api import FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.index import index_channel

CHANNEL = channel_id("a")


@pytest.mark.parametrize(
    "unfit",
    [
        {"privacy": "unlisted"},
        {"embeddable": False},
        {"upload": "uploaded"},
        {"duration": None},
    ],
    ids=["unlisted", "not-embeddable", "not-processed", "no-duration"],
)
def test_an_unfit_video_is_not_stored(food_db, http_mock, unfit):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    api = YouTubeApi(http_mock)
    api.playlist(uploads(CHANNEL), ["unfit000001", "valid000001"])
    api.video("unfit000001", **unfit)
    api.video("valid000001", duration="PT1H2M3S")

    index_channel(
        food_db.conn, HttpxYouTubeClient("test-key"), FixedClock(), CHANNEL, daily_budget=500
    )

    rows = food_db.conn.execute("SELECT video_id, duration_seconds FROM youtube_videos").fetchall()
    assert rows == [{"video_id": "valid000001", "duration_seconds": 3723}]
