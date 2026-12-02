"""Step F3 findings: what the matcher no longer approves from live videos (R4 and the generics)."""

import pytest
from matching import matches, run, seed_channel, seed_place, seed_video


@pytest.fixture
def db(food_db):
    seed_channel(food_db)
    return food_db


def statuses(db) -> dict[str, str]:
    return {row["video_id"]: row["status"] for row in matches(db)}


def test_a_travel_vlog_from_abroad_matches_no_place(db, valkey_db):
    seed_place(db, "heaven restaurant")
    seed_place(db, "shahjahan palace")
    seed_video(
        db,
        "video000001",
        title="Exploring Famous Places & Foods of Delhi | Delhi Vlog",
        description="2:32 Shahjahan Palace\n3:52 Heaven Restaurant, Old Dhaka",
    )

    run(db, valkey_db)

    assert matches(db) == []


def test_a_chapter_hit_in_a_video_without_a_district_is_left_pending(db, valkey_db):
    seed_place(db, "nanna biryani")
    seed_video(db, "video000001", title="A food vlog", description="0:10 Nanna Biryani")

    run(db, valkey_db)

    assert statuses(db) == {"video000001": "pending"}


def test_a_generic_dish_name_is_never_matched(db, valkey_db):
    seed_place(db, "biryani")
    seed_place(db, "heaven")
    seed_video(
        db,
        "video000001",
        title="Best Biryani in Old Dhaka",
        description="0:10 Heaven\n1:00 Biryani time",
    )

    run(db, valkey_db)

    assert matches(db) == []


def test_a_district_only_in_the_description_leaves_the_match_pending(db, valkey_db):
    seed_place(db, "nanna biryani")
    seed_video(db, "video000001", title="Nanna Biryani review", description="Shot in Old Dhaka")

    run(db, valkey_db)

    assert statuses(db) == {"video000001": "pending"}


def test_a_long_name_in_a_title_that_names_the_district_is_approved(db, valkey_db):
    seed_place(db, "nanna biryani")
    seed_video(db, "video000001", title="Nanna Biryani, Old Dhaka")

    run(db, valkey_db)

    assert statuses(db) == {"video000001": "auto_approved"}
