"""Slice 3.14: editor decisions stand; the matcher's own rows follow the newest score."""

import pytest
from matching import matches, run, seed_channel, seed_place, seed_video

STATE = "place_id::text AS place_id, status, confidence::float AS confidence, reviewed_at"


@pytest.fixture
def db(food_db):
    seed_channel(food_db)
    seed_video(food_db, "vid1", title="Lunch in Old Dhaka", description="Nanna Biryani")
    return food_db


def seed_row(db, place_id: str, status: str) -> None:
    reviewed = status in ("approved", "rejected")
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status,"
        " reviewed_at) VALUES ('vid1', %s, 0.95, 'chapter', %s, CASE WHEN %s THEN now() END)",
        (place_id, status, reviewed),
    )


def test_c1_an_auto_row_whose_score_falls_becomes_pending(db, valkey_db):
    # A name of five letters: 0.75 in a detected district.
    place_id = seed_place(db, "nanna")
    seed_row(db, place_id, "auto_approved")

    run(db, valkey_db)

    assert matches(db, STATE) == [
        {"place_id": place_id, "status": "pending", "confidence": 0.75, "reviewed_at": None}
    ]


@pytest.mark.parametrize(
    ("decision", "key"),
    [
        ("approved", "nanna miazi"),  # c2: the new score is below the threshold
        ("rejected", "nanna biryani"),  # c3: the new score would auto-approve
        ("approved", "unrelated name"),  # the place is no longer found at all
    ],
    ids=["c2-approved-weak", "c3-rejected-strong", "approved-unmatched"],
)
def test_an_editor_decision_is_never_changed(db, valkey_db, decision, key):
    place_id = seed_place(db, key)
    seed_row(db, place_id, decision)
    before = matches(db, "*")

    run(db, valkey_db)

    assert matches(db, "*") == before


def test_c4_an_auto_row_for_a_place_no_longer_matched_is_deleted(db, valkey_db):
    gone = seed_place(db, "unrelated name")
    seed_row(db, gone, "auto_approved")
    found = seed_place(db, "nanna biryani")

    run(db, valkey_db)

    assert [row["place_id"] for row in matches(db)] == [found]


def test_c5_no_auto_row_is_marked_reviewed(db, valkey_db):
    seed_place(db, "nanna biryani")
    seed_place(db, "nanna")

    run(db, valkey_db)

    assert sorted(r["status"] for r in matches(db)) == ["auto_approved", "pending"]
    reviewed = db.conn.execute(
        "SELECT count(*) AS n FROM video_place_matches WHERE reviewed_at IS NOT NULL"
    ).fetchone()
    assert reviewed == {"n": 0}


def test_a_result_below_the_threshold_is_logged_and_not_stored(db, valkey_db):
    place_id = seed_place(db, "nanna miazi")

    run(db, valkey_db)

    assert matches(db) == []
    logged = db.conn.execute(
        "SELECT video_id, place_id::text AS place_id, method, reason,"
        " confidence < 0.50 AS weak FROM video_match_log"
    ).fetchall()
    assert logged == [
        {
            "video_id": "vid1",
            "place_id": place_id,
            "method": "title_fuzzy",
            "reason": "below_threshold:similarity",
            "weak": True,
        }
    ]
