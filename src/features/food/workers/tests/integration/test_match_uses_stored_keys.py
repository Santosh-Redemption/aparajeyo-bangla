"""Slice 3.12: the matcher reads the keys stored at import. It never recomputes them."""

from matching import matches, run, seed_channel, seed_place, seed_video


def test_the_stored_key_decides_the_match_whatever_the_display_name_says(food_db, valkey_db):
    db = seed_channel(food_db)
    place_id = seed_place(db, "zzz", name_en="Kacchi Bhai Restaurant", name_roman="kacchi bhai")
    seed_video(db, "vid1", title="Kacchi Bhai in Old Dhaka")

    run(db, valkey_db)

    assert matches(db) == [{"video_id": "vid1", "place_id": place_id, "status": "auto_approved"}]

    db.conn.execute("UPDATE places SET name_roman = 'zzz zzz'")
    run(db, valkey_db, full=True)

    assert matches(db) == []
