"""Slice 3.2: paging is incremental, and a backfill resumes across days."""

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


def run(db, *, day: int = 0, budget: int = 500):
    clock = FixedClock(NOW + timedelta(days=day))
    return index_channel(
        db.conn, HttpxYouTubeClient("test-key"), clock, CHANNEL, daily_budget=budget
    )


def stored(db) -> list[str]:
    rows = db.conn.execute("SELECT video_id FROM youtube_videos ORDER BY 1").fetchall()
    return [row["video_id"] for row in rows]


def channel_row(db) -> dict:
    return db.conn.execute(
        "SELECT backfill_page_token AS token, backfill_complete AS complete FROM youtube_channels"
    ).fetchone()


def indexed_history(db, api, *video_ids: str) -> None:
    """A channel whose backfill finished on an earlier day with these videos."""
    api.playlist(uploads(CHANNEL), list(video_ids))
    run(db, day=-1)


def test_a_known_video_ends_the_walk(db, http_mock):
    api = YouTubeApi(http_mock)
    indexed_history(db, api, "known000001")
    api.playlist(uploads(CHANNEL), ["new00000001", "new00000002", "known000001"], ["older000001"])
    api.playlist_calls.reset()

    run(db)

    assert api.playlist_calls.call_count == 1
    assert stored(db) == ["known000001", "new00000001", "new00000002"]


def test_a_backfill_stops_at_the_budget_and_resumes_the_next_day(db, http_mock):
    api = YouTubeApi(http_mock)
    api.playlist(uploads(CHANNEL), *([f"page{n}video01"] for n in range(5)))

    run(db, budget=6)  # three pages: each costs a playlistItems and a videos call

    assert stored(db) == ["page0video01", "page1video01", "page2video01"]
    assert channel_row(db) == {"token": "page-3", "complete": False}
    api.playlist_calls.reset()

    run(db, day=1)

    first = api.playlist_calls.calls[0].request.url.params["pageToken"]
    assert first == "page-3"
    assert len(stored(db)) == 5
    assert channel_row(db) == {"token": None, "complete": True}


def test_an_interrupted_incremental_walk_loses_no_video(db, http_mock):
    api = YouTubeApi(http_mock)
    indexed_history(db, api, "known000001")
    api.playlist(uploads(CHANNEL), ["new00000002"], ["new00000001", "known000001"])

    run(db, budget=2)  # enough for the first page only
    run(db, day=1)

    assert stored(db) == ["known000001", "new00000001", "new00000002"]
    assert channel_row(db) == {"token": None, "complete": True}


def test_an_interrupted_incremental_walk_does_not_restart_the_backfill(db, http_mock):
    api = YouTubeApi(http_mock)
    indexed_history(db, api, "known000001")
    api.playlist(uploads(CHANNEL), ["new00000002"], ["new00000001", "known000001"], ["older000001"])

    run(db, budget=2)  # enough for the first page only

    assert channel_row(db) == {"token": "page-1", "complete": True}
    api.playlist_calls.reset()

    run(db, day=1)

    assert api.playlist_calls.call_count == 1  # it ends at the old video, not at the last page
    assert stored(db) == ["known000001", "new00000001", "new00000002"]


@pytest.mark.parametrize(
    "first_page",
    [["new00000002"], ["unfit000001", "new00000002"]],
    ids=["all-stored", "with-an-unfit-video"],
)
def test_a_resumed_walk_passes_the_videos_that_new_uploads_pushed_down(db, http_mock, first_page):
    api = YouTubeApi(http_mock)
    indexed_history(db, api, "known000001")
    api.video("unfit000001", embeddable=False)
    older_page = ["new00000001", "known000001"]
    api.playlist(uploads(CHANNEL), first_page, older_page)
    run(db, budget=2)  # enough for the first page only
    # An upload since then: the saved token now leads to the page that was already read.
    api.playlist(uploads(CHANNEL), ["new00000003"], first_page, older_page)

    run(db, day=1)
    run(db, day=2)

    assert stored(db) == ["known000001", "new00000001", "new00000002", "new00000003"]
