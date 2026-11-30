"""Slice 3.1: one channel is indexed, matched and surfaced on the place."""

from matching import GAZETTEER
from youtube_api import FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_video_match.match import match_incremental
from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.index import index_channel

CHANNEL = channel_id("a")


def test_a_chapter_naming_a_place_puts_the_video_on_that_place(food_db, http_mock, valkey_db):
    food_db.migrate()
    food_db.seed_geo()
    add_channel(food_db, CHANNEL)
    place_id = food_db.insert_place(
        name_en="Nanna Biryani", name_norm="nanna biryani", name_roman="nanna biryani"
    )
    api = YouTubeApi(http_mock)
    api.playlist(uploads(CHANNEL), ["video000001", "video000002"])
    api.video("video000001", description="Today's tour\n12:34 Nanna Biryani, Old Dhaka\n")
    clock = FixedClock()

    index_channel(food_db.conn, HttpxYouTubeClient("test-key"), clock, CHANNEL, daily_budget=500)
    match_incremental(food_db.conn, valkey_db, clock, GAZETTEER)

    videos = food_db.conn.execute("SELECT video_id FROM youtube_videos ORDER BY 1").fetchall()
    assert [v["video_id"] for v in videos] == ["video000001", "video000002"]
    matches = food_db.conn.execute(
        "SELECT video_id, place_id::text AS place_id, status, method, start_seconds"
        " FROM video_place_matches"
    ).fetchall()
    assert matches == [
        {
            "video_id": "video000001",
            "place_id": place_id,
            "status": "auto_approved",
            "method": "chapter",
            "start_seconds": 754,
        }
    ]
    place = food_db.conn.execute("SELECT youtube_video_ids AS ids FROM places").fetchone()
    assert place == {"ids": ["video000001"]}
    ledger = food_db.conn.execute(
        "SELECT bst_date::text AS bst_date, units_used FROM youtube_quota_ledger"
    ).fetchall()
    assert ledger == [{"bst_date": "2026-11-28", "units_used": 2}]
