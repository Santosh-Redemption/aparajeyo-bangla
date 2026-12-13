"""v0.6 B-4: Foursquare OS Places dt=2026-11-17 is a third national feed (ADR-F06, ADR-F08)."""

import pytest
from importing import FSQ_FIXTURE, foursquare_variant, import_sources, overture_variant, places

from food_poi_import.run import ImportSanityError


def rejects(db) -> dict[str, str]:
    rows = db.conn.execute(
        "SELECT source_id, reason FROM food_import_rejects WHERE source = 'foursquare'"
    ).fetchall()
    return {r["source_id"]: r["reason"] for r in rows}


def spaced(rows: dict[str, dict]) -> tuple[dict, ...]:
    """Foursquare rows 1 km apart, so that none of them merges."""
    return tuple(
        {"id": sid, "lng": 90.31 + n * 0.01, "lat": 23.71, **row}
        for n, (sid, row) in enumerate(rows.items())
    )


def test_a_closed_or_flagged_foursquare_row_is_rejected(import_db, tmp_path):
    fsq = foursquare_variant(
        tmp_path,
        add=spaced(
            {
                "fsq-gone": {"date_closed": "2025-03-01"},
                "fsq-closed-flag": {"unresolved_flags": ["closed"]},
                "fsq-fake": {"unresolved_flags": ["doesnt_exist"]},
                "fsq-home": {"unresolved_flags": ["privatevenue"]},
                "fsq-dup": {"unresolved_flags": ["duplicate"]},
                "fsq-del": {"unresolved_flags": ["delete"]},
                "fsq-rude": {"unresolved_flags": ["inappropriate"]},
                "fsq-ok": {"unresolved_flags": []},
            }
        ),
    )

    import_sources(import_db, foursquare=fsq)

    staged = {sid for sid, r in places(import_db).items() if r["source"] == "foursquare"}
    assert staged == {"fsq-haji", "fsq-coffee", "fsq-mishti", "fsq-ok"}
    assert rejects(import_db) == {
        "fsq-gone": "closed",
        "fsq-closed-flag": "closed",
        "fsq-fake": "flagged",
        "fsq-home": "flagged",
        "fsq-dup": "flagged",
        "fsq-del": "flagged",
        "fsq-rude": "flagged",
    }


def gate(db) -> dict[str, tuple[str, list[str], bool]]:
    """source_id -> (publish_state, quarantine_reasons, is_active)."""
    return {
        sid: (r["publish_state"], r["quarantine_reasons"], r["is_active"])
        for sid, r in places(db).items()
    }


def test_a_stale_foursquare_row_is_quarantined_until_something_confirms_it(import_db, tmp_path):
    # The run is on 28 November 2026: 36 months before is 28 November 2023.
    fsq = foursquare_variant(
        tmp_path,
        add=spaced(
            {
                "fsq-stale": {"date_refreshed": "2023-11-27"},
                "fsq-stale-seen": {"date_refreshed": "2021-01-05"},
                "fsq-recent": {"date_refreshed": "2023-11-28"},
            }
        ),
    )
    import_sources(import_db, foursquare=fsq)
    found = gate(import_db)
    assert {sid: found[sid] for sid in ("fsq-stale", "fsq-stale-seen", "fsq-recent")} == {
        "fsq-stale": ("quarantined", ["fsq_stale"], False),
        "fsq-stale-seen": ("quarantined", ["fsq_stale"], False),
        "fsq-recent": ("published", [], True),
    }

    confirm_by_video(import_db, places(import_db)["fsq-stale-seen"]["id"])
    import_sources(import_db, foursquare=fsq)

    assert gate(import_db)["fsq-stale-seen"] == ("published", [], True)
    assert gate(import_db)["fsq-stale"][0] == "quarantined"


def test_the_run_notes_record_the_foursquare_release_and_its_notice(import_db):
    import_sources(import_db, foursquare=FSQ_FIXTURE, foursquare_notice="Foursquare notice\n")

    (run,) = import_db.conn.execute("SELECT notes FROM sync_runs").fetchall()
    assert run["notes"]["foursquare_release"] == "2026-11-17"
    assert run["notes"]["foursquare_notice"] == "Foursquare notice\n"
    assert run["notes"]["candidates"]["foursquare"] == 3


def confirm_by_video(db, place_id: str) -> None:
    db.conn.execute(
        "INSERT INTO youtube_channels (channel_id, uploads_playlist_id, title, overlay_type)"
        " VALUES ('UCaaaaaaaaaaaaaaaaaaaaaa', 'UUaaaaaaaaaaaaaaaaaaaaaa', 'Vlogs', 'food')"
    )
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, published_at, duration_seconds,"
        " last_verified_at) VALUES ('video000001', 'UCaaaaaaaaaaaaaaaaaaaaaa', 'A vlog', now(),"
        " 600, now())"
    )
    db.conn.execute(
        "INSERT INTO video_place_matches (video_id, place_id, confidence, method, status)"
        " VALUES ('video000001', %s, 0.9, 'title_fuzzy', 'auto_approved')",
        (place_id,),
    )


# About 1 m in degrees of latitude.
METRE = 0.000009


def linked(sid: str, fsq_id: str, lat: float) -> dict:
    """An Overture row built from the Foursquare row `fsq_id`, at `lat`."""
    return {
        "id": sid,
        "lng": 90.46,
        "lat": lat,
        "name": "Mama Hotel",
        "category": "cafe",
        "sources": [{"dataset": "Foursquare", "license": "Apache-2.0", "record_id": fsq_id}],
    }


def test_an_exact_foursquare_link_merges_within_500_m_but_not_at_600_m(import_db, tmp_path):
    """The names and categories differ: the link alone merges them (spec A1-6, exact ID link)."""
    fsq = foursquare_variant(
        tmp_path,
        add=(
            {"id": "fsq-near", "lng": 90.46, "lat": 23.80, "name": "Nanna Biriyani House"},
            {"id": "fsq-far", "lng": 90.46, "lat": 23.84, "name": "Nanna Biriyani House"},
        ),
    )
    overture = overture_variant(
        tmp_path,
        add=(
            linked("ovt-near", "fsq-near", 23.80 + 450 * METRE),
            linked("ovt-far", "fsq-far", 23.84 + 600 * METRE),
        ),
    )

    import_sources(import_db, overture=overture, foursquare=fsq)

    found = places(import_db)
    assert found["ovt-near"]["merged_into"] == found["fsq-near"]["id"]
    assert found["ovt-far"]["merged_into"] is None
    assert found["fsq-far"]["merged_into"] is None


def test_foursquare_duplicates_merge_among_themselves(import_db, tmp_path):
    # fsq-haji is at 90.39, 23.76.
    fsq = foursquare_variant(
        tmp_path,
        add=(
            {"id": "fsq-haji-2", "lng": 90.39, "lat": 23.76 + 10 * METRE, "name": "Haji Biriyani"},
        ),
    )

    import_sources(import_db, foursquare=fsq)

    found = places(import_db)
    pair = {found["fsq-haji"]["merged_into"], found["fsq-haji-2"]["merged_into"]}
    assert pair in ({None, found["fsq-haji"]["id"]}, {None, found["fsq-haji-2"]["id"]})


def test_a_truncated_foursquare_feed_aborts_the_run(import_db, tmp_path):
    import_sources(import_db, foursquare=FSQ_FIXTURE)
    truncated = foursquare_variant(tmp_path, drop=("fsq-coffee",))

    with pytest.raises(ImportSanityError, match="foursquare: 2 candidates for 3 present rows"):
        import_sources(import_db, foursquare=truncated)

    assert {sid for sid in places(import_db) if sid.startswith("fsq-")} == {
        "fsq-haji",
        "fsq-coffee",
        "fsq-mishti",
    }


def test_phones_become_e164_and_a_place_known_only_by_its_facebook_page_is_held(
    import_db, tmp_path
):
    fsq = foursquare_variant(
        tmp_path,
        add=spaced(
            {
                "fsq-fb": {"name": "Tasty Treats", "facebook_id": "tastytreatsbd"},
                "fsq-shop": {
                    "name": "Tasty Bites",
                    "facebook_id": "tastybitesbd",
                    "address": "House 12, Road 5, Dhanmondi",
                },
            }
        ),
    )

    import_sources(import_db, foursquare=fsq)

    found = places(import_db)
    assert found["fsq-haji"]["tags"]["phone"] == "+8801711000002"
    assert found["fsq-fb"]["tags"]["contact:facebook"] == "tastytreatsbd"
    assert gate(import_db)["fsq-fb"] == ("quarantined", ["home_kitchen"], False)
    assert gate(import_db)["fsq-shop"] == ("published", [], True)
