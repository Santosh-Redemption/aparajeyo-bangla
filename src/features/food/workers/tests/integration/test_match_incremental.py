"""Slice 3.15: matching is incremental and bumps the epoch only when something changed."""

from datetime import timedelta

import pytest
from matching import CHANNEL, matches, run, seed_channel, seed_place
from youtube_api import NOW, FixedClock, YouTubeApi, uploads

from food_video_match.match import MatchOutcome
from food_youtube_index.client import HttpxYouTubeClient
from food_youtube_index.index import index_channel
from food_youtube_index.revalidate import revalidate_videos

FIRST, SECOND = "video000001", "video000002"


@pytest.fixture
def api(http_mock):
    api = YouTubeApi(http_mock)
    api.playlist(uploads(CHANNEL), [FIRST, SECOND])
    api.video(FIRST, title="Lunch in Old Dhaka", description="Nanna Biryani")
    api.video(SECOND, title="A walk")
    return api


@pytest.fixture
def db(food_db, api):
    """Two videos as the indexer stores them."""
    seed_channel(food_db)
    seed_place(food_db, "nanna biryani")
    seed_place(food_db, "kacchi bhai")
    index_channel(
        food_db.conn, HttpxYouTubeClient("test-key"), FixedClock(), CHANNEL, daily_budget=500
    )
    return food_db


def epoch(valkey) -> int:
    return int(valkey.get("food:epoch") or 0)


def later(days: int) -> FixedClock:
    return FixedClock(NOW + timedelta(days=days))


def test_c1_a_second_run_with_nothing_new_processes_nothing(db, valkey_db):
    assert run(db, valkey_db, clock=later(0)) == MatchOutcome(videos_matched=2, rows_changed=1)
    assert epoch(valkey_db) == 1

    assert run(db, valkey_db, clock=later(1)) == MatchOutcome(videos_matched=0, rows_changed=0)
    assert epoch(valkey_db) == 1


def test_c2_only_the_video_whose_text_changed_is_matched_again(db, api, valkey_db):
    run(db, valkey_db, clock=later(0))
    hashes = "SELECT video_id, content_hash FROM youtube_videos ORDER BY video_id"
    before = db.conn.execute(hashes).fetchall()
    api.video(SECOND, title="A walk", description="Kacchi Bhai, Old Dhaka")
    # Two videos make a batch of one: verify each on its own day.
    for day in (1, 2):
        revalidate_videos(
            db.conn, valkey_db, HttpxYouTubeClient("test-key"), later(day), daily_budget=500
        )
    after = db.conn.execute(hashes).fetchall()

    outcome = run(db, valkey_db, clock=later(3))

    assert (before[0], before[1]["content_hash"] != after[1]["content_hash"]) == (after[0], True)
    assert outcome == MatchOutcome(videos_matched=1, rows_changed=1)
    assert [row["video_id"] for row in matches(db)].count(SECOND) == 1


def test_c3_a_full_run_matches_every_video_again(db, valkey_db):
    run(db, valkey_db, clock=later(0))
    seed_place(db, "a walk")  # as a POI import would

    outcome = run(db, valkey_db, clock=later(1), full=True)

    assert outcome.videos_matched == 2


def test_a_full_run_that_changes_no_row_leaves_the_epoch(db, valkey_db):
    run(db, valkey_db, clock=later(0))

    assert run(db, valkey_db, clock=later(1), full=True) == MatchOutcome(2, 0)
    assert epoch(valkey_db) == 1
