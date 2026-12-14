"""v0.6 A1-6 (ADR-F02, ADR-F04): conflation compares its own match keys, across sources and
districts, and never rewrites the search keys."""

import psycopg
from importing import import_sources, osm_variant, overture_variant, places
from psycopg.rows import dict_row

from food_poi_import.conflate import NEARBY_PAIRS, PHONE_ONLY_M, build_match_keys

# About 1 m in degrees of latitude.
METRE = 0.000009

# name_norm and name_roman of every fixture place, recorded before the v0.6 rewrite. Search
# (contract v0.5) ranks on them.
SEARCH_KEYS = {
    "node/1": ("স্টার কাবাব", "star kabab"),
    "node/2": ("tong cha ghor", "tong cha ghor"),
    "node/3": ("আলাউদ্দিন সুইটমিট", "alauddin suitmit"),
    "node/4": ("burger point", "burger point"),
    "node/6": ("akboria bakery", "akboria bakery"),
    "way/101": ("akboria", "akboria hotel"),
    "way/102": ("dhanmondi food court", "dhanmondi food court"),
    "ovt-akboria": ("akboria", "akboria hotel"),
    "ovt-coffee": ("north end", "north end coffee"),
    "ovt-doi": ("bogura doi ghor", "bogura doi ghor"),
    "ovt-kacchi": ("kacchi bhai", "kacchi bhai"),
    "ovt-pizza": ("pizza roma", "pizza roma"),
    "ovt-star": ("star kabab", "star kabab"),
    # Stored since v0.6 B-2, quarantined (confidence 0.40).
    "ovt-lowconf": ("maybe diner", "maybe diner"),
}


def test_the_search_keys_of_every_place_are_unchanged(import_db):
    import_sources(import_db)

    rows = places(import_db)
    assert {sid: (r["name_norm"], r["name_roman"]) for sid, r in rows.items()} == SEARCH_KEYS


def record_holders(db, place_id: str) -> list[str]:
    """The source IDs whose place_source_records belong to the place (ADR-F03)."""
    rows = db.conn.execute(
        "SELECT source_id FROM place_source_records WHERE place_id = %s ORDER BY source_id",
        (place_id,),
    ).fetchall()
    return [r["source_id"] for r in rows]


def merged_into(db, source_id: str) -> str | None:
    return places(db)[source_id]["merged_into"]


def test_a_bangla_osm_name_merges_with_its_english_overture_spelling(import_db, tmp_path):
    """The romanised key adds the inherent vowel: বনফুল is "bonoful", not "bnful"."""
    osm = osm_variant(tmp_path, add=({"id": 201, "lng": 90.43, "lat": 23.77, "name": "বনফুল"},))
    overture = overture_variant(
        tmp_path,
        add=({"id": "ovt-bonoful", "lng": 90.43, "lat": 23.77 + 20 * METRE, "name": "Bonoful"},),
    )

    import_sources(import_db, osm=osm, overture=overture)

    assert merged_into(import_db, "ovt-bonoful") == places(import_db)["node/201"]["id"]


def test_a_pair_that_straddles_a_district_border_merges(import_db, tmp_path):
    """Dhaka ends at latitude 23.90 in the boundary fixture; Gazipur starts there."""
    osm = osm_variant(
        tmp_path, add=({"id": 202, "lng": 90.45, "lat": 23.8999, "name": "Nirob Grill"},)
    )
    overture = overture_variant(
        tmp_path,
        add=(
            {"id": "ovt-nirob", "lng": 90.45, "lat": 23.8999 + 30 * METRE, "name": "Nirob Grill"},
        ),
    )

    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    assert (rows["node/202"]["district_id"], rows["ovt-nirob"]["district_id"]) == (
        "BD3026",
        "BD3033",
    )
    assert rows["ovt-nirob"]["merged_into"] == rows["node/202"]["id"]


def queued(db) -> set[tuple[str, str]]:
    """The queued pairs, as (primary, candidate) source IDs."""
    rows = db.conn.execute(
        "SELECT p.source_id AS primary_id, c.source_id AS candidate_id"
        " FROM conflation_review_queue q"
        " JOIN places p ON p.id = q.primary_place_id JOIN places c ON c.id = q.candidate_place_id"
        " WHERE q.status = 'pending'"
    ).fetchall()
    return {(r["primary_id"], r["candidate_id"]) for r in rows}


def test_a_cafe_and_a_restaurant_merge_only_when_the_names_agree_or_the_phone_does(
    import_db, tmp_path
):
    # (OSM cafe name, Overture restaurant name, phone): similarity 0.58, 0.67, and 0.58 with
    # one phone.
    pairs = {
        203: ("Nirala", "Nirala Bhoj", None),
        204: ("Kasturi", "Kasturi Tea", None),
        205: ("Panshi", "Panshi Bhoj", "+8801711000205"),
    }
    osm = osm_variant(
        tmp_path,
        add=tuple(
            {"id": n, "lng": 90.44, "lat": 23.75 + (n - 200) * 0.001, "amenity": "cafe",
             "name": cafe, "tags": {"phone": "01711-000205"} if phone else {}}
            for n, (cafe, _, phone) in pairs.items()
        ),
    )  # fmt: skip
    overture = overture_variant(
        tmp_path,
        add=tuple(
            {"id": f"ovt-{n}", "lng": 90.44, "lat": 23.75 + (n - 200) * 0.001 + 10 * METRE,
             "name": restaurant, **({"phone": phone} if phone else {})}
            for n, (_, restaurant, phone) in pairs.items()
        ),
    )  # fmt: skip

    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    merged = {n for n in pairs if rows[f"ovt-{n}"]["merged_into"] == rows[f"node/{n}"]["id"]}
    assert (merged, queued(import_db)) == ({204, 205}, {("node/203", "ovt-203")})


def test_branches_that_share_a_hotline_or_a_short_code_do_not_merge_on_phone(import_db, tmp_path):
    # Similarity 0.43, 10 m apart: only a unique phone would merge them, so each is queued.
    pairs = {206: ("09610-001234", "+8809610001234"), 207: ("16247", "16247")}
    osm = osm_variant(
        tmp_path,
        add=tuple(
            {"id": n, "lng": 90.46, "lat": 23.75 + (n - 200) * 0.001, "name": "Mezban",
             "tags": {"phone": osm_phone}}
            for n, (osm_phone, _) in pairs.items()
        ),
    )  # fmt: skip
    overture = overture_variant(
        tmp_path,
        add=tuple(
            {"id": f"ovt-{n}", "lng": 90.46, "lat": 23.75 + (n - 200) * 0.001 + 10 * METRE,
             "name": "Mezbani Bhoj", "phone": ovt_phone}
            for n, (_, ovt_phone) in pairs.items()
        ),
    )  # fmt: skip

    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    assert [rows[f"ovt-{n}"]["merged_into"] for n in pairs] == [None, None]
    assert queued(import_db) == {(f"node/{n}", f"ovt-{n}") for n in pairs}


def test_overture_duplicates_merge_but_osm_duplicates_are_only_queued(import_db, tmp_path):
    osm = osm_variant(
        tmp_path,
        add=(
            {"id": 208, "lng": 90.47, "lat": 23.75, "name": "Haji Biriyani"},
            {"id": 209, "lng": 90.47, "lat": 23.75 + 10 * METRE, "name": "Haji Biriyani"},
        ),
    )
    overture = overture_variant(
        tmp_path,
        add=(
            {"id": "ovt-dup-a", "lng": 90.48, "lat": 23.75, "name": "Fakruddin Biriyani"},
            {
                "id": "ovt-dup-b",
                "lng": 90.48,
                "lat": 23.75 + 10 * METRE,
                "name": "Fakruddin Biriyani",
            },
        ),
    )

    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    a, b = rows["ovt-dup-a"], rows["ovt-dup-b"]
    # The earlier row survives; both were first seen in this run, so the lower id decides.
    survivor, loser = sorted((a, b), key=lambda r: r["id"])
    assert (loser["merged_into"], survivor["merged_into"]) == (survivor["id"], None)
    assert (rows["node/208"]["merged_into"], rows["node/209"]["merged_into"]) == (None, None)
    assert {frozenset(pair) for pair in queued(import_db) if "node/208" in pair} == {
        frozenset(("node/208", "node/209"))
    }


def test_a_chain_of_matches_leaves_one_survivor_and_every_merge_one_step_deep(import_db, tmp_path):
    """A↔B and B↔C match 40 m apart; A and C are 80 m apart and match no other way."""
    osm = osm_variant(
        tmp_path, add=({"id": 210, "lng": 90.49, "lat": 23.75, "name": "Shahi Kabab"},)
    )
    overture = overture_variant(
        tmp_path,
        add=tuple(
            {"id": f"ovt-chain-{n}", "lng": 90.49, "lat": 23.75 + n * 40 * METRE,
             "name": "Shahi Kabab"}
            for n in (1, 2)
        ),
    )  # fmt: skip

    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    survivor = rows["node/210"]
    assert (survivor["merged_into"], survivor["is_active"]) == (None, True)
    assert [rows[f"ovt-chain-{n}"]["merged_into"] for n in (1, 2)] == [survivor["id"]] * 2


def nirala_pair(tmp_path, *, phone: bool) -> tuple:
    """A cafe and a restaurant 10 m apart at similarity 0.58: queued, or merged with one phone."""
    osm = osm_variant(
        tmp_path,
        add=({"id": 211, "lng": 90.44, "lat": 23.85, "amenity": "cafe", "name": "Nirala",
              "tags": {"phone": "01711-000211"} if phone else {}},),
    )  # fmt: skip
    overture = overture_variant(
        tmp_path,
        add=({"id": "ovt-211", "lng": 90.44, "lat": 23.85 + 10 * METRE, "name": "Nirala Bhoj",
              **({"phone": "+8801711000211"} if phone else {})},),
    )  # fmt: skip
    return osm, overture


def set_queue_status(db, status: str) -> None:
    db.conn.execute(
        "UPDATE conflation_review_queue q SET status = %s FROM places c"
        " WHERE c.id = q.candidate_place_id AND c.source_id = 'ovt-211'",
        (status,),
    )


def test_a_pair_a_human_rejected_is_never_merged_or_queued_again(import_db, tmp_path):
    osm, overture = nirala_pair(tmp_path, phone=False)
    import_sources(import_db, osm=osm, overture=overture)
    set_queue_status(import_db, "rejected")

    osm, overture = nirala_pair(tmp_path, phone=True)
    result = import_sources(import_db, osm=osm, overture=overture)

    assert merged_into(import_db, "ovt-211") is None
    assert result["conflation"] == {"auto_merged": 0, "review_queued": 0}


def queue_row(db) -> dict:
    (row,) = db.conn.execute(
        "SELECT q.status, q.name_similarity FROM conflation_review_queue q"
        " JOIN places c ON c.id = q.candidate_place_id WHERE c.source_id = 'ovt-211'"
    ).fetchall()
    return row


def test_a_dismissed_pair_that_reaches_the_review_threshold_is_pending_again(import_db, tmp_path):
    osm, overture = nirala_pair(tmp_path, phone=False)
    import_sources(import_db, osm=osm, overture=overture)
    import_db.conn.execute("UPDATE conflation_review_queue SET name_similarity = 0.10")
    set_queue_status(import_db, "dismissed")

    import_sources(import_db, osm=osm, overture=overture)

    row = queue_row(import_db)
    assert (row["status"], float(row["name_similarity"])) == ("pending", 0.58)


def test_a_pending_pair_is_never_overwritten(import_db, tmp_path):
    osm, overture = nirala_pair(tmp_path, phone=False)
    import_sources(import_db, osm=osm, overture=overture)
    import_db.conn.execute("UPDATE conflation_review_queue SET name_similarity = 0.10")

    import_sources(import_db, osm=osm, overture=overture)

    row = queue_row(import_db)
    assert (row["status"], float(row["name_similarity"])) == ("pending", 0.10)


def test_a_survivor_takes_what_it_lacks_from_its_loser_and_keeps_it_on_reimport(
    import_db, tmp_path
):
    """Guards the field fill across the switch to merge_places."""
    osm = osm_variant(tmp_path, add=({"id": 212, "lng": 90.42, "lat": 23.86, "name": "Bonolota"},))
    overture = overture_variant(
        tmp_path,
        add=({"id": "ovt-212", "lng": 90.42, "lat": 23.86 + 5 * METRE, "name": "Bonolota",
              "phone": "+8801711000212"},),
    )  # fmt: skip
    import_sources(import_db, osm=osm, overture=overture)
    first = places(import_db)["node/212"]

    second = import_sources(import_db, osm=osm, overture=overture)

    survivor = places(import_db)["node/212"]
    # Since v0.6 B-1 provenance is in place_source_records, not merged_source_ids.
    assert (survivor["tags"]["phone"], record_holders(import_db, survivor["id"])) == (
        "+8801711000212",
        ["node/212", "ovt-212"],
    )
    assert (survivor["updated_at"], second["rows_changed"]) == (first["updated_at"], 0)


def test_an_earlier_survivor_that_meets_an_osm_place_brings_its_loser_along(import_db, tmp_path):
    dupes = tuple(
        {"id": f"ovt-later-{n}", "lng": 90.43, "lat": 23.87 + n * 5 * METRE, "name": "Fakruddin"}
        for n in (1, 2)
    )
    overture = overture_variant(tmp_path, add=dupes)
    import_sources(import_db, overture=overture)
    rows = places(import_db)
    (earlier,) = (
        r for r in rows.values() if r["source_id"].startswith("ovt-later") and r["is_active"]
    )

    osm = osm_variant(tmp_path, add=({"id": 213, "lng": 90.43, "lat": 23.87, "name": "Fakruddin"},))
    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    survivor = rows["node/213"]
    assert [rows[d["id"]]["merged_into"] for d in dupes] == [survivor["id"]] * 2
    assert record_holders(import_db, survivor["id"]) == ["node/213", "ovt-later-1", "ovt-later-2"]
    merges = import_db.conn.execute(
        "SELECT loser_place_id::text AS loser, actor FROM ugc.place_merges"
        " WHERE survivor_place_id = %s",
        (survivor["id"],),
    ).fetchall()
    assert merges == [{"loser": earlier["id"], "actor": "importer"}]


def test_a_dismissed_pair_that_later_shares_a_unique_phone_merges_and_bumps_the_epoch(
    import_db, tmp_path
):
    """A1-7 and A1-8: a run whose only change is a merge still invalidates the API cache."""
    osm, overture = nirala_pair(tmp_path, phone=False)
    import_sources(import_db, osm=osm, overture=overture)
    set_queue_status(import_db, "rejected")
    osm, overture = nirala_pair(tmp_path, phone=True)
    import_sources(import_db, osm=osm, overture=overture)  # the phones arrive, blocked for now
    set_queue_status(import_db, "dismissed")
    epoch = int(import_db.valkey.get("food:epoch") or 0)

    result = import_sources(import_db, osm=osm, overture=overture)

    assert merged_into(import_db, "ovt-211") == places(import_db)["node/211"]["id"]
    assert result["conflation"]["auto_merged"] == 1
    assert int(import_db.valkey.get("food:epoch")) == epoch + 1
    assert queue_row(import_db)["status"] == "merged"


def test_the_nearby_pair_scan_reads_the_spatial_index_in_the_importing_transaction(import_db):
    """Production timeout (Supabase Nano): the import runs in one transaction, so a match-key index
    that this transaction cannot use turns the nearby-pair scan into a scan of every pair of places
    (16,487 places: 272 million comparisons). With sequential scans disabled, a usable index must be
    chosen."""
    import_sources(import_db)

    with psycopg.connect(import_db.url, row_factory=dict_row) as conn, conn.cursor() as cur:
        build_match_keys(cur)
        cur.execute("SET LOCAL enable_seqscan = off")
        cur.execute(
            "EXPLAIN SELECT o.place_id, v.place_id, " + NEARBY_PAIRS,
            {"phone_m": PHONE_ONLY_M},
        )
        plan = "\n".join(row["QUERY PLAN"] for row in cur.fetchall())
        conn.rollback()

    assert "tmp_food_match_keys_geom_idx" in plan, plan
