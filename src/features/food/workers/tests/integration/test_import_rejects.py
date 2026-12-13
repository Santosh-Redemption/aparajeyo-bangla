"""v0.6 A1-5: every candidate the importer drops is logged to food_import_rejects."""

from importing import import_sources, osm_variant, overture_variant


def test_a_nameless_an_unmapped_and_a_low_confidence_candidate_are_each_logged(import_db, tmp_path):
    osm = osm_variant(
        tmp_path,
        # A street vendor whose name says nothing about food: no category.
        add=({"id": 91, "lng": 90.405, "lat": 23.785, "amenity": "street_vendor",
              "name": "মামার দোকান"},),
    )  # fmt: skip
    overture = overture_variant(
        tmp_path,
        add=(
            {"id": "ovt-nameless", "lng": 90.406, "lat": 23.786, "name": None},
            # Below 0.40 since v0.6 B-2; 0.40-0.59 is quarantined instead.
            {"id": "ovt-unsure", "lng": 90.407, "lat": 23.787, "confidence": 0.35},
        ),
    )

    import_sources(import_db, osm=osm, overture=overture)

    rejects = import_db.conn.execute(
        "SELECT source_id, reason FROM food_import_rejects"
        " WHERE source_id IN ('node/91', 'ovt-nameless', 'ovt-unsure') ORDER BY source_id"
    ).fetchall()
    assert rejects == [
        {"source_id": "node/91", "reason": "unmapped_category"},
        {"source_id": "ovt-nameless", "reason": "no_name"},
        {"source_id": "ovt-unsure", "reason": "low_confidence"},
    ]
