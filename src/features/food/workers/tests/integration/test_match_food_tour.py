"""Slice 3.13: a food tour puts one video on several places, each at its own offset."""

from matching import matches, run, seed_channel, seed_place, seed_video

TOUR = """আজকের ট্যুর
02:15 Kacchi Bhai
12:34 Nanna Biryani
1:05:09 Haji Biryani
"""


def test_each_chapter_gives_its_place_the_offset_into_the_video(food_db, valkey_db):
    db = seed_channel(food_db)
    kacchi, nanna, haji = (
        seed_place(db, key) for key in ("kacchi bhai", "nanna biryani", "haji biryani")
    )
    seed_video(db, "tour", title="Old Dhaka Food Tour", description=TOUR)

    run(db, valkey_db)

    rows = matches(db, "video_id, place_id::text AS place_id, start_seconds, method, status")
    assert [r for r in rows if r["status"] == "auto_approved"] == [
        {
            "video_id": "tour",
            "place_id": place_id,
            "start_seconds": offset,
            "method": "chapter",
            "status": "auto_approved",
        }
        for place_id, offset in ((kacchi, 135), (nanna, 754), (haji, 3909))
    ]
    assert len(rows) == 3
