"""v0.6 B-1 (ADR-F03): the importer and merge_places keep provenance in place_source_records."""

from importing import import_sources, places


def records(db) -> dict[str, dict]:
    rows = db.conn.execute(
        "SELECT r.source_id, p.source_id AS place, r.license, r.contributed_fields"
        " FROM place_source_records r JOIN places p ON p.id = r.place_id"
    ).fetchall()
    return {r["source_id"]: r for r in rows}


def test_every_staged_row_has_a_record_and_a_merged_one_sits_on_its_survivor(import_db):
    import_sources(import_db)

    rows, found = places(import_db), records(import_db)
    assert set(found) == set(rows)
    assert {sid: found[sid]["place"] for sid in ("node/1", "ovt-star", "ovt-akboria")} == {
        "node/1": "node/1",
        "ovt-star": "node/1",
        "ovt-akboria": "way/101",
    }
    # node/1 had no phone of its own; it took ovt-star's.
    assert found["ovt-star"]["contributed_fields"] == {"phone": "+8801700000001"}
    assert found["node/1"]["license"] == "ODbL-1.0"
    # Deprecated and read-only since B-1.
    assert rows["node/1"]["merged_source_ids"] == []


def test_a_reimport_keeps_what_a_survivor_took_and_changes_nothing(import_db):
    import_sources(import_db)

    second = import_sources(import_db)

    assert places(import_db)["node/1"]["tags"]["phone"] == "+8801700000001"
    assert second["rows_changed"] == 0
