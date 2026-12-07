"""Runbook (Guide §10.4): "replay dead letters" -> `food-youtube-index --replay-dead-letters`.

The command reads the real clock, so the letters here are dated from now.
"""

import json
from datetime import datetime, timedelta

import pytest
from youtube_api import API, FixedClock, YouTubeApi, add_channel, channel_id, uploads

from food_shared.clock import BST
from food_youtube_index.dead_letters import on_failure
from food_youtube_index.replay import main

CHANNEL = channel_id("a")
NOW = datetime.now(BST)
TODAY = NOW.date()


@pytest.fixture
def db(food_db, valkey_db, valkey_url, monkeypatch):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    environment = {
        "VALKEY_URL": valkey_url,
        "YOUTUBE_API_KEY": "test-key",
        "YOUTUBE_DAILY_UNIT_BUDGET": "500",
        "FOOD_API_BASE_URL": "http://food-api.test",
        "GEO_CODES_PATH": "data/geo_codes.v03.json",
    }
    for name, value in environment.items():
        monkeypatch.setenv(name, value)
    return food_db


def dead_letter(db, step: str, key: str, payload: dict, *, days_ago: int = 0) -> None:
    on_failure(
        db.conn,
        FixedClock(NOW - timedelta(days=days_ago)),
        workflow="food_youtube_daily",
        step=step,
        idempotency_key=key,
        payload=payload,
        error=RuntimeError("the first failure"),
    )


def channel_letter(db, channel: str, *, days_ago: int = 0) -> None:
    day = str(TODAY - timedelta(days=days_ago))
    dead_letter(
        db,
        "index_channel",
        f"{channel}:{day}",
        {"channel_id": channel, "bst_date": day},
        days_ago=days_ago,
    )


def add_unmatched_video(db) -> None:
    """A stored video that names a place and that no match run has seen."""
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, description, published_at,"
        " duration_seconds, last_verified_at, content_hash, content_changed_at)"
        " VALUES ('video000009', %s, 'A food tour', '0:10 Nanna Biryani, Old Dhaka', now(), 600,"
        " now(), 'hash', now())",
        (CHANNEL,),
    )


def replay(monkeypatch, capsys, *args: str) -> tuple[int, dict]:
    """The exit code and the JSON that the command prints."""
    monkeypatch.setattr("sys.argv", ["food-youtube-index", "--replay-dead-letters", *args])
    code = 0
    try:
        main()
    except SystemExit as stopped:
        code = int(stopped.code or 0)
    return code, json.loads(capsys.readouterr().out)


def letters(db) -> list[tuple[str, int, bool]]:
    """(step, attempts, resolved) of every letter."""
    rows = db.conn.execute(
        "SELECT step, attempts, resolved_at IS NOT NULL AS resolved FROM youtube_dead_letters"
        " ORDER BY idempotency_key"
    ).fetchall()
    return [(row["step"], row["attempts"], row["resolved"]) for row in rows]


def test_a_replayed_channel_is_indexed_and_its_letter_resolved(db, http_mock, monkeypatch, capsys):
    YouTubeApi(http_mock).playlist(uploads(CHANNEL), ["video000001"])
    channel_letter(db, CHANNEL, days_ago=1)

    outcome = replay(monkeypatch, capsys)

    assert outcome == (0, {"resolved": 1, "left_open": 0, "failed": 0})
    videos = db.conn.execute("SELECT video_id FROM youtube_videos").fetchall()
    assert videos == [{"video_id": "video000001"}]
    assert letters(db) == [("index_channel", 1, True)]
    # The quota spent now is today's, whenever the failure was.
    ledger = db.conn.execute("SELECT bst_date, units_used FROM youtube_quota_ledger").fetchall()
    assert ledger == [{"bst_date": TODAY, "units_used": 2}]


def test_work_that_still_fails_stays_open_and_does_not_stop_the_others(
    db, http_mock, monkeypatch, capsys
):
    broken = channel_id("b")
    add_channel(db, broken)
    http_mock.get(f"{API}/playlistItems", params={"playlistId": uploads(broken)}).respond(404)
    YouTubeApi(http_mock).playlist(uploads(CHANNEL), ["video000001"])
    channel_letter(db, broken, days_ago=2)  # the older letter goes first
    channel_letter(db, CHANNEL, days_ago=1)

    outcome = replay(monkeypatch, capsys)

    assert outcome == (1, {"resolved": 1, "left_open": 0, "failed": 1})
    rows = db.conn.execute(
        "SELECT payload->>'channel_id' AS channel, attempts, resolved_at IS NOT NULL AS resolved,"
        " error_class FROM youtube_dead_letters ORDER BY channel"
    ).fetchall()
    assert rows == [
        {"channel": CHANNEL, "attempts": 1, "resolved": True, "error_class": "RuntimeError"},
        {"channel": broken, "attempts": 2, "resolved": False, "error_class": "YouTubeRejected"},
    ]


def test_with_the_quota_spent_the_letter_stays_open_for_another_day(
    db, http_mock, monkeypatch, capsys
):
    db.conn.execute(
        "INSERT INTO youtube_quota_ledger (bst_date, units_budget, units_used) VALUES (%s, 5, 5)",
        (TODAY,),
    )
    channel_letter(db, CHANNEL, days_ago=1)

    outcome = replay(monkeypatch, capsys)

    assert outcome == (0, {"resolved": 0, "left_open": 1, "failed": 0})
    assert http_mock.calls.call_count == 0
    assert letters(db) == [("index_channel", 1, False)]


def test_since_replays_only_the_letters_that_failed_from_that_day_on(
    db, http_mock, monkeypatch, capsys
):
    newer = channel_id("b")
    add_channel(db, newer)
    YouTubeApi(http_mock).playlist(uploads(newer), ["video000002"])
    channel_letter(db, CHANNEL, days_ago=10)
    channel_letter(db, newer, days_ago=2)

    outcome = replay(monkeypatch, capsys, "--since", str(TODAY - timedelta(days=2)))

    assert outcome == (0, {"resolved": 1, "left_open": 0, "failed": 0})
    assert letters(db) == [("index_channel", 1, False), ("index_channel", 1, True)]


@pytest.mark.parametrize(
    "step",
    ["plan_run", "index_channels", "revalidate_videos", "match_incremental", "bump_and_warm"],
)
def test_each_step_of_the_daily_run_can_be_replayed(
    db, http_mock, valkey_db, monkeypatch, capsys, step
):
    db.seed_geo()
    db.insert_place(name_en="Nanna Biryani", name_norm="nanna biryani")
    add_unmatched_video(db)
    youtube = YouTubeApi(http_mock)
    youtube.playlist(uploads(CHANNEL), ["video000001"])
    warmed = http_mock.get(url__startswith="http://food-api.test").respond(200, json={})
    day = str(TODAY - timedelta(days=1))
    dead_letter(db, step, day, {"bst_date": day}, days_ago=1)

    outcome = replay(monkeypatch, capsys)

    assert outcome == (0, {"resolved": 1, "left_open": 0, "failed": 0})
    assert letters(db) == [(step, 1, True)]
    # What shows that the step ran, not only that its letter was closed.
    effect = {
        "plan_run": youtube.playlist_calls.called,
        "index_channels": youtube.playlist_calls.called,
        "revalidate_videos": db.conn.execute(
            "SELECT count(*) AS n FROM youtube_revalidate_runs WHERE status = 'succeeded'"
        ).fetchone()["n"]
        == 1,
        "match_incremental": db.conn.execute(
            "SELECT count(*) AS n FROM video_place_matches"
        ).fetchone()["n"]
        == 1,
        "bump_and_warm": warmed.called and valkey_db.get("food:epoch") == "1",
    }
    assert effect[step]


def test_without_the_replay_flag_the_command_indexes_every_active_channel(
    db, http_mock, monkeypatch, capsys
):
    YouTubeApi(http_mock).playlist(uploads(CHANNEL), ["video000001"])
    monkeypatch.setattr("sys.argv", ["food-youtube-index"])

    main()

    assert json.loads(capsys.readouterr().out) == {"channels": 1, "succeeded": 1, "failed": 0}
    videos = db.conn.execute("SELECT video_id FROM youtube_videos").fetchall()
    assert videos == [{"video_id": "video000001"}]


def backfill(monkeypatch, capsys, *args: str) -> tuple[int, str]:
    """The exit code and what the command printed on stdout."""
    monkeypatch.setattr("sys.argv", ["food-youtube-index", "--backfill-stats", *args])
    code = 0
    try:
        main()
    except SystemExit as stopped:
        code = int(stopped.code or 0)
    return code, capsys.readouterr().out


def test_backfill_stats_fills_the_missing_view_counts_and_prints_its_outcome(
    db, http_mock, monkeypatch, capsys
):
    add_unmatched_video(db)
    YouTubeApi(http_mock).video("video000009", views=42)

    code, out = backfill(monkeypatch, capsys)

    assert (code, json.loads(out)) == (0, {"videos_updated": 1, "places_changed": 0, "deferred": 0})
    assert db.conn.execute("SELECT view_count FROM youtube_videos").fetchone() == {"view_count": 42}


def test_backfill_stats_exits_with_1_when_the_quota_leaves_videos_without_a_count(
    db, http_mock, monkeypatch, capsys
):
    add_unmatched_video(db)
    db.conn.execute(
        "INSERT INTO youtube_quota_ledger (bst_date, units_budget, units_used) VALUES (%s, 5, 5)",
        (TODAY,),
    )

    code, out = backfill(monkeypatch, capsys)

    assert (code, json.loads(out)) == (1, {"videos_updated": 0, "places_changed": 0, "deferred": 1})
    assert http_mock.calls.call_count == 0


def test_backfill_stats_cannot_be_combined_with_another_mode(db, monkeypatch, capsys):
    both = ["--backfill-stats", "--replay-dead-letters"]
    monkeypatch.setattr("sys.argv", ["food-youtube-index", *both])

    with pytest.raises(SystemExit) as stopped:
        main()

    assert stopped.value.code == 2
    assert "not allowed with" in capsys.readouterr().err


def test_a_replayed_publish_shares_the_youtube_views_like_the_real_one(
    db, http_mock, valkey_db, monkeypatch, capsys
):
    db.seed_geo()
    place = db.insert_place()
    add_unmatched_video(db)
    db.conn.execute("UPDATE youtube_videos SET view_count = 600")
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES ('video000009', %s, 0.95, 'chapter', 'auto_approved')",
        (place,),
    )
    http_mock.get(url__startswith="http://food-api.test").respond(200, json={})
    day = str(TODAY - timedelta(days=1))
    dead_letter(db, "bump_and_warm", day, {"bst_date": day}, days_ago=1)

    outcome = replay(monkeypatch, capsys)

    assert outcome == (0, {"resolved": 1, "left_open": 0, "failed": 0})
    shares = db.conn.execute("SELECT youtube_view_count FROM ugc.place_stats").fetchall()
    assert shares == [{"youtube_view_count": 600}]
