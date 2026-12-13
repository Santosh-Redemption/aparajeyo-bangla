"""v0.6 A1-8: the review-queue executor merges what a human approved, and the one-off re-scoring
settles the pairs queued before v0.6."""

from __future__ import annotations

import psycopg
from importing import import_sources, osm_variant, overture_variant, places

from food_poi_import.review_queue import apply_review_queue, rescore_review_queue

METRE = 0.000009


def queue_a_pair(db, tmp_path, n: int = 301) -> None:
    """A cafe and a restaurant 10 m apart at similarity 0.58: queued for review."""
    osm = osm_variant(
        tmp_path,
        add=({"id": n, "lng": 90.35, "lat": 23.85, "amenity": "cafe", "name": "Nirala"},),
    )
    overture = overture_variant(
        tmp_path,
        add=({"id": f"ovt-{n}", "lng": 90.35, "lat": 23.85 + 10 * METRE, "name": "Nirala Bhoj"},),
    )
    import_sources(db, osm=osm, overture=overture)


def set_status(db, status: str) -> None:
    db.conn.execute("UPDATE conflation_review_queue SET status = %s", (status,))


def statuses(db) -> list[str]:
    return [r["status"] for r in db.conn.execute("SELECT status FROM conflation_review_queue")]


def apply(db) -> dict:
    with psycopg.connect(db.url) as conn:
        return apply_review_queue(conn, db.valkey)


def test_an_approved_pair_is_merged_marked_merged_and_the_epoch_rises(import_db, tmp_path):
    queue_a_pair(import_db, tmp_path)
    set_status(import_db, "approved")
    epoch = int(import_db.valkey.get("food:epoch") or 0)

    result = apply(import_db)

    rows = places(import_db)
    assert rows["ovt-301"]["merged_into"] == rows["node/301"]["id"]
    assert (statuses(import_db), result["merged"]) == (["merged"], 1)
    assert int(import_db.valkey.get("food:epoch")) == epoch + 1
    (logged,) = import_db.conn.execute(
        "SELECT m.actor FROM ugc.place_merges m JOIN places l ON l.id = m.loser_place_id"
        " WHERE l.source_id = 'ovt-301'"
    ).fetchall()
    assert logged["actor"] == "review_queue"


def test_a_pair_a_human_rejected_is_never_merged(import_db, tmp_path):
    queue_a_pair(import_db, tmp_path)
    set_status(import_db, "rejected")

    result = apply(import_db)

    assert places(import_db)["ovt-301"]["merged_into"] is None
    assert (statuses(import_db), result["merged"]) == (["rejected"], 0)


def old_pair(db, n: int, *, osm_name: str, ovt_name: str, metres: float, osm_category="restaurant"):
    """Two places and the pending queue row a pre-v0.6 import left for them, with stale scores."""
    lng, lat = 90.36, 23.80 + n * 0.001
    osm = db.insert_place(
        source_id=f"node/{n}",
        name_en=osm_name,
        name_norm=osm_name.lower(),
        category=osm_category,
        geom=f"SRID=4326;POINT({lng} {lat})",
    )
    ovt = db.insert_place(
        source="overture",
        source_id=f"ovt-{n}",
        name_en=ovt_name,
        name_norm=ovt_name.lower(),
        source_license="CDLA-Permissive-2.0",
        geom=f"SRID=4326;POINT({lng} {lat + metres * METRE})",
    )
    db.conn.execute(
        "INSERT INTO conflation_review_queue (primary_place_id, candidate_place_id, distance_m,"
        " name_similarity) VALUES (%s, %s, 1.00, 0.40)",
        (osm, ovt),
    )  # fmt: skip


def test_rescoring_merges_keeps_or_dismisses_each_pair_queued_before_v0_6(food_db, valkey_db):
    food_db.valkey = valkey_db
    food_db.migrate()
    food_db.seed_geo()
    old_pair(food_db, 1, osm_name="বনফুল", ovt_name="Bonoful", metres=20)  # now merges
    old_pair(food_db, 2, osm_name="Nirala", ovt_name="Nirala Bhoj", metres=10, osm_category="cafe")
    old_pair(food_db, 3, osm_name="Star Kabab", ovt_name="Lucky Tea", metres=45)  # unrelated

    with psycopg.connect(food_db.url) as conn:
        result = rescore_review_queue(conn, food_db.valkey)

    rows = food_db.conn.execute(
        "SELECT c.source_id, q.status, q.name_similarity, q.distance_m"
        " FROM conflation_review_queue q JOIN places c ON c.id = q.candidate_place_id"
        " ORDER BY c.source_id"
    ).fetchall()
    assert [(r["source_id"], r["status"]) for r in rows] == [
        ("ovt-1", "merged"),
        ("ovt-2", "pending"),
        ("ovt-3", "dismissed"),
    ]
    assert (float(rows[1]["name_similarity"]), round(float(rows[1]["distance_m"]))) == (0.58, 10)
    assert result == {"merged": 1, "pending": 1, "dismissed": 1}
