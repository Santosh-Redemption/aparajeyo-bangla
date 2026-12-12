"""v0.6 A0 (ADR-F01): a legacy merge without `merged_into` blocks every import until repaired."""

import json
import sys

import pytest
from importing import import_sources, places
from psycopg.types.json import Jsonb

from food_poi_import.run import ImportSanityError, main


def orphan(db, survivor: str, member: str) -> None:
    """The old pipeline's merge: the survivor lists the member, which is inactive but points
    nowhere."""
    db.conn.execute(
        "UPDATE places SET merged_source_ids = %s WHERE source_id = %s", (Jsonb([member]), survivor)
    )
    db.conn.execute("UPDATE places SET is_active = false WHERE source_id = %s", (member,))


def places_rows(db) -> list:
    return db.conn.execute("SELECT p::text AS row FROM places p ORDER BY 1").fetchall()


def test_an_orphaned_merge_aborts_the_import_and_changes_no_place(import_db):
    import_sources(import_db)
    osm_survivor = next(k for k, v in places(import_db).items() if v["source"] == "osm")
    orphan(import_db, osm_survivor, "ovt-coffee")
    before = places_rows(import_db)

    with pytest.raises(ImportSanityError, match=r"orphaned_merge: 1 rows"):
        import_sources(import_db)

    assert places_rows(import_db) == before


def test_after_the_backfill_the_import_runs_and_keeps_the_member_merged(
    import_db, monkeypatch, capsys
):
    import_sources(import_db)
    osm_survivor = next(k for k, v in places(import_db).items() if v["source"] == "osm")
    orphan(import_db, osm_survivor, "ovt-coffee")
    monkeypatch.setattr(sys, "argv", ["food-poi-import", "--backfill-merged-into"])

    main()
    first = json.loads(capsys.readouterr().out)
    main()
    second = json.loads(capsys.readouterr().out)
    import_sources(import_db)

    assert (first, second) == ({"merged_into_backfilled": 1}, {"merged_into_backfilled": 0})
    rows = places(import_db)
    member = rows["ovt-coffee"]
    assert (member["merged_into"], member["is_active"]) == (rows[osm_survivor]["id"], False)
