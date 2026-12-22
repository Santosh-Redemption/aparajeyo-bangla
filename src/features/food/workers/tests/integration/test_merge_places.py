"""v0.6 A1-7 (ADR-F05): merge_places moves a loser's reviews, views and media to its survivor in
the caller's transaction. Every test runs it as the least-privilege food_worker role."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest
from matching import CHANNEL, seed_video
from psycopg.rows import dict_row
from youtube_api import add_channel

from food_poi_import.merge import MergeRefused, merge_places


@pytest.fixture
def db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    return food_db


@pytest.fixture
def worker(db) -> Iterator[psycopg.Connection]:
    """A connection through a throwaway login that only holds food_worker's grants."""
    name = f"food_pytest_worker_{uuid.uuid4().hex[:12]}"
    password = uuid.uuid4().hex
    db.conn.execute(f"CREATE ROLE {name} LOGIN PASSWORD '{password}' IN ROLE food_worker")
    parts = urlsplit(db.url)
    host = parts.netloc.rsplit("@", 1)[-1]
    url = urlunsplit(parts._replace(netloc=f"{name}:{password}@{host}"))
    try:
        with psycopg.connect(url, row_factory=dict_row) as conn:
            yield conn
    finally:
        db.conn.execute(f"DROP OWNED BY {name}")
        db.conn.execute(f"DROP ROLE {name}")


def merge(worker: psycopg.Connection, loser: str, survivor: str) -> None:
    with worker.transaction(), worker.cursor() as cur:
        merge_places(cur, loser, survivor, "importer")


def osm_and_overture(db) -> tuple[str, str]:
    """An OSM survivor and an Overture loser."""
    survivor = db.insert_place()
    loser = db.insert_place(
        source="overture", source_id=f"ovt-{uuid.uuid4()}", source_license="CDLA-Permissive-2.0"
    )
    return loser, survivor


def add_review(db, place: str, guest: str, rating: int = 4, *, age: str = "0 days") -> str:
    (row,) = db.conn.execute(
        "INSERT INTO ugc.place_reviews (place_id, reviewer_hash, rating, created_at, updated_at)"
        " VALUES (%s, %s, %s, now() - %s::interval, now() - %s::interval) RETURNING id::text AS id",
        (place, guest, rating, age, age),
    ).fetchall()
    return row["id"]


def reviews(db) -> dict[str, tuple[str, str]]:
    """review id -> (place id, status)."""
    rows = db.conn.execute(
        "SELECT id::text AS id, place_id::text AS place, status FROM ugc.place_reviews"
    ).fetchall()
    return {r["id"]: (r["place"], r["status"]) for r in rows}


def test_the_losers_reviews_move_to_the_survivor(db, worker):
    loser, survivor = osm_and_overture(db)
    review = add_review(db, loser, "guest-a")

    merge(worker, loser, survivor)

    assert reviews(db) == {review: (survivor, "approved")}
    merged = db.conn.execute(
        "SELECT merged_into::text AS into, is_active FROM places WHERE id = %s", (loser,)
    ).fetchone()
    assert (merged["into"], merged["is_active"]) == (survivor, False)


def stats(db, place: str) -> dict:
    row = db.conn.execute(
        "SELECT review_count, rating, app_view_count, youtube_view_count"
        " FROM ugc.place_stats WHERE place_id = %s",
        (place,),
    ).fetchone()
    return row or {}


def test_a_guest_with_a_review_on_both_keeps_only_the_newer_one(db, worker):
    loser, survivor = osm_and_overture(db)
    # guest-a's newer review is on the loser, guest-b's on the survivor.
    a_new = add_review(db, loser, "guest-a", 2, age="1 day")
    a_old = add_review(db, survivor, "guest-a", 5, age="3 days")
    b_old = add_review(db, loser, "guest-b", 1, age="5 days")
    b_new = add_review(db, survivor, "guest-b", 4, age="1 day")

    merge(worker, loser, survivor)

    assert reviews(db) == {
        a_new: (survivor, "approved"),
        a_old: (loser, "superseded"),
        b_old: (loser, "superseded"),
        b_new: (survivor, "approved"),
    }
    assert (stats(db, survivor)["review_count"], float(stats(db, survivor)["rating"])) == (2, 3.0)
    moves = db.conn.execute(
        "SELECT review_id::text AS id, from_place_id::text AS f, to_place_id::text AS t,"
        " prior_status FROM ugc.place_review_moves"
    ).fetchall()
    assert {m["id"]: (m["f"], m["t"], m["prior_status"]) for m in moves} == {
        a_new: (loser, survivor, "approved"),
        a_old: (survivor, loser, "approved"),
        b_old: (loser, loser, "approved"),
    }


def add_app_views(db, place: str, views: int) -> None:
    db.conn.execute(
        "INSERT INTO ugc.place_stats (place_id, app_view_count) VALUES (%s, %s)", (place, views)
    )


def test_app_views_move_to_the_survivor_and_the_merge_records_them(db, worker):
    loser, survivor = osm_and_overture(db)
    add_app_views(db, loser, 7)
    add_app_views(db, survivor, 5)

    merge(worker, loser, survivor)

    assert (stats(db, survivor)["app_view_count"], stats(db, loser)["app_view_count"]) == (12, 0)
    (logged,) = db.conn.execute("SELECT app_views_moved FROM ugc.place_merges").fetchall()
    assert logged["app_views_moved"] == 7


def test_app_views_of_a_loser_move_to_a_survivor_without_stats(db, worker):
    loser, survivor = osm_and_overture(db)
    add_app_views(db, loser, 3)

    merge(worker, loser, survivor)

    assert stats(db, survivor)["app_view_count"] == 3


def match_video(db, video_id: str, views: int, *places: str) -> None:
    db.conn.execute(
        "UPDATE youtube_videos SET view_count = %s WHERE video_id = %s", (views, video_id)
    )
    for place in places:
        db.conn.execute(
            "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
            " VALUES (%s, %s, 0.95, 'title_fuzzy', 'auto_approved')",
            (video_id, place),
        )


def test_a_video_matched_to_both_places_counts_once_for_the_survivor(db, worker):
    loser, survivor = osm_and_overture(db)
    other = db.insert_place(geom="SRID=4326;POINT(90.41 23.81)")
    add_channel(db, CHANNEL)
    seed_video(db, "video000001")
    seed_video(db, "video000002")
    # 900 views shared by three places, then by the survivor and the other one.
    match_video(db, "video000001", 900, loser, survivor, other)
    match_video(db, "video000002", 300, loser)
    db.conn.execute("SELECT ugc.refresh_youtube_view_counts()")

    merge(worker, loser, survivor)

    assert [stats(db, p)["youtube_view_count"] for p in (survivor, loser, other)] == [750, 0, 450]


def test_a_photo_the_survivor_already_has_stays_on_the_loser(db, worker):
    loser, survivor = osm_and_overture(db)
    db.insert_photo(survivor, "CC BY-SA 4.0", "a" * 64)
    db.insert_photo(loser, "CC BY-SA 4.0", "a" * 64)
    db.insert_photo(loser, "CC BY-SA 4.0", "b" * 64)

    merge(worker, loser, survivor)

    rows = db.conn.execute(
        "SELECT place_id::text AS place, left(sha256, 1) AS sha FROM place_photos"
    ).fetchall()
    assert sorted((r["place"] == survivor, r["sha"]) for r in rows) == [
        (False, "a"),
        (True, "a"),
        (True, "b"),
    ]


def overture_place(db) -> str:
    return db.insert_place(
        source="overture", source_id=f"ovt-{uuid.uuid4()}", source_license="CDLA-Permissive-2.0"
    )


def merged_into(db) -> dict[str, str | None]:
    rows = db.conn.execute(
        "SELECT id::text AS id, merged_into::text AS into FROM places"
    ).fetchall()
    return {r["id"]: r["into"] for r in rows}


@pytest.mark.parametrize("merged", ["loser", "survivor"])
def test_a_merge_from_or_onto_a_merged_place_is_refused(db, worker, merged):
    survivor, loser = db.insert_place(), overture_place(db)
    # Callers pass the end of a chain: here one side has already merged into another place.
    merge(worker, loser if merged == "loser" else survivor, db.insert_place())
    before = merged_into(db)

    with pytest.raises(MergeRefused, match="already merged"):
        merge(worker, loser, survivor)

    assert merged_into(db) == before


def test_places_merged_into_the_loser_follow_it_to_the_survivor(db, worker):
    survivor = db.insert_place()
    loser, earlier = overture_place(db), overture_place(db)
    merge(worker, earlier, loser)

    merge(worker, loser, survivor)

    rows = merged_into(db)
    assert (rows[earlier], rows[loser], rows[survivor]) == (survivor, survivor, None)


def test_an_odbl_place_never_merges_into_a_place_under_another_license(db, worker):
    """ADR-F02's guard, on its own: the rank of the survivor would never choose this pair."""
    osm, overture = db.insert_place(), overture_place(db)
    add_review(db, osm, "guest-a")
    before = (merged_into(db), reviews(db))

    with pytest.raises(MergeRefused, match="ODbL"):
        merge(worker, osm, overture)

    assert (merged_into(db), reviews(db)) == before
    assert db.conn.execute("SELECT count(*) AS n FROM ugc.place_merges").fetchone()["n"] == 0


def test_a_superseded_survivor_review_keeps_its_guests_original_hash(db, worker):
    """The hash is set aside only while the guest's slot on the survivor is freed."""
    loser, survivor = osm_and_overture(db)
    add_review(db, loser, "guest-a", age="1 day")
    older = add_review(db, survivor, "guest-a", age="3 days")

    merge(worker, loser, survivor)

    rows = db.conn.execute(
        "SELECT id::text AS id, place_id::text AS place, reviewer_hash FROM ugc.place_reviews"
    ).fetchall()
    assert {r["id"]: (r["place"], r["reviewer_hash"]) for r in rows}[older] == (loser, "guest-a")
    assert sorted(r["reviewer_hash"] for r in rows) == ["guest-a", "guest-a"]


def place_row(db, place: str) -> dict:
    (row,) = db.conn.execute(
        "SELECT tags, name_bn, ST_AsText(geom) AS geom FROM places WHERE id = %s", (place,)
    ).fetchall()
    return row


def contributed(db, source_id: str) -> dict:
    (row,) = db.conn.execute(
        "SELECT contributed_fields FROM place_source_records WHERE source_id = %s", (source_id,)
    ).fetchall()
    return row["contributed_fields"]


SURVIVOR_TAGS = '{"phone": "+8801711111111", "website": "https://old.example/", "opening_hours": "Mo-Su 10:00-22:00"}'  # noqa: E501


def test_a_chains_phone_website_and_hours_win_over_the_survivors_own(db, worker):
    """ADR-F02: phone, opening_hours and website come from chain_scraper first. The survivor keeps
    its geometry and Bangla name, and a field the chain does not state."""
    survivor = db.insert_place(name_bn="কাচ্চি ভাই", tags=SURVIVOR_TAGS)
    overture = db.insert_place(
        source="overture", source_id="ovt-chain-wins", source_license="CDLA-Permissive-2.0",
        name_bn="ওভারচার", tags=SURVIVOR_TAGS,
    )  # fmt: skip
    branch = db.insert_place(
        source="chain_scraper", source_id="kacchi_bhai:a1", source_license="first-party-facts",
        name_bn="কাচ্চি ভাই গুলশান", geom="SRID=4326;POINT(90.41 23.81)",
        tags='{"phone": "+8801713698940", "website": "https://www.kacchibhai.com/",'
             ' "opening_hours": "Mo-Su 11:30-23:30"}',
    )  # fmt: skip
    # A branch that states no opening hours.
    no_hours = db.insert_place(
        source="chain_scraper", source_id="kacchi_bhai:b2", source_license="first-party-facts",
        tags='{"phone": "+8801713698941", "website": "https://www.kacchibhai.com/"}',
    )  # fmt: skip
    for source_id, place in (("kacchi_bhai:a1", branch), ("kacchi_bhai:b2", no_hours)):
        db.conn.execute(
            "INSERT INTO place_source_records (place_id, source, source_id, license, last_seen_at)"
            " VALUES (%s, 'chain_scraper', %s, 'first-party-facts', now())",
            (place, source_id),
        )

    merge(worker, branch, survivor)
    merge(worker, no_hours, overture)

    row = place_row(db, survivor)
    assert {k: row["tags"][k] for k in ("phone", "website", "opening_hours")} == {
        "phone": "+8801713698940",
        "website": "https://www.kacchibhai.com/",
        "opening_hours": "Mo-Su 11:30-23:30",
    }
    assert (row["name_bn"], row["geom"]) == ("কাচ্চি ভাই", "POINT(90.4 23.8)")
    assert contributed(db, "kacchi_bhai:a1") == {
        "phone": "+8801713698940",
        "website": "https://www.kacchibhai.com/",
        "opening_hours": "Mo-Su 11:30-23:30",
    }
    other = place_row(db, overture)["tags"]
    assert (other["phone"], other["opening_hours"]) == ("+8801713698941", "Mo-Su 10:00-22:00")
    assert contributed(db, "kacchi_bhai:b2") == {
        "phone": "+8801713698941",
        "website": "https://www.kacchibhai.com/",
    }


def add_post(db, place: str, **overrides) -> str:
    row = {
        "client_id": str(uuid.uuid4()),
        "district_id": "BD3026",
        "type": "question",
        "title": "Is it open late?",
        "author_token_hash": "guest-a",
        "moderation_status": "approved",
        "place_id": place,
    } | overrides
    return db._insert("ugc.community_posts", row, returning="id::text")["id"]


def add_reply(db, post: str, place: str, **overrides) -> str:
    row = {
        "client_id": str(uuid.uuid4()),
        "post_id": post,
        "body": "Go early.",
        "author_token_hash": "guest-b",
        "moderation_status": "approved",
        "place_id": place,
    } | overrides
    return db._insert("ugc.community_replies", row, returning="id::text")["id"]


def tags(db) -> dict[str, str]:
    """post or reply id -> the place it tags."""
    rows = db.conn.execute(
        "SELECT id::text AS id, place_id::text AS place FROM ugc.community_posts"
        " UNION ALL SELECT id::text, place_id::text FROM ugc.community_replies"
    ).fetchall()
    return {r["id"]: r["place"] for r in rows}


def test_the_community_tags_of_a_loser_move_to_the_survivor_and_each_move_is_recorded(db, worker):
    loser, survivor = osm_and_overture(db)
    other = db.insert_place(geom="SRID=4326;POINT(90.41 23.81)")
    # Whatever a moderator decides later, a pending post keeps its tag too.
    moved_post = add_post(db, loser, moderation_status="pending")
    moved_reply = add_reply(db, moved_post, loser)
    others = {add_post(db, survivor): survivor, add_post(db, other): other}

    merge(worker, loser, survivor)

    assert tags(db) == {moved_post: survivor, moved_reply: survivor, **others}
    moves = db.conn.execute(
        "SELECT c.post_id::text AS post, c.reply_id::text AS reply, c.from_place_id::text AS f,"
        " c.to_place_id::text AS t, m.loser_place_id::text AS loser"
        " FROM ugc.community_place_moves c JOIN ugc.place_merges m ON m.id = c.merge_id"
    ).fetchall()
    assert {(m["post"], m["reply"], m["f"], m["t"], m["loser"]) for m in moves} == {
        (moved_post, None, loser, survivor, loser),
        (None, moved_reply, loser, survivor, loser),
    }
    assert len(moves) == 2


def test_a_merge_across_a_district_border_keeps_the_post_in_its_district(db, worker):
    loser, _ = osm_and_overture(db)
    survivor = db.insert_place(district_id="BD5010", geom="SRID=4326;POINT(89.4 24.9)")
    post = add_post(db, loser)

    merge(worker, loser, survivor)

    row = db.conn.execute(
        "SELECT district_id, place_id::text AS place, edited_at FROM ugc.community_posts"
        " WHERE id = %s",
        (post,),
    ).fetchone()
    assert row == {"district_id": "BD3026", "place": survivor, "edited_at": None}


def add_menu_link(db, place: str, menu: str = "herfy") -> None:
    if not db.conn.execute("SELECT 1 FROM menu_sources WHERE id = %s", (menu,)).fetchone():
        db._insert(
            "menu_sources",
            {
                "id": menu,
                "feed": menu,
                "brand": menu.title(),
                "scope": "brand",
                "host": "herfybd.com",
                "menu_url": "https://herfybd.com/menu.ashx",
                "prices_may_vary": False,
                "status": "ok",
            },
        )
    db._insert(
        "place_menu_links",
        {"place_id": place, "menu_source_id": menu, "linked_by": "website_hosts"},
    )


def menu_links(db) -> set[tuple[str, str]]:
    rows = db.conn.execute(
        "SELECT place_id::text AS place, menu_source_id FROM place_menu_links"
    ).fetchall()
    return {(r["place"], r["menu_source_id"]) for r in rows}


def test_a_merge_moves_menu_links_to_the_survivor(db, worker):
    loser, survivor = osm_and_overture(db)
    add_menu_link(db, loser)

    merge(worker, loser, survivor)

    assert menu_links(db) == {(survivor, "herfy")}


def test_a_merge_with_the_same_link_on_both_keeps_one(db, worker):
    loser, survivor = osm_and_overture(db)
    add_menu_link(db, loser)
    add_menu_link(db, survivor)
    add_menu_link(db, loser, "kiva_han")

    merge(worker, loser, survivor)

    assert menu_links(db) == {(survivor, "herfy"), (survivor, "kiva_han")}


def add_dish_price(
    db,
    place: str,
    author: str,
    dish_key: str = "kacchi|full",
    *,
    price: int = 300,
    age: str = "0 days",
    **columns,
) -> str:
    """A published community dish price (v0.9, ADR-F16), created `age` ago."""
    name = dish_key.split("|")[0]
    (row,) = db.conn.execute(
        "INSERT INTO ugc.community_dish_prices (client_id, place_id, category, dish_name_en,"
        " dish_key, dish_name_norm, option, price_bdt, observed_on, author_token_hash,"
        " moderation_status, created_at)"
        " VALUES (gen_random_uuid(), %s, 'biryani_polao', %s, %s, %s, 'Full', %s,"
        " (now() - %s::interval)::date, %s, 'approved', now() - %s::interval)"
        " RETURNING id::text AS id",
        (place, name.title(), dish_key, name, price, age, author, age),
    ).fetchall()
    return row["id"]


def dish_prices(db) -> dict[str, tuple[str, str | None]]:
    """price id -> (place id, id of the price that superseded it, or None)."""
    rows = db.conn.execute(
        "SELECT id::text AS id, place_id::text AS place, superseded_by::text AS by"
        " FROM ugc.community_dish_prices"
    ).fetchall()
    return {r["id"]: (r["place"], r["by"]) for r in rows}


def dish_price_moves(db) -> dict[str, tuple[str, str, bool]]:
    """price id -> (from place, to place, superseded)."""
    rows = db.conn.execute(
        "SELECT dish_price_id::text AS id, from_place_id::text AS f, to_place_id::text AS t,"
        " superseded FROM ugc.community_dish_price_moves"
    ).fetchall()
    return {r["id"]: (r["f"], r["t"], r["superseded"]) for r in rows}


def test_merge_moves_community_dish_prices(db, worker):
    loser, survivor = osm_and_overture(db)
    other = db.insert_place(geom="SRID=4326;POINT(90.41 23.81)")
    first = add_dish_price(db, loser, "guest-a", "kacchi|full")
    second = add_dish_price(db, loser, "guest-b", "tehari|half")
    stays = add_dish_price(db, other, "guest-a", "kacchi|full")

    merge(worker, loser, survivor)

    assert dish_prices(db) == {
        first: (survivor, None),
        second: (survivor, None),
        stays: (other, None),
    }
    assert dish_price_moves(db) == {
        first: (loser, survivor, False),
        second: (loser, survivor, False),
    }
    (merge_row,) = db.conn.execute(
        "SELECT id FROM ugc.place_merges WHERE loser_place_id = %s", (loser,)
    ).fetchall()
    assert {
        m["merge_id"]
        for m in db.conn.execute("SELECT merge_id FROM ugc.community_dish_price_moves").fetchall()
    } == {merge_row["id"]}


def test_merge_supersedes_one_authors_duplicate_dish(db, worker):
    loser, survivor = osm_and_overture(db)
    # guest-a reported the same dish on both places: the loser's report is the older one.
    older = add_dish_price(db, loser, "guest-a", "kacchi|full", price=280, age="9 days")
    newer = add_dish_price(db, survivor, "guest-a", "kacchi|full", price=300, age="2 days")
    # guest-b's report of that dish, and guest-a's report of another dish, collide with nothing.
    other_author = add_dish_price(db, loser, "guest-b", "kacchi|full")
    other_dish = add_dish_price(db, loser, "guest-a", "tehari|half")

    merge(worker, loser, survivor)

    assert dish_prices(db) == {
        older: (survivor, newer),
        newer: (survivor, None),
        other_author: (survivor, None),
        other_dish: (survivor, None),
    }
    assert dish_price_moves(db) == {
        older: (loser, survivor, True),
        other_author: (loser, survivor, False),
        other_dish: (loser, survivor, False),
    }
    (stamped,) = db.conn.execute(
        "SELECT superseded_at IS NOT NULL AS stamped FROM ugc.community_dish_prices WHERE id = %s",
        (older,),
    ).fetchall()
    assert stamped["stamped"]


def test_merge_supersedes_the_survivors_report_when_the_loser_has_the_newer_one(db, worker):
    loser, survivor = osm_and_overture(db)
    newer = add_dish_price(db, loser, "guest-a", "kacchi|full", age="1 day")
    older = add_dish_price(db, survivor, "guest-a", "kacchi|full", age="6 days")

    merge(worker, loser, survivor)

    assert dish_prices(db) == {newer: (survivor, None), older: (survivor, newer)}
    assert dish_price_moves(db) == {newer: (loser, survivor, False)}


def test_merge_into_place_with_official_menu(db, worker):
    loser, survivor = osm_and_overture(db)
    add_menu_link(db, survivor)
    (source,) = db.conn.execute("SELECT id FROM menu_sources").fetchall()
    db.conn.execute("UPDATE menu_sources SET last_ok_at = now() WHERE id = %s", (source["id"],))
    db._insert(
        "menu_items",
        {
            "menu_source_id": source["id"],
            "item_key": "a" * 40,
            "dish_name_en": "Burger",
            "dish_name_norm": "burger",
            "price_bdt": 250,
            "position": 0,
            "source_url": "https://herfybd.com/menu.ashx",
            "first_seen_at": "2026-12-01T00:00:00Z",
            "observed_at": "2026-12-01T00:00:00Z",
        },
    )
    price = add_dish_price(db, loser, "guest-a")

    merge(worker, loser, survivor)

    # Rule P1 (spec §9.1): the prices moved and are stored; the official menu closes them.
    assert dish_prices(db) == {price: (survivor, None)}
    visible = db.conn.execute(
        """
        SELECT d.id::text AS id FROM ugc.community_dish_prices d
        WHERE d.place_id = %s AND d.moderation_status = 'approved' AND d.deleted_at IS NULL
          AND d.purged_at IS NULL AND d.superseded_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM place_menu_links l
            JOIN menu_sources s ON s.id = l.menu_source_id
              AND s.last_ok_at >= now() - interval '60 days' AND s.status <> 'retired'
            JOIN menu_items i ON i.menu_source_id = s.id AND i.is_active
            WHERE l.place_id = d.place_id)
        """,
        (survivor,),
    ).fetchall()
    assert visible == []
