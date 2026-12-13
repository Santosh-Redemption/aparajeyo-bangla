"""v0.6 A1-3: Overture venues that no longer trade are logged as rejects, not staged."""

from importing import import_sources, overture_variant, places


def test_closed_venues_are_not_staged_and_each_is_logged_with_its_reason(import_db, tmp_path):
    # The fixture's ovt-closed is permanently closed.
    overture = overture_variant(
        tmp_path,
        add=({"id": "ovt-shut", "lng": 90.4010, "lat": 23.7810, "status": "temporarily_closed"},),
    )

    import_sources(import_db, overture=overture)

    assert {"ovt-closed", "ovt-shut"}.isdisjoint(places(import_db))
    rejects = import_db.conn.execute(
        # A1-5 logs the fixture's other drops too (ovt-lowconf).
        "SELECT source_id, reason FROM food_import_rejects WHERE source = 'overture'"
        " AND reason IN ('closed', 'temporarily_closed') ORDER BY source_id"
    ).fetchall()
    assert rejects == [
        {"source_id": "ovt-closed", "reason": "closed"},
        {"source_id": "ovt-shut", "reason": "temporarily_closed"},
    ]
