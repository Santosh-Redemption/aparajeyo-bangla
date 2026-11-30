"""food_video_match against the migrated schema."""

from matching import matches, run, seed_channel, seed_place, seed_video


def test_auto_approved_match_is_stored_unreviewed_and_shown_on_the_place(food_db, valkey_db):
    db = seed_channel(food_db)
    seed_place(db, "sultans dine")
    seed_video(db, "vid1", title="Sultans Dine Dhanmondi")

    run(db, valkey_db)

    assert matches(db, "status, reviewed_at, reviewed_by") == [
        {"status": "auto_approved", "reviewed_at": None, "reviewed_by": None}
    ]
    place = db.conn.execute("SELECT youtube_video_ids AS ids FROM places").fetchone()
    assert place == {"ids": ["vid1"]}
