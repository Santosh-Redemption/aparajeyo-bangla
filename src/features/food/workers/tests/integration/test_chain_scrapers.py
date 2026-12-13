"""v0.6 B-6: BD chain scrapers, one feed per chain (ADR-F08). A branch's position never comes from
Google (ADR-F07): it is a national place's, matched by phone or by brand and area, or the branch
stays quarantined."""

from dataclasses import dataclass
from pathlib import Path

from importing import import_sources, osm_variant, places
from test_reality_gate import confirm_by_video

from food_poi_import.chain_scraper import (
    ChainInput,
    ChainStore,
    FixtureTransport,
    PoliteClient,
    branch_key,
    locate_chains,
)


@dataclass
class FakeChain:
    """An adapter that returns `stores`, or raises `error`."""

    feed: str
    stores: list[ChainStore]
    error: Exception | None = None
    chain_name: str = "Kacchi Bhai"
    brand_names: tuple[str, ...] = ("Kacchi Bhai", "কাচ্চি ভাই")
    website: str = "https://www.kacchibhai.com/"
    category: str = "restaurant"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        if self.error is not None:
            raise self.error
        return self.stores


def chains(tmp_path, *adapters) -> ChainInput:
    return ChainInput(adapters=tuple(adapters), feeds_dir=tmp_path / "feeds", transport=None)


def feeds_note(db) -> dict:
    (run,) = db.conn.execute("SELECT notes FROM sync_runs ORDER BY id DESC LIMIT 1").fetchall()
    return run["notes"]


# Bogura: a district of the geo fixture with no Kacchi Bhai place.
BOGURA = ChainStore(branch_id="bogura", name="Kacchi Bhai Bogura", area="Bogura")


def test_a_failing_adapter_does_not_abort_the_run_and_stages_its_last_good_snapshot(
    import_db, tmp_path
):
    import_sources(import_db, chains=chains(tmp_path, FakeChain("kacchi_bhai", [BOGURA])))
    (good_run,) = import_db.conn.execute("SELECT id FROM sync_runs").fetchall()

    broken = FakeChain("kacchi_bhai", [], error=RuntimeError("site down"))
    import_sources(import_db, chains=chains(tmp_path, broken))
    import_sources(import_db, chains=chains(tmp_path, broken))

    row = places(import_db)["kacchi_bhai:bogura"]
    assert (row["source"], row["source_license"], row["missed_imports"]) == (
        "chain_scraper",
        "first-party-facts",
        0,
    )
    assert feeds_note(import_db)["feeds"]["chain_scraper:kacchi_bhai"] == {
        "status": "failed",
        "staged": 1,
        "present": 1,
        "error": "RuntimeError: site down",
        "snapshot_run_id": good_run["id"],
    }


@dataclass
class PageChain(FakeChain):
    """An adapter that reads one page through the polite client."""

    url: str = "https://chain.test/branches"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        client.get(self.url)
        return self.stores


def site(tmp_path, robots: str) -> ChainInput:
    root = tmp_path / "pages"
    (root / "chain.test").mkdir(parents=True)
    (root / "chain.test" / "robots.txt").write_text(robots, encoding="utf-8")
    (root / "chain.test" / "branches").write_text("<html></html>", encoding="utf-8")
    adapter = PageChain("kacchi_bhai", [BOGURA])
    return ChainInput(
        adapters=(adapter,),
        feeds_dir=tmp_path / "feeds",
        transport=lambda: FixtureTransport(root),
        sleep=lambda _s: None,
    )


def test_a_robots_txt_disallow_skips_the_feed(import_db, tmp_path):
    disallowed = site(tmp_path, "User-agent: *\nDisallow: /branches\n")

    import_sources(import_db, chains=disallowed)

    assert "kacchi_bhai:bogura" not in places(import_db)
    note = feeds_note(import_db)["feeds"]["chain_scraper:kacchi_bhai"]
    assert (note["status"], note["staged"]) == ("failed", 0)
    assert note["error"].startswith("RobotsDisallowed")


def gate(db) -> dict[str, tuple[str, list[str], bool]]:
    """source_id -> (publish_state, quarantine_reasons, is_active)."""
    return {
        sid: (r["publish_state"], r["quarantine_reasons"], r["is_active"])
        for sid, r in places(db).items()
    }


def point(db, source_id: str) -> tuple[float, float]:
    (row,) = db.conn.execute(
        "SELECT ST_X(geom) AS lng, ST_Y(geom) AS lat FROM places WHERE source_id = %s",
        (source_id,),
    ).fetchall()
    return (row["lng"], row["lat"])


def test_branches_take_the_point_of_the_national_place_they_match_by_phone_or_brand_and_area(
    import_db, tmp_path
):
    osm = osm_variant(
        tmp_path,
        add=(
            # Dhaka East, in Bangla: only the phone ties it to the Gulshan branch.
            {"id": 9101, "lng": 90.45, "lat": 23.80, "name": "কাচ্চি ভাই",
             "tags": {"phone": "+880 1713-698940"}},
        ),
    )  # fmt: skip
    # The Overture fixture's ovt-kacchi is the one Kacchi Bhai in Dhanmondi upazila.
    branches = [
        ChainStore("gulshan", "Kacchi Bhai Gulshan", area="Gulshan", phone="01713-698940"),
        ChainStore("dhanmondi", "কাচ্চি ভাই ধানমন্ডি", area="Dhanmondi", area_bn="ধানমন্ডি"),
    ]

    import_sources(import_db, osm=osm, chains=chains(tmp_path, FakeChain("kacchi_bhai", branches)))

    found = places(import_db)
    assert found["kacchi_bhai:gulshan"]["merged_into"] == found["node/9101"]["id"]
    assert found["kacchi_bhai:dhanmondi"]["merged_into"] == found["ovt-kacchi"]["id"]
    assert point(import_db, "kacchi_bhai:gulshan") == (90.45, 23.80)
    assert point(import_db, "node/9101") == (90.45, 23.80)
    assert gate(import_db)["node/9101"] == ("published", [], True)
    # The chain's phone and website reach the survivor.
    assert found["ovt-kacchi"]["tags"]["website"] == "https://www.kacchibhai.com/"
    assert feeds_note(import_db)["chains"]["kacchi_bhai"] == {
        "branches": 2, "first_party": 0, "phone": 1, "brand_area": 1, "placeholder": 0,
        "unplaced": 0,
    }  # fmt: skip


def test_an_unmatched_branch_is_quarantined_at_its_areas_point_and_never_merged_or_lifted(
    import_db, tmp_path
):
    """Two Bogura branches claim the one Kacchi Bhai place in Bogura, so neither matches it: both
    stay at the district's point, which conflation does not read even beside a same-brand place."""
    (centre,) = import_db.conn.execute(
        "SELECT ST_X(ST_PointOnSurface(geom)) AS lng, ST_Y(ST_PointOnSurface(geom)) AS lat"
        " FROM geo_districts WHERE id = 'BD5010'"
    ).fetchall()
    osm = osm_variant(
        tmp_path,
        add=({"id": 9201, "lng": centre["lng"], "lat": centre["lat"], "name": "Kacchi Bhai"},),
    )
    branches = [BOGURA, ChainStore("bogura-2", "Kacchi Bhai Bogura 2", area="Bogura")]
    adapter = FakeChain("kacchi_bhai", branches)

    import_sources(import_db, osm=osm, chains=chains(tmp_path, adapter))
    confirm_by_video(
        import_db, places(import_db)["kacchi_bhai:bogura"]["id"], status="approved",
        confidence=0.99, video="vidBogura01",
    )  # fmt: skip
    import_sources(import_db, osm=osm, chains=chains(tmp_path, adapter))

    found = places(import_db)
    for sid in ("kacchi_bhai:bogura", "kacchi_bhai:bogura-2"):
        assert found[sid]["merged_into"] is None
        assert found[sid]["tags"]["coords_placeholder"] == "BD5010"
        assert gate(import_db)[sid] == ("quarantined", ["coords_unverified"], False)
    assert gate(import_db)["node/9201"] == ("published", [], True)


def test_a_branch_with_no_area_to_place_it_is_left_out_and_counted(import_db, tmp_path):
    branches = [ChainStore("banasree", "Kacchi Bhai Banasree", area="Banasree")]

    import_sources(import_db, chains=chains(tmp_path, FakeChain("kacchi_bhai", branches)))

    assert "kacchi_bhai:banasree" not in places(import_db)
    assert feeds_note(import_db)["chains"]["kacchi_bhai"]["unplaced"] == 1


def test_a_branch_with_first_party_coordinates_is_published_on_its_own_point(import_db, tmp_path):
    branch = ChainStore("agrabad", "Kacchi Bhai Agrabad", lng=90.33, lat=23.88)

    import_sources(import_db, chains=chains(tmp_path, FakeChain("kacchi_bhai", [branch])))

    assert gate(import_db)["kacchi_bhai:agrabad"] == ("published", [], True)
    assert point(import_db, "kacchi_bhai:agrabad") == (90.33, 23.88)


RECORDED = Path(__file__).resolve().parents[1] / "fixtures" / "chains"


def test_the_five_chains_recorded_branches_match_existing_places_or_stay_quarantined(
    import_db, tmp_path
):
    osm = osm_variant(
        tmp_path,
        add=(
            {"id": 9301, "lng": 90.45, "lat": 23.81, "name": "Kacchi Bhai",
             "tags": {"phone": "01713-698940"}},
            {"id": 9302, "lng": 90.44, "lat": 23.82, "name": "Tasty Treat", "amenity": None,
             "tags": {"shop": "bakery", "phone": "+8801704143881"}},
            {"id": 9303, "lng": 90.46, "lat": 23.83, "name": "Mr. Baker Joshimuddin",
             "amenity": None, "tags": {"shop": "bakery"}},
        ),
    )  # fmt: skip
    recorded = locate_chains({"FOOD_CHAINS_FIXTURES": str(RECORDED)}, feeds_dir=tmp_path / "feeds")
    assert recorded is not None

    import_sources(import_db, osm=osm, chains=recorded)

    found = places(import_db)
    branches = {sid: r for sid, r in found.items() if r["source"] == "chain_scraper"}
    kacchi = f"kacchi_bhai:{branch_key('গুলশান')}", f"kacchi_bhai:{branch_key('ধানমন্ডি')}"
    assert found[kacchi[0]]["merged_into"] == found["node/9301"]["id"]
    assert found[kacchi[1]]["merged_into"] == found["ovt-kacchi"]["id"]
    assert found["tasty_treat:166"]["merged_into"] == found["node/9302"]["id"]
    assert found["mr_baker:1"]["merged_into"] == found["node/9303"]["id"]
    for sid, row in branches.items():
        assert row["merged_into"] is not None or (
            row["publish_state"],
            row["quarantine_reasons"],
            row["is_active"],
        ) == ("quarantined", ["coords_unverified"], False), sid
        assert row["source_license"] == "first-party-facts"
    notes = feeds_note(import_db)
    assert {
        k: v["status"] for k, v in notes["feeds"].items() if k.startswith("chain_scraper:")
    } == {
        f"chain_scraper:{feed}": "ok"
        for feed in ("kacchi_bhai", "sultans_dine", "mr_baker", "tasty_treat", "north_end")
    }
    assert set(notes["chains"]) == {"kacchi_bhai", "sultans_dine", "mr_baker", "tasty_treat",
                                    "north_end"}  # fmt: skip


def test_a_chains_phone_website_and_hours_stay_on_its_survivor_across_re_imports(
    import_db, tmp_path
):
    """ADR-F02: the OSM node's own tags come back on every import; the chain's still win."""
    osm = osm_variant(
        tmp_path,
        add=(
            {"id": 9401, "lng": 90.45, "lat": 23.80, "name": "Kacchi Bhai",
             "tags": {"phone": "01713-698940", "website": "https://old.example/",
                      "opening_hours": "Mo-Su 10:00-22:00"}},
        ),
    )  # fmt: skip
    branch = ChainStore(
        "gulshan", "Kacchi Bhai Gulshan", area="Gulshan", phone="01713-698940",
        opening_hours="Mo-Su 11:30-23:30",
    )  # fmt: skip
    adapter = chains(tmp_path, FakeChain("kacchi_bhai", [branch]))

    import_sources(import_db, osm=osm, chains=adapter)
    import_sources(import_db, osm=osm, chains=adapter)
    again = import_sources(import_db, osm=osm, chains=adapter)

    tags = places(import_db)["node/9401"]["tags"]
    assert (tags["phone"], tags["website"], tags["opening_hours"]) == (
        "+8801713698940",
        "https://www.kacchibhai.com/",
        "Mo-Su 11:30-23:30",
    )
    assert again["rows_changed"] == 0
