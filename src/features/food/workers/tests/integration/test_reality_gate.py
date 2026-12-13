"""v0.6 B-2 (ADR-F06): the Reality Gate publishes or quarantines each place; quarantined places stay
present, are matched and merged like any other, and are never served."""

import pytest
from importing import import_sources, osm_variant, overture_variant, places

from food_poi_import.run import ImportSanityError

# About 1 m in degrees of latitude.
METRE = 0.000009


def gate(db) -> dict[str, tuple[str, list[str], bool]]:
    """source_id -> (publish_state, quarantine_reasons, is_active)."""
    return {
        sid: (r["publish_state"], r["quarantine_reasons"], r["is_active"])
        for sid, r in places(db).items()
    }


def rejects(db) -> dict[str, str]:
    rows = db.conn.execute("SELECT source_id, reason FROM food_import_rejects").fetchall()
    return {r["source_id"]: r["reason"] for r in rows}


def spaced(rows: dict[str, dict]) -> tuple[dict, ...]:
    """Overture rows 1 km apart, so that none of them merges."""
    return tuple(
        {"id": sid, "lng": 90.31 + n * 0.01, "lat": 23.71, **row}
        for n, (sid, row) in enumerate(rows.items())
    )


def test_overture_confidence_decides_between_rejected_quarantined_and_published(
    import_db, tmp_path
):
    overture = overture_variant(
        tmp_path,
        add=spaced(
            {
                "ovt-0.35": {"confidence": 0.35},
                "ovt-null": {"confidence": None},
                "ovt-0.50": {"confidence": 0.50},
                "ovt-0.70": {"confidence": 0.70},
                "ovt-0.85": {"confidence": 0.85},
            }
        ),
    )

    import_sources(import_db, overture=overture)

    found = gate(import_db)
    assert {sid: found.get(sid) for sid in ("ovt-0.50", "ovt-0.70", "ovt-0.85")} == {
        "ovt-0.50": ("quarantined", ["low_confidence_unconfirmed"], False),
        "ovt-0.70": ("published", [], True),
        "ovt-0.85": ("published", [], True),
    }
    assert {"ovt-0.35", "ovt-null"}.isdisjoint(found)
    assert (rejects(import_db)["ovt-0.35"], rejects(import_db)["ovt-null"]) == (
        "low_confidence",
        "low_confidence",
    )


def test_a_temporarily_closed_overture_place_is_quarantined_and_a_closed_one_rejected(
    import_db, tmp_path
):
    overture = overture_variant(
        tmp_path, add=spaced({"ovt-shut": {"status": "temporarily_closed"}})
    )

    import_sources(import_db, overture=overture)

    assert gate(import_db)["ovt-shut"] == ("quarantined", ["temporarily_closed"], False)
    # The fixture's ovt-closed is permanently closed.
    assert (rejects(import_db).get("ovt-shut"), rejects(import_db)["ovt-closed"]) == (
        None,
        "closed",
    )


FACEBOOK = {
    "websites": ["https://www.facebook.com/spicelab"],
    "socials": ["https://instagram.com/spicelab"],
}


def test_a_home_kitchen_is_quarantined_in_any_band_but_a_ghoroa_hotel_on_a_street_is_not(
    import_db, tmp_path
):
    rows = {
        "ovt-ghorer": {"name": "Ghorer Khabar"},
        "ovt-bangla": {"name": "ঘরের রান্না"},
        "ovt-by": {"name": "Cakes by Nusrat"},
        "ovt-cloud": {"name": "Dhanmondi Cloud Kitchen", "confidence": 0.95},
        "ovt-socials": {"name": "Spice Lab", "address": "Mirpur, Dhaka", **FACEBOOK},
        "ovt-no-street": {"name": "Spice Den", "address": "Dhaka, Bangladesh", **FACEBOOK},
        "ovt-street": {"name": "Spice Hut", "address": "House 12, Road 5, Dhanmondi", **FACEBOOK},
        "ovt-site": {"name": "Spice Box", "websites": ["https://spicebox.com.bd"],
                     "socials": FACEBOOK["socials"]},
        "ovt-ghoroa-hotel": {"name": "Ghoroa Hotel", "address": "12 Lake Circus Road, Kalabagan"},
        "ovt-ghoroa-bare": {"name": "Ghoroa Hotel"},
        "ovt-ghoroa-kitchen": {"name": "ঘরোয়া খাবার", "address": "12 Lake Circus Road"},
    }  # fmt: skip
    overture = overture_variant(tmp_path, add=spaced(rows))

    import_sources(import_db, overture=overture)

    found = gate(import_db)
    held = {sid for sid in rows if found[sid][0] == "quarantined"}
    assert held == {
        "ovt-ghorer", "ovt-bangla", "ovt-by", "ovt-cloud", "ovt-socials", "ovt-no-street",
        "ovt-ghoroa-bare", "ovt-ghoroa-kitchen",
    }  # fmt: skip
    assert all(found[sid][1] == ["home_kitchen"] for sid in held)


def test_a_low_confidence_meta_page_named_for_a_brand_stays_quarantined(import_db, tmp_path):
    """A brand-name text match is never confirmation."""
    overture = overture_variant(
        tmp_path, add=spaced({"ovt-kfc": {"name": "KFC", "confidence": 0.5}})
    )

    import_sources(import_db, overture=overture)

    assert gate(import_db)["ovt-kfc"] == ("quarantined", ["low_confidence_unconfirmed"], False)


def confirm_by_video(db, place_id: str, *, status: str, confidence: float, video: str) -> None:
    db.conn.execute(
        "INSERT INTO youtube_channels (channel_id, uploads_playlist_id, title, overlay_type)"
        " VALUES ('UCaaaaaaaaaaaaaaaaaaaaaa', 'UUaaaaaaaaaaaaaaaaaaaaaa', 'Vlogs', 'food')"
        " ON CONFLICT DO NOTHING"
    )
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, published_at, duration_seconds,"
        " last_verified_at) VALUES (%s, 'UCaaaaaaaaaaaaaaaaaaaaaa', 'A vlog', now(), 600, now())",
        (video,),
    )
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES (%s, %s, %s, 'title_fuzzy', %s)",
        (video, place_id, confidence, status),
    )


def test_a_confident_video_match_or_an_independent_source_confirms_a_held_place(
    import_db, tmp_path
):
    rows = {
        sid: {"confidence": 0.5} for sid in ("ovt-approved", "ovt-auto", "ovt-unsure", "ovt-fsq")
    }
    overture = overture_variant(tmp_path, add=spaced(rows))
    import_sources(import_db, overture=overture)
    ids = {sid: r["id"] for sid, r in places(import_db).items()}
    confirm_by_video(
        import_db, ids["ovt-approved"], status="approved", confidence=0.6, video="video000001"
    )
    confirm_by_video(
        import_db, ids["ovt-auto"], status="auto_approved", confidence=0.85, video="video000002"
    )
    confirm_by_video(
        import_db, ids["ovt-unsure"], status="pending", confidence=0.84, video="video000003"
    )
    # A Foursquare row merged into it earlier: an independent source.
    import_db.conn.execute(
        "INSERT INTO place_source_records (place_id, source, source_id, license, last_seen_at)"
        " VALUES (%s, 'foursquare', 'fsq-1', 'Apache-2.0', now())",
        (ids["ovt-fsq"],),
    )

    import_sources(import_db, overture=overture)

    found = gate(import_db)
    assert {sid: found[sid][0] for sid in rows} == {
        "ovt-approved": "published",
        "ovt-auto": "published",
        "ovt-unsure": "quarantined",
        "ovt-fsq": "published",
    }


def test_a_quarantined_place_is_still_matched_and_merged(import_db, tmp_path):
    overture = overture_variant(
        tmp_path,
        add=(
            {"id": "ovt-held", "lng": 90.44, "lat": 23.86, "name": "Bonolota", "confidence": 0.5},
        ),
    )
    import_sources(import_db, overture=overture)
    assert gate(import_db)["ovt-held"][0] == "quarantined"

    osm = osm_variant(
        tmp_path, add=({"id": 401, "lng": 90.44, "lat": 23.86 + 5 * METRE, "name": "Bonolota"},)
    )
    import_sources(import_db, osm=osm, overture=overture)

    rows = places(import_db)
    assert rows["ovt-held"]["merged_into"] == rows["node/401"]["id"]


def grid(count: int, **row) -> tuple[dict, ...]:
    """Overture rows 330 m apart inside Dhaka, so that none of them merges."""
    side = int(count**0.5) + 1
    return tuple(
        {"id": f"ovt-grid-{n}", "lng": 90.31 + (n % side) * 0.003,
         "lat": 23.71 + (n // side) * 0.003, **row}
        for n in range(count)
    )  # fmt: skip


def test_a_truncated_source_aborts_even_when_most_of_its_rows_are_quarantined(import_db, tmp_path):
    """The 80 % check compares staged rows with present rows, published or not (ADR-F06)."""
    held = grid(10, confidence=0.5)
    import_sources(import_db, overture=overture_variant(tmp_path, add=held))
    truncated = overture_variant(tmp_path, drop=tuple(r["id"] for r in held))

    with pytest.raises(ImportSanityError, match="overture"):
        import_sources(import_db, overture=truncated)


def test_a_gate_rule_that_quarantines_3000_rows_trips_nothing_and_deactivates_nothing(
    import_db, tmp_path
):
    import_sources(import_db, overture=overture_variant(tmp_path, add=grid(3000, confidence=0.85)))

    # The same places, now in the band the gate holds back.
    import_sources(import_db, overture=overture_variant(tmp_path, add=grid(3000, confidence=0.5)))

    rows = [r for sid, r in places(import_db).items() if sid.startswith("ovt-grid-")]
    assert len(rows) == 3000
    assert {(r["publish_state"], r["missed_imports"]) for r in rows} == {("quarantined", 0)}


def test_a_place_promoted_by_hand_survives_a_reimport_that_would_quarantine_it(import_db, tmp_path):
    overture = overture_variant(tmp_path, add=spaced({"ovt-promoted": {"confidence": 0.5}}))
    import_sources(import_db, overture=overture)
    import_db.conn.execute(
        "UPDATE places SET publish_state_override = 'published' WHERE source_id = 'ovt-promoted'"
    )

    import_sources(import_db, overture=overture)

    row = places(import_db)["ovt-promoted"]
    assert (row["publish_state_override"], row["publish_state"], row["is_active"]) == (
        "published",
        "quarantined",
        True,
    )
