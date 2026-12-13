"""v0.6 B-2 (ADR-F06): the video matcher considers quarantined places, so that a video can confirm
one; their videos still count for nobody until they are published."""

from matching import matches, run, seed_channel, seed_place, seed_video


def test_a_quarantined_place_is_matched(food_db, valkey_db):
    seed_channel(food_db)
    seed_video(food_db, "vid1", title="Lunch with Nanna in Old Dhaka", description="Nanna Biryani")
    held = seed_place(food_db, "nanna", publish_state="quarantined")

    run(food_db, valkey_db)

    assert [m["place_id"] for m in matches(food_db)] == [held]


def test_a_quarantined_candidate_never_lowers_a_published_places_share(food_db, valkey_db):
    seed_channel(food_db)
    seed_video(food_db, "vid2")
    food_db.conn.execute("UPDATE youtube_videos SET view_count = 900 WHERE video_id = 'vid2'")
    shown = seed_place(food_db, "shown")
    held = seed_place(food_db, "held", publish_state="quarantined")
    for place in (shown, held):
        food_db.conn.execute(
            "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
            " VALUES ('vid2', %s, 0.95, 'chapter', 'auto_approved')",
            (place,),
        )

    food_db.conn.execute("SELECT ugc.refresh_youtube_view_counts()")

    shares = food_db.conn.execute(
        "SELECT place_id::text AS place, youtube_view_count FROM ugc.place_stats"
    ).fetchall()
    assert {r["place"]: r["youtube_view_count"] for r in shares} == {shown: 900}
