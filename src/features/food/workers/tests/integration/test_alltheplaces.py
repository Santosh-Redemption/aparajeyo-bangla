"""v0.6 B-5: AllThePlaces (CC0), one feed per spider (ADR-F08). Its coordinates are never shown
unless a national source confirms the place or the spider is audited (ADR-F07)."""

from importing import (
    alltheplaces_dir,
    atp_feature,
    import_sources,
    osm_variant,
    overture_variant,
    places,
)


def gate(db) -> dict[str, tuple[str, list[str], bool]]:
    """source_id -> (publish_state, quarantine_reasons, is_active)."""
    return {
        sid: (r["publish_state"], r["quarantine_reasons"], r["is_active"])
        for sid, r in places(db).items()
    }


def test_an_unmatched_row_of_a_spider_not_on_the_allowlist_is_quarantined(import_db, tmp_path):
    atp = alltheplaces_dir(
        tmp_path, {"chillox_bd": [atp_feature("101", 90.32, 23.86, "Chillox", brand="Chillox")]}
    )

    import_sources(import_db, alltheplaces=atp, feeds_dir=tmp_path / "feeds")

    row = places(import_db)["chillox_bd:101"]
    assert (row["source"], row["source_license"]) == ("alltheplaces", "CC0-1.0")
    assert gate(import_db)["chillox_bd:101"] == ("quarantined", ["coords_unverified"], False)


# About 1 m in degrees of latitude.
METRE = 0.000009


def test_a_row_matching_an_osm_place_on_brand_within_150_m_merges_and_shows_the_osm_point(
    import_db, tmp_path
):
    osm = osm_variant(
        tmp_path,
        add=(
            {"id": 9001, "lng": 90.32, "lat": 23.86, "name": "Chillox"},
            {"id": 9002, "lng": 90.34, "lat": 23.86, "name": "Kentucky Fried Chicken",
             "tags": {"brand:wikidata": "Q524757"}},
            {"id": 9003, "lng": 90.36, "lat": 23.86, "name": "Takeout"},
        ),
    )  # fmt: skip
    atp = alltheplaces_dir(
        tmp_path,
        {
            "chillox_bd": [
                atp_feature("101", 90.32, 23.86 + 140 * METRE, "Chillox Banani", brand="Chillox")
            ],
            "kfc_bd": [
                atp_feature("7", 90.34, 23.86 + 90 * METRE, "KFC", **{"brand:wikidata": "Q524757"})
            ],
            # Same brand, but 160 m away.
            "takeout_bd": [atp_feature("3", 90.36, 23.86 + 160 * METRE, "Takeout")],
        },
    )

    import_sources(import_db, osm=osm, alltheplaces=atp, feeds_dir=tmp_path / "feeds")

    found = places(import_db)
    assert found["chillox_bd:101"]["merged_into"] == found["node/9001"]["id"]
    assert found["kfc_bd:7"]["merged_into"] == found["node/9002"]["id"]
    assert found["takeout_bd:3"]["merged_into"] is None
    assert gate(import_db)["node/9001"] == ("published", [], True)
    point = import_db.conn.execute(
        "SELECT ST_Y(geom) AS lat FROM places WHERE source_id = 'node/9001'"
    ).fetchone()
    assert point["lat"] == 23.86
    assert gate(import_db)["takeout_bd:3"] == ("quarantined", ["coords_unverified"], False)


def test_a_row_of_an_allowlisted_spider_is_published_on_its_own_point(import_db, tmp_path):
    atp = alltheplaces_dir(tmp_path, {"audited_bd": [atp_feature("1", 90.32, 23.87, "Well Food")]})

    import_sources(
        import_db,
        alltheplaces=atp,
        feeds_dir=tmp_path / "feeds",
        allowlist=frozenset({"audited_bd"}),
    )

    assert gate(import_db)["audited_bd:1"] == ("published", [], True)


def test_an_unverified_row_never_survives_a_merge_with_an_overture_place(import_db, tmp_path):
    """AllThePlaces outranks a CDLA Overture row (ADR-F02), but its coordinate is unverified."""
    overture = overture_variant(
        tmp_path, add=({"id": "ovt-chillox", "lng": 90.38, "lat": 23.87, "name": "Chillox"},)
    )
    atp = alltheplaces_dir(
        tmp_path, {"chillox_bd": [atp_feature("9", 90.38, 23.87 + 60 * METRE, "Chillox")]}
    )

    import_sources(import_db, overture=overture, alltheplaces=atp, feeds_dir=tmp_path / "feeds")

    found = places(import_db)
    assert found["chillox_bd:9"]["merged_into"] == found["ovt-chillox"]["id"]
    assert gate(import_db)["ovt-chillox"] == ("published", [], True)


def branches(spider: str, count: int, *, lat: float = 23.88, name: str = "Branch") -> list[dict]:
    """`count` branches 1 km apart, so that none of them merges."""
    return [
        atp_feature(str(n), 90.31 + n * 0.01, lat, f"{name} {spider} {n}") for n in range(count)
    ]


def present(db, spider: str) -> dict[str, tuple[int, str]]:
    """source_id -> (missed_imports, name_en) of the spider's rows."""
    return {
        sid: (r["missed_imports"], r["name_en"])
        for sid, r in places(db).items()
        if sid.startswith(f"{spider}:")
    }


def feeds_note(db) -> dict:
    (run,) = db.conn.execute("SELECT notes FROM sync_runs ORDER BY id DESC LIMIT 1").fetchall()
    return run["notes"]["feeds"]


def test_a_spiders_missing_file_does_not_deactivate_its_places(import_db, tmp_path):
    feeds = tmp_path / "feeds"
    first = {"kfc_bd": branches("kfc_bd", 2), "pizzahut_bd": branches("pizzahut_bd", 2, lat=23.89)}
    import_sources(import_db, alltheplaces=alltheplaces_dir(tmp_path, first), feeds_dir=feeds)
    (good_run,) = import_db.conn.execute("SELECT id FROM sync_runs").fetchall()

    without = alltheplaces_dir(tmp_path, {"kfc_bd": branches("kfc_bd", 2)})
    import_sources(import_db, alltheplaces=without, feeds_dir=feeds)
    import_sources(import_db, alltheplaces=without, feeds_dir=feeds)

    assert present(import_db, "pizzahut_bd") == {
        "pizzahut_bd:0": (0, "Branch pizzahut_bd 0"),
        "pizzahut_bd:1": (0, "Branch pizzahut_bd 1"),
    }
    assert feeds_note(import_db)["alltheplaces:pizzahut_bd"] == {
        "status": "failed",
        "staged": 2,
        "present": 2,
        "error": "missing",
        "snapshot_run_id": good_run["id"],
    }
    assert feeds_note(import_db)["alltheplaces:kfc_bd"]["status"] == "ok"


def test_a_truncated_or_unreadable_spider_stages_its_last_good_snapshot_and_the_run_goes_on(
    import_db, tmp_path
):
    feeds = tmp_path / "feeds"
    first = {"kfc_bd": branches("kfc_bd", 5), "pizzahut_bd": branches("pizzahut_bd", 2, lat=23.89)}
    import_sources(import_db, alltheplaces=alltheplaces_dir(tmp_path, first), feeds_dir=feeds)

    broken = {
        # 3 of 5 rows, renamed: under 80 %, so the snapshot's names stay.
        "kfc_bd": branches("kfc_bd", 3, name="Renamed"),
        "pizzahut_bd": "{not json",
    }
    import_sources(import_db, alltheplaces=alltheplaces_dir(tmp_path, broken), feeds_dir=feeds)

    assert present(import_db, "kfc_bd") == {
        f"kfc_bd:{n}": (0, f"Branch kfc_bd {n}") for n in range(5)
    }
    assert set(present(import_db, "pizzahut_bd")) == {"pizzahut_bd:0", "pizzahut_bd:1"}
    note = feeds_note(import_db)
    assert (note["alltheplaces:kfc_bd"]["status"], note["alltheplaces:kfc_bd"]["error"]) == (
        "failed",
        "truncated: 3 rows for 5 present (below 80 %)",
    )
    assert note["alltheplaces:pizzahut_bd"]["status"] == "failed"
    assert note["alltheplaces:pizzahut_bd"]["error"].startswith("JSONDecodeError")


def test_a_healthy_spider_deactivates_a_branch_it_missed_twice(import_db, tmp_path):
    feeds = tmp_path / "feeds"
    import_sources(
        import_db,
        alltheplaces=alltheplaces_dir(tmp_path, {"kfc_bd": branches("kfc_bd", 5)}),
        feeds_dir=feeds,
    )

    four = alltheplaces_dir(tmp_path, {"kfc_bd": branches("kfc_bd", 4)})
    import_sources(import_db, alltheplaces=four, feeds_dir=feeds)
    import_sources(import_db, alltheplaces=four, feeds_dir=feeds)

    assert present(import_db, "kfc_bd")["kfc_bd:4"][0] == 2
    assert places(import_db)["kfc_bd:4"]["is_active"] is False


def test_every_feed_is_reported_in_the_run_notes(import_db, tmp_path):
    atp = alltheplaces_dir(tmp_path, {"kfc_bd": branches("kfc_bd", 2)})

    import_sources(import_db, alltheplaces=atp, feeds_dir=tmp_path / "feeds")

    note = feeds_note(import_db)
    assert set(note) == {"osm", "overture", "alltheplaces:kfc_bd"}
    assert note["overture"] == {"status": "ok", "staged": 7, "present": 0}
    (run,) = import_db.conn.execute("SELECT id, notes FROM sync_runs").fetchall()
    assert note["alltheplaces:kfc_bd"] == {
        "status": "ok", "staged": 2, "present": 0, "error": None, "snapshot_run_id": run["id"]
    }  # fmt: skip
    assert run["notes"]["alltheplaces_release"] == "2026-11-29-13-32-27"
