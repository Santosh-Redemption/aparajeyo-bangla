"""v0.6 B-6: each chain adapter on its recorded pages (fetched 2026-12-14, trimmed to the branch
markup). Facts only, and never a coordinate: every chosen site locates branches through Google."""

from pathlib import Path

import pytest

from food_poi_import.chain_feasibility import assess
from food_poi_import.chain_scraper import ChainStore, FixtureTransport, PoliteClient, branch_key
from food_poi_import.chains import ADAPTERS
from food_poi_import.chains.kacchi_bhai import KacchiBhai
from food_poi_import.chains.mr_baker import MrBaker
from food_poi_import.chains.north_end import NorthEnd
from food_poi_import.chains.sultans_dine import SultansDine
from food_poi_import.chains.tasty_treat import TastyTreat

PAGES = Path(__file__).resolve().parents[1] / "fixtures" / "chains"


def fetch(adapter) -> list[ChainStore]:
    client = PoliteClient(FixtureTransport(PAGES), sleep=lambda _s: None)
    try:
        return adapter.fetch(client)
    finally:
        client.close()


def test_kacchi_bhai_reads_each_branchs_own_phone_and_its_english_area():
    stores = {s.area: s for s in fetch(KacchiBhai())}

    assert set(stores) == {"Banasree", "Mirpur 10", "Gulshan", "Dhanmondi", "Bogura"}
    assert stores["Gulshan"] == ChainStore(
        branch_id=branch_key("গুলশান"),
        name="Kacchi Bhai Gulshan",
        name_bn="কাচ্চি ভাই গুলশান",
        area="Gulshan",
        area_bn="গুলশান",
        phone="01713-698940",
    )


def test_mr_baker_reads_each_outlets_id_address_and_phone():
    stores = fetch(MrBaker())

    assert [s.branch_id for s in stores] == ["1", "2", "3", "4"]
    assert stores[0] == ChainStore(
        branch_id="1",
        name="Mr. Baker Joshimuddin",
        area="Joshimuddin",
        address="Sector-3, Road-2, H-6, Joshimuddin Road, Uttara",
        phone="01955-578845",
    )


def test_tasty_treat_reads_its_outlet_cards_but_not_their_google_map_points():
    stores = {s.branch_id: s for s in fetch(TastyTreat())}

    assert set(stores) == {"166", "872", "53", "12"}
    assert stores["53"] == ChainStore(
        branch_id="53",
        name="Tasty Treat Bagerhat Sadar Bagerhat",
        area="Bagerhat Sadar",
        city="Bagerhat",
        address="K. Ali Road, Bagerhat Sadar, Bagerhat., Bagerhat, 9300",
        phone="01313071632",
    )


def test_north_end_reads_each_cafes_building_and_area_but_not_its_tagline():
    stores = fetch(NorthEnd())

    assert stores[0] == ChainStore(
        branch_id="01075986-4338-4852-9126-420cd1c51bab",
        name="North End Coffee Dhanmondi 27",
        area="Dhanmondi 27",
        address="Concord Lily Heights, Dhanmondi 27",
    )
    assert len(stores) == 4


def test_sultans_dine_names_each_branch_by_its_area_with_the_shared_hotline():
    stores = fetch(SultansDine())

    assert [s.area for s in stores] == ["Dhanmondi", "Gulshan", "Bashundhara", "Bailey Road"]
    assert {s.phone for s in stores} == {"09610916250"}


@pytest.mark.parametrize("adapter", ADAPTERS, ids=lambda a: a.feed)
def test_no_adapter_returns_a_coordinate(adapter):
    stores = fetch(adapter)

    assert stores
    assert all(s.lng is None and s.lat is None for s in stores)


def test_the_feasibility_check_tells_a_parked_domain_and_google_only_coordinates_apart():
    parked = '<html><script>window.onload=function(){window.location.href="/lander"}</script>'
    tasty = (PAGES / "tastytreatbd.com" / "our-outlets").read_text(encoding="utf-8")

    assert assess(parked) == ("parked or for sale", "none")
    assert assess((PAGES / "google_embed.html").read_text(encoding="utf-8"))[1].startswith(
        "Google only"
    )
    assert assess(tasty) == (
        "HTML",
        "Google only (1 map link(s)/embed(s)); 4 data-lat point(s) for a Google Maps locator",
    )
