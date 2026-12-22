"""S11, sync_menus (v0.8, ADR-F15): approved first-party menus, replayed from recorded pages."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import ClassVar

import httpx
import psycopg
import pytest
import yaml

from food_menu_sync.allowlist import DEFAULT_ALLOWLIST
from food_menu_sync.sync import (
    MenuInput,
    MenuSyncAlert,
    locate_menus,
    run_scheduled_sync,
    sync_menus,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "menus"
RUN_AT = datetime(2026, 12, 21, 20, 0, tzinfo=UTC)


class FixedClock:
    def __init__(self, at: datetime = RUN_AT) -> None:
        self.at = at

    def now(self) -> datetime:
        return self.at


@pytest.fixture
def menu_db(food_db, valkey_db):
    food_db.valkey = valkey_db
    food_db.migrate()
    food_db.seed_geo()
    return food_db


def replay(tmp_path: Path, feeds: str, root: Path = FIXTURES) -> MenuInput:
    source = locate_menus(
        {"FOOD_MENUS_FIXTURES": str(root), "FOOD_MENUS": feeds}, feeds_dir=tmp_path / "feeds"
    )
    assert source is not None
    return source


def run(db, source: MenuInput, clock: FixedClock | None = None):
    return sync_menus(db.conn, source, clock or FixedClock(), valkey=db.valkey)


def test_kacchi_bhai_menu_is_stored_with_provenance(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "kacchi_bhai"))

    assert report.feeds["kacchi_bhai"].status == "ok"
    source = menu_db.conn.execute(
        "SELECT status, scope, prices_may_vary, brand, last_ok_at FROM menu_sources"
        " WHERE id = 'kacchi_bhai'"
    ).fetchone()
    assert source == {
        "status": "ok",
        "scope": "brand",
        "prices_may_vary": True,
        "brand": "Kacchi Bhai",
        "last_ok_at": RUN_AT,
    }
    rows = menu_db.conn.execute(
        "SELECT category, dish_name_en, dish_name_bn, option, servings, price_bdt, source_url,"
        "       observed_at, dish_name_roman IS NOT NULL AS has_roman"
        " FROM menu_items WHERE dish_name_bn = 'বাসমতি কাচ্চি' ORDER BY price_bdt"
    ).fetchall()
    common = {
        "category": "কাচ্চি",
        "dish_name_en": None,
        "dish_name_bn": "বাসমতি কাচ্চি",
        "source_url": "https://www.kacchibhai.com/menu",
        "observed_at": RUN_AT,
        "has_roman": True,
    }
    assert rows == [
        common | {"option": "1 person", "servings": 1, "price_bdt": 330},
        common | {"option": "3 persons", "servings": 3, "price_bdt": 980},
        common | {"option": "5 persons", "servings": 5, "price_bdt": 1630},
    ]
    # The popular tab repeats dishes, sometimes at another price: the tehari comes from its own tab.
    tehari = menu_db.conn.execute(
        "SELECT category, price_bdt FROM menu_items"
        " WHERE dish_name_bn = 'স্পেশাল মাটন তেহারি' AND servings = 1"
    ).fetchall()
    assert tehari == [{"category": "তেহেরি", "price_bdt": 260}]
    runs = menu_db.conn.execute(
        "SELECT status, notes->'feeds'->'kacchi_bhai'->>'status' AS feed FROM menu_sync_runs"
    ).fetchall()
    assert runs == [{"status": "succeeded", "feed": "ok"}]
    assert menu_db.conn.execute("SELECT count(*) AS n FROM sync_runs").fetchone() == {"n": 0}


def add_chain_branch(db, feed: str, branch: str, **place) -> str:
    """A place that conflation built from a chain_scraper branch (ADR-F03 source record)."""
    place_id = db.insert_place(**place)
    db._insert(
        "place_source_records",
        {
            "place_id": place_id,
            "source": "chain_scraper",
            "source_id": f"{feed}:{branch}",
            "license": "first-party-facts",
            "last_seen_at": RUN_AT,
        },
    )
    return place_id


def links(db) -> set[tuple[str, str, str]]:
    rows = db.conn.execute(
        "SELECT place_id::text AS place, menu_source_id, linked_by FROM place_menu_links"
    ).fetchall()
    return {(r["place"], r["menu_source_id"], r["linked_by"]) for r in rows}


def test_a_chain_branch_gets_the_brand_menu(menu_db, tmp_path):
    branch = add_chain_branch(menu_db, "kacchi_bhai", "abc", name_en="Kacchi Bhai Mirpur")
    lookalike = menu_db.insert_place(name_en="Kacchi Bhai", name_norm="kacchi bhai")

    run(menu_db, replay(tmp_path, "kacchi_bhai"))

    assert links(menu_db) == {(branch, "kacchi_bhai", "chain_feed")}
    assert lookalike not in {place for place, _, _ in links(menu_db)}


def epoch(db) -> int:
    return int(db.valkey.get("food:epoch") or 0)


def test_a_changed_menu_bumps_the_epoch_once_and_an_unchanged_one_does_not(menu_db, tmp_path):
    source = replay(tmp_path, "kacchi_bhai")

    first = run(menu_db, source)
    after_first = epoch(menu_db)
    second = run(menu_db, source)

    assert (first.changed, after_first) == (True, 1)
    assert (second.changed, epoch(menu_db)) == (False, 1)


KACCHI = "www.kacchibhai.com"


def variant(tmp_path: Path, name: str, menu: str | None = None, robots: str | None = None) -> Path:
    """A copy of the recorded Kacchi Bhai pages with the menu page or robots.txt replaced."""
    root = tmp_path / name
    site = root / KACCHI
    site.mkdir(parents=True)
    for page in ("menu", "robots.txt"):
        (site / page).write_bytes((FIXTURES / KACCHI / page).read_bytes())
    if menu is not None:
        (site / "menu").write_text(menu, encoding="utf-8")
    if robots is not None:
        (site / "robots.txt").write_text(robots, encoding="utf-8")
    return root


def recorded_menu() -> str:
    return (FIXTURES / KACCHI / "menu").read_text(encoding="utf-8")


def card(name: str, *prices: str) -> str:
    rows = "".join(
        f'<div><img src="https://cdn.test/One%20person.webp"/><h5 class="price">{p}</h5></div>'
        for p in prices
    )
    return f'<div class="kacchibhai---card"><h2>{name}</h2>{rows}</div>'


def menu_page(*cards: str) -> str:
    return (
        '<html><body><div class="w-tabs"><a data-w-tab="Kacchi" class="w-tab-link"><div>কাচ্চি'
        '</div></a><div data-w-tab="Kacchi" class="w-tab-pane">'
        + "".join(cards)
        + "</div></div></body></html>"
    )


def items_state(db) -> list[dict]:
    return db.conn.execute(
        "SELECT menu_source_id, item_key, price_bdt, observed_at, is_active FROM menu_items"
        " ORDER BY menu_source_id, item_key"
    ).fetchall()


def test_duplicate_items_collapse_and_conflicts_are_counted(menu_db, tmp_path):
    # The tehari-with-borhani card renamed: the same dish and options twice in one tab.
    page = recorded_menu().replace("স্পেশাল মাটন তেহারি, বোরহানী", "স্পেশাল মাটন তেহারি")
    root = variant(tmp_path, "dup", menu=page)

    report = run(menu_db, replay(tmp_path, "kacchi_bhai", root))

    assert report.feeds["kacchi_bhai"].conflicts == 3
    tehari = menu_db.conn.execute(
        "SELECT price_bdt FROM menu_items WHERE dish_name_bn = 'স্পেশাল মাটন তেহারি' ORDER BY servings"
    ).fetchall()
    assert [r["price_bdt"] for r in tehari] == [260, 770, 1280]


def test_invalid_items_are_dropped_and_counted(menu_db, tmp_path):
    page = menu_page(
        card("বাসমতি কাচ্চি", "৩৩০/-"),
        card("Test Payment", "১/-"),
        card("", "৯০/-"),
        # Eight more valid dishes keep the page above the 80 % valid-share gate (9 of 11).
        *(card(f"কাবাব {n}", "১২০/-") for n in "১২৩৪৫৬৭৮"),
    )
    root = variant(tmp_path, "invalid", menu=page)

    report = run(menu_db, replay(tmp_path, "kacchi_bhai", root))

    assert (report.feeds["kacchi_bhai"].status, report.feeds["kacchi_bhai"].dropped) == ("ok", 2)
    names = {r["dish_name_en"] for r in menu_db.conn.execute("SELECT dish_name_en FROM menu_items")}
    assert "Test Payment" not in names


class MovedAway(httpx.BaseTransport):
    """The menu page now redirects to another host (a moved or taken-over site)."""

    requested: ClassVar[list[str]] = []  # every host a request was sent to

    def handle_request(self, request):
        if request.url.host == KACCHI and request.url.path == "/menu":
            return httpx.Response(
                302, headers={"location": "https://slot.example/"}, request=request
            )
        MovedAway.requested.append(request.url.host)
        return httpx.Response(200 if request.url.host == "slot.example" else 404, request=request)


FAILURES = {
    "few_items": {"menu": menu_page(card("বাসমতি কাচ্চি", "৩৩০/-", "৯৮০/-", "১৬৩০/-"))},
    "robots_disallow": {"robots": "User-agent: *\nDisallow: /\n"},
    "taken_over": {"menu": "<html><body><h1>Slot gacor deposit 5000</h1></body></html>"},
    "truncated": {"menu": menu_page(*(card(f"কাবাব {n}", "১২০/-") for n in "১২৩৪৫৬"))},
}


@pytest.mark.parametrize("case", [*FAILURES, "redirect"])
def test_a_source_that_fails_keeps_its_last_good_menu(menu_db, tmp_path, case):
    run(menu_db, replay(tmp_path, "kacchi_bhai"))
    good = items_state(menu_db)
    first_ok = menu_db.conn.execute("SELECT last_ok_at FROM menu_sources").fetchone()
    if case == "redirect":
        later = replay(tmp_path, "kacchi_bhai")
        later = MenuInput(later.sources, later.feeds_dir, MovedAway, later.sleep)
    else:
        later = replay(tmp_path, "kacchi_bhai", variant(tmp_path, case, **FAILURES[case]))

    report = run(menu_db, later, FixedClock(datetime(2026, 12, 28, 20, 0, tzinfo=UTC)))

    assert report.feeds["kacchi_bhai"].status == "failed"
    source = menu_db.conn.execute(
        "SELECT status, last_error IS NOT NULL AS has_error, last_ok_at FROM menu_sources"
    ).fetchone()
    assert source == {"status": "failed", "has_error": True} | first_ok
    assert items_state(menu_db) == good
    # The off-host hop is refused before it is sent, not fetched and then judged (review finding).
    assert "slot.example" not in MovedAway.requested


def test_one_failing_source_never_stops_the_others(menu_db, tmp_path):
    # Only Kacchi Bhai's pages are recorded here: Herfy fails, Kacchi Bhai is read all the same.
    report = run(menu_db, replay(tmp_path, "kacchi_bhai,herfy", variant(tmp_path, "kacchi_only")))

    assert report.feeds["herfy"].status == "failed"
    assert report.feeds["kacchi_bhai"].status == "ok"


def test_a_healthy_run_writes_a_snapshot(menu_db, tmp_path):
    source = replay(tmp_path, "kacchi_bhai")

    report = run(menu_db, source)

    snapshot = tmp_path / "feeds" / "kacchi_bhai" / f"{report.run_id:012d}.json"
    saved = json.loads(snapshot.read_text(encoding="utf-8"))
    assert saved["run_id"] == report.run_id
    assert len(saved["menus"]["kacchi_bhai"]) == report.feeds["kacchi_bhai"].items


KABABS = tuple(card(f"কাবাব {n}", "১২০/-") for n in "১২৩৪৫৬")
KACCHI_330 = card("বাসমতি কাচ্চি", "৩৩০/-")


def at(day: int) -> FixedClock:
    return FixedClock(datetime(2026, 12, day, 20, 0, tzinfo=UTC))


def kacchi_row(db) -> dict | None:
    return db.conn.execute(
        "SELECT id, price_bdt, first_seen_at, observed_at, missed_runs, is_active FROM menu_items"
        " WHERE dish_name_bn = 'বাসমতি কাচ্চি'"
    ).fetchone()


def test_a_new_price_updates_the_item_and_its_observed_at(menu_db, tmp_path):
    run(
        menu_db,
        replay(
            tmp_path, "kacchi_bhai", variant(tmp_path, "v1", menu=menu_page(KACCHI_330, *KABABS))
        ),
    )
    before = kacchi_row(menu_db)
    v2 = variant(tmp_path, "v2", menu=menu_page(card("বাসমতি কাচ্চি", "৩৪০/-"), *KABABS))

    run(menu_db, replay(tmp_path, "kacchi_bhai", v2), at(28))

    after = kacchi_row(menu_db)
    assert before is not None
    assert after is not None
    assert (after["id"], after["price_bdt"], after["first_seen_at"]) == (before["id"], 340, RUN_AT)
    assert after["observed_at"] == at(28).at


def test_an_item_missing_from_two_healthy_runs_is_deactivated_and_returns_when_seen(
    menu_db, tmp_path
):
    full = variant(tmp_path, "full", menu=menu_page(KACCHI_330, *KABABS))
    without = variant(tmp_path, "without", menu=menu_page(*KABABS))
    run(menu_db, replay(tmp_path, "kacchi_bhai", full))

    run(menu_db, replay(tmp_path, "kacchi_bhai", without), at(22))
    once = kacchi_row(menu_db)
    run(menu_db, replay(tmp_path, "kacchi_bhai", without), at(23))
    twice = kacchi_row(menu_db)
    run(menu_db, replay(tmp_path, "kacchi_bhai", full), at(24))
    back = kacchi_row(menu_db)

    assert once is not None
    assert twice is not None
    assert back is not None
    assert (once["missed_runs"], once["is_active"]) == (1, True)
    assert (twice["missed_runs"], twice["is_active"]) == (2, False)
    assert (back["missed_runs"], back["is_active"]) == (0, True)


def test_a_failed_run_never_counts_missed_items(menu_db, tmp_path):
    run(
        menu_db,
        replay(
            tmp_path, "kacchi_bhai", variant(tmp_path, "v1", menu=menu_page(KACCHI_330, *KABABS))
        ),
    )
    broken = variant(tmp_path, "broken", **FAILURES["taken_over"])

    report = run(menu_db, replay(tmp_path, "kacchi_bhai", broken), at(22))

    row = kacchi_row(menu_db)
    assert report.feeds["kacchi_bhai"].status == "failed"
    assert row is not None
    assert (row["missed_runs"], row["is_active"]) == (0, True)


def test_a_source_passing_60_days_bumps_the_epoch_once(menu_db, tmp_path):
    run(menu_db, replay(tmp_path, "kacchi_bhai"))
    broken = replay(tmp_path, "kacchi_bhai", variant(tmp_path, "broken", **FAILURES["taken_over"]))
    # The first failure changes the source's status (a change of its own, spec §6.4).
    run(menu_db, broken, FixedClock(datetime(2027, 2, 11, 20, 0, tzinfo=UTC)))
    start = epoch(menu_db)

    still_served = run(menu_db, broken, FixedClock(datetime(2027, 2, 18, 20, 0, tzinfo=UTC)))
    crossed = run(menu_db, broken, FixedClock(datetime(2027, 2, 20, 20, 0, tzinfo=UTC)))
    after_crossing = epoch(menu_db)
    later = run(menu_db, broken, FixedClock(datetime(2027, 2, 27, 20, 0, tzinfo=UTC)))

    assert (still_served.changed, crossed.changed, later.changed) == (False, True, False)
    assert (after_crossing, epoch(menu_db)) == (start + 1, start + 1)


SULTANS = "sultansdinebd.com"
STORE_PAGE = "wp-json__wc__store__v1__products@per_page%3D100%26page%3D{}"


def sultans_variant(tmp_path: Path, name: str, pages: dict[str, object]) -> Path:
    """A copy of the recorded Sultan's Dine Store API pages, with some pages replaced."""
    site = tmp_path / name / SULTANS
    site.mkdir(parents=True)
    for page in (FIXTURES / SULTANS).iterdir():
        (site / page.name).write_bytes(page.read_bytes())
    for page_name, data in pages.items():
        (site / page_name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return tmp_path / name


def recorded_products() -> list[dict]:
    return json.loads((FIXTURES / SULTANS / STORE_PAGE.format(1)).read_text(encoding="utf-8"))


def sultans_items(db) -> list[dict]:
    return db.conn.execute(
        "SELECT category, dish_name_en, option, servings, price_bdt FROM menu_items"
        " WHERE menu_source_id = 'sultans_dine' ORDER BY dish_name_en, price_bdt"
    ).fetchall()


def test_woocommerce_products_and_variations_become_items(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "sultans_dine"))

    outcome = report.feeds["sultans_dine"]
    assert (outcome.status, outcome.dropped) == ("ok", 1)  # "Test Payment" at ৳1
    items = sultans_items(menu_db)
    assert {"category": "Add-on", "dish_name_en": "Beef Chap", "option": None, "servings": None,
            "price_bdt": 249} in items  # fmt: skip
    half = [
        (i["option"], i["price_bdt"])
        for i in items
        if i["dish_name_en"] == "Kacchi (Bashmati) Half"
    ]
    assert half == [
        ("Half", 330),
        ("Borhani, Jorda/Firni", 459),
        ("Chicken Roast, Borhani, Jali Kabab", 599),
        ("Kacchi Half 3 Person", 930),
    ]
    assert {"category": "Chicken Dum Biryani", "dish_name_en": "Chicken Dum Biryani",
            "option": "5 persons, Jali Kabab, Borhani", "servings": 5,
            "price_bdt": 1599} in items  # fmt: skip
    assert "Test Payment" not in {i["dish_name_en"] for i in items}
    stored = menu_db.conn.execute("SELECT menu_items::text AS row FROM menu_items").fetchall()
    assert not [r for r in stored if "Tender beef" in r["row"] or "<p>" in r["row"]]


def test_a_store_in_another_currency_fails_the_source(menu_db, tmp_path):
    products = recorded_products()
    for product in products:
        product["prices"]["currency_code"] = "IDR"
    root = sultans_variant(tmp_path, "idr", {STORE_PAGE.format(1): products})

    report = run(menu_db, replay(tmp_path, "sultans_dine", root))

    assert report.feeds["sultans_dine"].status == "failed"
    assert "IDR" in (report.feeds["sultans_dine"].error or "")
    assert sultans_items(menu_db) == []


def test_the_store_reader_pages_until_an_empty_page(menu_db, tmp_path):
    products = recorded_products()
    root = sultans_variant(
        tmp_path,
        "paged",
        {
            STORE_PAGE.format(1): products[:3],
            STORE_PAGE.format(2): products[3:],
            STORE_PAGE.format(3): [],
        },
    )
    whole = run(menu_db, replay(tmp_path, "sultans_dine")).feeds["sultans_dine"].items

    paged = run(menu_db, replay(tmp_path, "sultans_dine", root)).feeds["sultans_dine"].items

    assert paged == whole > 0


JSONLD_HOST = "www.biryani-ghar.test"


def jsonld_offer(price: str, currency: str = "BDT", name: str | None = None) -> dict:
    offer = {"@type": "Offer", "price": price, "priceCurrency": currency}
    return offer | ({"name": name} if name else {})


def jsonld_item(name: str, *offers: dict) -> dict:
    return {
        "@type": "MenuItem",
        "name": name,
        "description": "Slow-cooked with secret spices.",
        "image": f"https://{JSONLD_HOST}/img/{len(name)}.jpg",
        "offers": list(offers) if len(offers) > 1 else offers[0],
    }


def jsonld_source(tmp_path: Path, page: dict) -> MenuInput:
    """An allowlist of one jsonld_menu source, and its recorded menu page."""
    allowlist = tmp_path / "allowlist.yaml"
    allowlist.write_text(
        json.dumps({
            "version": 1,
            "sources": [{
                "feed": "biryani_ghar",
                "brand": "Biryani Ghar",
                "host": JSONLD_HOST,
                "reader": "jsonld_menu",
                "menu_urls": [f"https://{JSONLD_HOST}/menu"],
                "prices_may_vary": False,
                "reviewed": {"by": "food-owner", "on": "2026-12-21"},
                "link": {"website_hosts": ["biryani-ghar.test"]},
            }],
        }),
        encoding="utf-8",
    )  # fmt: skip
    site = tmp_path / "pages" / JSONLD_HOST
    site.mkdir(parents=True)
    script = json.dumps(page, ensure_ascii=False)
    (site / "menu").write_text(
        f'<html><head><script type="application/ld+json">{script}</script></head>'
        "<body><h1>Menu</h1></body></html>",
        encoding="utf-8",
    )
    source = locate_menus(
        {"FOOD_MENUS_FIXTURES": str(tmp_path / "pages")},
        allowlist=allowlist,
        feeds_dir=tmp_path / "feeds",
    )
    assert source is not None
    return source


def test_a_jsonld_menu_with_bdt_offers_becomes_items(menu_db, tmp_path):
    page = {
        "@context": "https://schema.org",
        "@type": "Restaurant",
        "name": "Biryani Ghar",
        "hasMenu": {
            "@type": "Menu",
            "hasMenuSection": [
                {
                    "@type": "MenuSection",
                    "name": "Biryani",
                    "hasMenuItem": [
                        jsonld_item("Mutton Biryani", jsonld_offer("350")),
                        jsonld_item(
                            "Chicken Biryani",
                            jsonld_offer("250", name="Half"),
                            jsonld_offer("450", name="Full"),
                        ),
                        jsonld_item("Imported Saffron Pulao", jsonld_offer("90000", "IDR")),
                    ],
                },
                {
                    "@type": "MenuSection",
                    "name": "Drinks",
                    "hasMenuItem": [
                        jsonld_item("Borhani", jsonld_offer("80.00")),
                        jsonld_item("Lassi", jsonld_offer("120")),
                        jsonld_item("লাচ্ছি", jsonld_offer("১২০")),
                    ],
                },
            ],
        },
    }

    report = run(menu_db, jsonld_source(tmp_path, page))

    assert (report.feeds["biryani_ghar"].status, report.feeds["biryani_ghar"].dropped) == ("ok", 1)
    rows = menu_db.conn.execute(
        "SELECT category, coalesce(dish_name_en, dish_name_bn) AS name, option, price_bdt"
        " FROM menu_items ORDER BY category, name, price_bdt"
    ).fetchall()
    assert [tuple(r.values()) for r in rows] == [
        ("Biryani", "Chicken Biryani", "Half", 250),
        ("Biryani", "Chicken Biryani", "Full", 450),
        ("Biryani", "Mutton Biryani", None, 350),
        ("Drinks", "Borhani", None, 80),
        ("Drinks", "Lassi", None, 120),
        ("Drinks", "লাচ্ছি", None, 120),
    ]
    stored = menu_db.conn.execute("SELECT menu_items::text AS row FROM menu_items").fetchall()
    assert not [r for r in stored if "secret spices" in r["row"] or "/img/" in r["row"]]


def herfy_items(db, name: str) -> list[tuple]:
    rows = db.conn.execute(
        "SELECT category, option, price_bdt FROM menu_items"
        " WHERE menu_source_id = 'herfy' AND dish_name_en = %s ORDER BY category, price_bdt",
        (name,),
    ).fetchall()
    return [tuple(r.values()) for r in rows]


def test_herfy_burger_combo_lines_become_two_options(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "herfy"))

    assert (report.feeds["herfy"].status, report.feeds["herfy"].dropped) == ("ok", 0)
    assert herfy_items(menu_db, "Big Herfy") == [
        ("Fan Favourite Burgers", "Beef Burger", 399),
        ("Fan Favourite Burgers", "Combo", 598),
    ]
    assert herfy_items(menu_db, "Fried Chicken") == [
        ("Chicken Items", "1 PC", 169),
        ("Chicken Items", "2 PCS", 319),
        ("Chicken Items", "4 PCS", 599),
    ]


def test_herfy_categories_come_from_its_menu_index(menu_db, tmp_path):
    run(menu_db, replay(tmp_path, "herfy"))

    categories = {
        r["category"]
        for r in menu_db.conn.execute("SELECT DISTINCT category FROM menu_items").fetchall()
    }
    assert categories == {
        "Fan Favourite Burgers", "Signature Burgers", "Supreme Burgers", "Meat Lovers",
        "Kiddie Meals", "Wraps", "Sides", "Salad", "Chicken Items", "Ice Cream", "Premium Shakes",
        "Mocktails", "Drinks", "Meals", "Coffee",
    }  # fmt: skip
    # A subtitle that only repeats the section's name is not an option.
    assert herfy_items(menu_db, "Value Meal") == [("Meals", None, 439)]
    assert herfy_items(menu_db, "Chicken Nuggets") == [
        ("Chicken Items", "6 PCS", 229),
        ("Chicken Items", "12 PCS", 429),
        ("Kiddie Meals", None, 459),
    ]


def kiva_items(db, menu_id: str) -> list[dict]:
    return db.conn.execute(
        "SELECT category, dish_name_en, option, price_bdt FROM menu_items"
        " WHERE menu_source_id = %s",
        (menu_id,),
    ).fetchall()


def test_kiva_han_has_one_menu_per_outlet(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "kiva_han"))

    assert report.feeds["kiva_han"].status == "ok"
    sources = menu_db.conn.execute(
        "SELECT id, scope, outlet_label FROM menu_sources ORDER BY id"
    ).fetchall()
    assert [tuple(s.values()) for s in sources] == [
        ("kiva_han:gulshan_1", "outlet", "Gulshan-1"),
        ("kiva_han:sylhet", "outlet", "Sylhet"),
    ]
    gulshan, sylhet = (
        kiva_items(menu_db, "kiva_han:gulshan_1"),
        kiva_items(menu_db, "kiva_han:sylhet"),
    )
    espresso = {
        "category": "Coffee",
        "dish_name_en": "Espresso",
        "option": "Regular",
        "price_bdt": 190,
    }
    assert espresso in gulshan
    assert espresso in sylhet
    assert ("French Fries", "R: 150g") in {(i["dish_name_en"], i["option"]) for i in gulshan}
    assert 0 < len(sylhet) < len(gulshan)


GULSHAN_UPAZILA, SYLHET, CHATTOGRAM = "BD30262500", "BD6091", "BD2015"


def seed_kiva_geo(db) -> None:
    square = "POLYGON((91 22, 92 22, 92 23, 91 23, 91 22))"
    for code in (SYLHET, CHATTOGRAM):
        db.conn.execute(
            "INSERT INTO geo_districts (id, name_en, name_bn, geom)"
            " VALUES (%s, %s, '', ST_GeomFromText(%s, 4326))",
            (code, code, square),
        )
    db.conn.execute(
        "INSERT INTO geo_upazilas (id, district_id, name_en, name_bn, geom)"
        " VALUES (%s, 'BD3026', 'Dhaka North', '', ST_GeomFromText(%s, 4326))",
        (GULSHAN_UPAZILA, square),
    )


def kiva_place(db, name: str, district: str, upazila: str | None = None, **tags: str) -> str:
    return db.insert_place(
        name_en=name,
        name_norm=name.lower(),
        district_id=district,
        upazila_id=upazila,
        tags=json.dumps({"website": "https://www.kivahancafe.com/"} | tags),
    )


def test_an_outlet_menu_links_only_places_in_its_area(menu_db, tmp_path):
    seed_kiva_geo(menu_db)
    gulshan = kiva_place(
        menu_db, "Kiva Han", "BD3026", GULSHAN_UPAZILA, **{"addr:suburb": "Gulshan 1"}
    )
    kiva_place(menu_db, "Kiva Han Banani", "BD3026", GULSHAN_UPAZILA)
    sylhet = kiva_place(menu_db, "Kiva Han", SYLHET)
    kiva_place(menu_db, "Kiva Han", CHATTOGRAM)

    run(menu_db, replay(tmp_path, "kiva_han"))

    assert links(menu_db) == {
        (gulshan, "kiva_han:gulshan_1", "website_hosts"),
        (sylhet, "kiva_han:sylhet", "website_hosts"),
    }


def test_an_outlet_area_word_in_the_osm_house_number_links_the_place(menu_db, tmp_path):
    # Production 3769c421-...: the OSM survivor of a merge, its area only in addr:housenumber.
    seed_kiva_geo(menu_db)
    gulshan = kiva_place(
        menu_db, "Kiva Han", "BD3026", GULSHAN_UPAZILA,
        **{
            "amenity": "cafe",
            "website": "https://kivahancafe.com/",
            "addr:city": "Dhaka",
            "addr:street": "Road - 23",
            "addr:postcode": "1212",
            "addr:housenumber": "House - 1/A (1st Floor), Gulshan-1",
        },
    )  # fmt: skip
    kiva_place(menu_db, "KIVA HAN Baily Road", "BD3026", GULSHAN_UPAZILA)
    kiva_place(menu_db, "KIVA HAN Expresso at British Council", "BD3026", GULSHAN_UPAZILA)

    run(menu_db, replay(tmp_path, "kiva_han"))

    assert links(menu_db) == {(gulshan, "kiva_han:gulshan_1", "website_hosts")}


def herfy_place(db, website: str = "http://www.herfybd.com/", **place) -> str:
    return db.insert_place(
        name_en="Herfy", name_norm="herfy", tags=json.dumps({"website": website}), **place
    )


def test_a_place_whose_website_host_matches_gets_the_menu(menu_db, tmp_path):
    herfy = herfy_place(menu_db)
    contact = menu_db.insert_place(
        name_en="Herfy Gulshan",
        tags=json.dumps({"contact:website": "https://HERFYBD.com./menu.ashx"}),
    )
    menu_db.insert_place(name_en="Herfy", name_norm="herfy")  # the name alone links nothing

    run(menu_db, replay(tmp_path, "herfy"))

    assert links(menu_db) == {
        (herfy, "herfy", "website_hosts"),
        (contact, "herfy", "website_hosts"),
    }


def test_brand_wikidata_links_a_place(menu_db, tmp_path):
    rule = "      website_hosts: [herfybd.com, herfy.com]\n"
    shipped = DEFAULT_ALLOWLIST.read_text(encoding="utf-8")
    assert shipped.count(rule) == 1
    allowlist = tmp_path / "allowlist.yaml"
    allowlist.write_text(
        shipped.replace(rule, rule + "      brand_wikidata: [Q5738371]\n"), encoding="utf-8"
    )
    branded = menu_db.insert_place(name_en="Herfy", tags=json.dumps({"brand:wikidata": "Q5738371"}))
    menu_db.insert_place(name_en="Other", tags=json.dumps({"brand:wikidata": "Q1"}))
    source = locate_menus(
        {"FOOD_MENUS_FIXTURES": str(FIXTURES), "FOOD_MENUS": "herfy"},
        allowlist=allowlist,
        feeds_dir=tmp_path / "feeds",
    )
    assert source is not None

    run(menu_db, source)

    assert links(menu_db) == {(branded, "herfy", "brand_wikidata")}


def test_merged_hidden_or_inactive_places_are_never_linked_and_stale_links_go(menu_db, tmp_path):
    survivor = herfy_place(menu_db)
    herfy_place(menu_db, merged_into=survivor, is_active=False)
    herfy_place(menu_db, is_hidden=True)
    herfy_place(menu_db, is_active=False)
    moved = herfy_place(menu_db)
    source = replay(tmp_path, "herfy")
    run(menu_db, source)
    first = links(menu_db)

    menu_db.conn.execute(
        "UPDATE places SET tags = %s WHERE id = %s",
        (json.dumps({"website": "https://burger.example/"}), moved),
    )
    run(menu_db, source, at(28))

    assert first == {(survivor, "herfy", "website_hosts"), (moved, "herfy", "website_hosts")}
    assert links(menu_db) == {(survivor, "herfy", "website_hosts")}


def test_food_menu_sync_cli_is_a_no_op_without_input(menu_db, monkeypatch, capsys):
    from food_menu_sync.sync import main

    for name in ("FOOD_MENUS_FIXTURES", "FOOD_MENUS_LIVE", "FOOD_MENUS"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("DATABASE_URL", menu_db.url)
    monkeypatch.setattr("food_menu_sync.sync.load_env_files", lambda: None)

    main()

    assert json.loads(capsys.readouterr().out) == {"skipped": "no menu input"}
    assert menu_db.conn.execute("SELECT count(*) AS n FROM menu_sync_runs").fetchone() == {"n": 0}


def test_items_keep_their_page_order(menu_db, tmp_path):
    run(menu_db, replay(tmp_path, "kacchi_bhai"))

    rows = menu_db.conn.execute(
        "SELECT category, dish_name_bn, price_bdt, position FROM menu_items ORDER BY position"
    ).fetchall()
    assert [r["position"] for r in rows] == list(range(len(rows)))
    assert (rows[0]["dish_name_bn"], rows[0]["price_bdt"]) == ("বাসমতি কাচ্চি", 330)
    categories = list(dict.fromkeys(r["category"] for r in rows))
    assert categories == ["কাচ্চি", "তেহেরি"]


def test_a_source_links_its_menu_page_not_its_data_url(menu_db, tmp_path):
    run(menu_db, replay(tmp_path, "sultans_dine"))

    (source,) = menu_db.conn.execute("SELECT menu_url FROM menu_sources").fetchall()
    assert source == {"menu_url": "https://sultansdinebd.com/menu/"}


def allowlist_without(tmp_path: Path, feed: str) -> Path:
    """The real allowlist with one source removed, as a reviewed edit would leave it."""
    document = yaml.safe_load(DEFAULT_ALLOWLIST.read_text(encoding="utf-8"))
    document["sources"] = [s for s in document["sources"] if s["feed"] != feed]
    path = tmp_path / "allowlist.yaml"
    path.write_text(yaml.safe_dump(document, allow_unicode=True), encoding="utf-8")
    return path


def source_status(db, menu_id: str) -> str:
    query = "SELECT status FROM menu_sources WHERE id = %s"
    return db.conn.execute(query, (menu_id,)).fetchone()["status"]


def test_a_source_removed_from_the_allowlist_is_retired_at_once(menu_db, tmp_path):
    add_chain_branch(menu_db, "kacchi_bhai", "abc", name_en="Kacchi Bhai Mirpur")
    run(menu_db, replay(tmp_path, "kacchi_bhai"))
    before = epoch(menu_db)
    removed = locate_menus(
        {"FOOD_MENUS_FIXTURES": str(FIXTURES), "FOOD_MENUS": "herfy"},
        allowlist=allowlist_without(tmp_path, "kacchi_bhai"),
        feeds_dir=tmp_path / "feeds",
    )

    report = run(menu_db, removed)

    assert source_status(menu_db, "kacchi_bhai") == "retired"
    assert links(menu_db) == set()
    assert (report.changed, epoch(menu_db)) == (True, before + 1)


def test_a_run_limited_to_some_feeds_retires_nothing_still_approved(menu_db, tmp_path):
    run(menu_db, replay(tmp_path, "kacchi_bhai"))

    run(menu_db, replay(tmp_path, "herfy"))

    assert source_status(menu_db, "kacchi_bhai") == "ok"


def test_a_source_failing_three_runs_in_a_row_raises_an_alert(menu_db, tmp_path, caplog):
    run(menu_db, replay(tmp_path, "kacchi_bhai"))
    moved = variant(tmp_path, "gone", menu="<html><body></body></html>")
    broken = replay(tmp_path, "kacchi_bhai", moved)

    first, second = run(menu_db, broken, at(7)), run(menu_db, broken, at(14))
    caplog.clear()
    third = run(menu_db, broken, at(21))

    assert (first.alerts, second.alerts) == ((), ())
    assert third.alerts == ("menu source kacchi_bhai failed in its last 3 runs",)
    assert [r.levelname for r in caplog.records if "menu_sync_alert" in r.getMessage()] == ["ERROR"]


@pytest.mark.parametrize("env", [{}, {"FOOD_MENUS_LIVE": "0"}])
def test_a_scheduled_run_without_menu_input_fails_loudly(env, caplog):
    with pytest.raises(MenuSyncAlert, match="FOOD_MENUS_LIVE"):
        run_scheduled_sync(env)

    assert [r.levelname for r in caplog.records if "menu_sync_alert" in r.getMessage()] == ["ERROR"]


def test_a_scheduled_run_fails_after_committing_when_a_source_keeps_failing(
    menu_db, tmp_path, valkey_url
):
    moved = variant(tmp_path, "gone", menu="<html><body></body></html>")
    env = {
        "FOOD_MENUS_FIXTURES": str(moved),
        "FOOD_MENUS": "kacchi_bhai",
        "DATABASE_URL": menu_db.url,
        "VALKEY_URL": valkey_url,
    }
    run_scheduled_sync(env)
    run_scheduled_sync(env)

    with pytest.raises(MenuSyncAlert, match="kacchi_bhai failed"):
        run_scheduled_sync(env)

    runs = menu_db.conn.execute(
        "SELECT count(*) AS n FROM menu_sync_runs WHERE status = 'succeeded'"
    ).fetchone()
    assert runs == {"n": 3}


# --- Wave 1 (2026-12-22): sources added to the allowlist ---


def source_items(db, menu_id: str) -> list[tuple]:
    rows = db.conn.execute(
        "SELECT category, coalesce(dish_name_en, dish_name_bn) AS name, option, price_bdt"
        " FROM menu_items WHERE menu_source_id = %s ORDER BY name, price_bdt",
        (menu_id,),
    ).fetchall()
    return [tuple(r.values()) for r in rows]


def test_dosa_express_store_api_gives_options_in_whole_taka(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "dosa_express"))

    outcome = report.feeds["dosa_express"]
    assert outcome.status == "ok"
    # Each ice cream has a "Choose Weight" placeholder variation priced 0: dropped, counted.
    assert outcome.dropped == 9
    biryani = [r for r in source_items(menu_db, "dosa_express") if "Chettinad Chicken" in r[1]]
    assert [(r[2], r[3]) for r in biryani] == [("Small Handi", 525), ("Large Handi", 745)]


def test_khazana_mithai_store_api_gives_sweets(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "khazana_mithai"))

    assert (report.feeds["khazana_mithai"].status, report.feeds["khazana_mithai"].items) == (
        "ok",
        78,
    )
    assert ("Fresh Sweets", "Sugar Free Rosogolla", None, 900) in source_items(
        menu_db, "khazana_mithai"
    )


def test_food_garden_bangla_menu_with_portions(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "food_garden"))

    assert (report.feeds["food_garden"].status, report.feeds["food_garden"].dropped) == ("ok", 0)
    rows = source_items(menu_db, "food_garden")
    assert (None, "বাটার নান", "1 পিস", 60) in rows
    assert [(r[2], r[3]) for r in rows if r[1] == "কাঁকড়া মাসালা"] == [
        ("1 পিস ছোট", 250),
        ("1 পিস বড়", 350),
    ]
    stored = menu_db.conn.execute(
        "SELECT dish_name_bn IS NOT NULL AND dish_name_en IS NULL AS bangla_only"
        " FROM menu_items WHERE menu_source_id = 'food_garden' LIMIT 1"
    ).fetchone()
    assert stored == {"bangla_only": True}


def test_wave_one_brands_link_only_their_own_website_hosts(menu_db, tmp_path):
    dosa = menu_db.insert_place(
        name_en="Dosa Express", tags=json.dumps({"website": "https://dosaexpressbd.com/"})
    )
    khazana = menu_db.insert_place(
        name_en="Khazana Mithai", tags=json.dumps({"website": "http://www.khazanamithai.com"})
    )
    garden = menu_db.insert_place(
        name_en="Food Garden", tags=json.dumps({"website": "http://foodgardencafe.com/"})
    )
    menu_db.insert_place(name_en="Dosa Express", name_norm="dosa express")  # a name links nothing
    menu_db.insert_place(
        name_en="Dosa Express Fan Page",
        tags=json.dumps({"website": "https://dosaexpressbd.com.example.test/"}),
    )

    run(menu_db, replay(tmp_path, "dosa_express,khazana_mithai,food_garden"))

    assert links(menu_db) == {
        (dosa, "dosa_express", "website_hosts"),
        (khazana, "khazana_mithai", "website_hosts"),
        (garden, "food_garden", "website_hosts"),
    }


def test_a_herfy_branch_tagged_with_the_brand_domain_gets_the_menu(menu_db, tmp_path):
    branch = herfy_place(menu_db, website="http://www.herfy.com/")

    run(menu_db, replay(tmp_path, "herfy"))

    assert links(menu_db) == {(branch, "herfy", "website_hosts")}


# --- Wave 2 (2026-12-22) ---


def test_alfresco_sections_and_size_options(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "alfresco"))

    assert (report.feeds["alfresco"].status, report.feeds["alfresco"].dropped) == ("ok", 0)
    rows = source_items(menu_db, "alfresco")
    assert ("Shawarma", "Chicken Wrap", None, 230) in rows
    assert [(r[2], r[3]) for r in rows if r[1] == "Pizza Margherita"] == [
        ("S", 290),
        ("M", 410),
        ("L", 520),
    ]
    # "1,200": the thousands separator is dropped; a whole cake keeps its four-figure price.
    assert ("Family & Friends Platters", "FNF Platter 1", "3 Person", 1200) in rows
    assert ("Custom Cakes", "Biscoff Cheesecake", None, 3500) in rows
    # The same dish in two sections stays two items (a slice and a whole cake).
    assert {r[0] for r in rows if r[1] == "Oreo Cheesecake"} == {"Desserts", "Custom Cakes"}


def test_bread_and_beyond_category_pages_and_their_next_pages(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "bread_and_beyond"))

    assert (report.feeds["bread_and_beyond"].status, report.feeds["bread_and_beyond"].items) == (
        "ok",
        80,
    )
    rows = source_items(menu_db, "bread_and_beyond")
    assert ("Bread", "Milk Bread", None, 160) in rows
    assert ("Tart & Muffin", "Lemon Tart 75gm", None, 155) in rows
    # Only on the second page of Savory.
    assert ("Savory", "Pixza 75gm", None, 130) in rows
    # A struck-through old price is never read: the current price is.
    assert [r[3] for r in rows if r[1] == "Jumbo Medjool Dates 500gm"] == [1125]


def test_store_variations_that_differ_only_in_extras_at_one_price_are_one_item(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "cafe_zotpot"))

    assert report.feeds["cafe_zotpot"].status == "ok"
    rows = source_items(menu_db, "cafe_zotpot")
    # "With, Cheese", "Without, Cucumber", "Extra, BBQ Sauce": all ৳149, so one item.
    assert [(r[2], r[3]) for r in rows if r[1] == "BBQ Burger"] == [(None, 149)]
    # Sizes at different prices stay options.
    cakes = {(r[2], r[3]) for r in rows if r[1] == "Black Forest Cake"}
    assert ("1 Pound", 600) in cakes
    assert len(cakes) > 1


def test_a_jsonld_offer_named_like_its_dish_is_no_option(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "cafelytics"))

    assert (report.feeds["cafelytics"].status, report.feeds["cafelytics"].items) == ("ok", 77)
    rows = source_items(menu_db, "cafelytics")
    assert ("Refreshers", "Virgin Mojito", None, 390) in rows
    assert [(r[2], r[3]) for r in rows if r[1] == "Espresso"] == [("Regular", 190), ("Large", 240)]


def test_sea_shell_cuisine_tabs_and_small_large_prices(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "sea_shell"))

    assert (report.feeds["sea_shell"].status, report.feeds["sea_shell"].dropped) == ("ok", 0)
    rows = source_items(menu_db, "sea_shell")
    assert ("Chinese: Chicken", "Chicken Manchurian", None, 730) in rows
    assert [(r[2], r[3]) for r in rows if r[0] == "Chinese: Prawn"] == [
        ("Small", 850),
        ("Large", 1100),
    ]
    # The "Chef's Pick" strip repeats dishes of the lists below it: never read twice.
    assert report.feeds["sea_shell"].conflicts == 0


def test_bao_dhaka_gulshan_menu_is_its_outlets_and_links_only_gulshan(menu_db, tmp_path):
    seed_kiva_geo(menu_db)
    site = {"website": "https://www.baodhaka.com/"}
    gulshan = menu_db.insert_place(
        name_en="Bao Dhaka", name_norm="bao dhaka", district_id="BD3026",
        upazila_id=GULSHAN_UPAZILA, tags=json.dumps(site | {"addr:full": "Gulshan 1 Circle"}),
    )  # fmt: skip
    menu_db.insert_place(
        name_en="Bao Dhaka Banani", name_norm="bao dhaka banani", district_id="BD3026",
        upazila_id=GULSHAN_UPAZILA, tags=json.dumps(site),
    )  # fmt: skip

    report = run(menu_db, replay(tmp_path, "bao_dhaka"))

    assert (report.feeds["bao_dhaka"].status, report.feeds["bao_dhaka"].dropped) == ("ok", 0)
    rows = source_items(menu_db, "bao_dhaka:gulshan_1")
    assert ("APPETIZERS", "CHILI GARLIC MUSHROOM", None, 265) in rows
    # "৳510 | ৳565 (Set)", the first price labelled by the name's own "Single".
    assert [(r[2], r[3]) for r in rows if r[1] == "PHILLY STEAK BAO"] == [
        ("Single", 510),
        ("Set", 565),
    ]
    assert [(r[2], r[3]) for r in rows if r[1] == "NAGA ROJO BAO"] == [(None, 400), ("Set", 440)]
    assert links(menu_db) == {(gulshan, "bao_dhaka:gulshan_1", "website_hosts")}


WAVE_TWO_SITES = {
    "alfresco": "https://alfrescobd.com/",
    "bread_and_beyond": "http://breadandbeyondbd.com",
    "cafe_zotpot": "https://cafezotpot.com/menu",
    "cafelytics": "https://cafelyticscoffee.com/",
    "sea_shell": "https://seashelldining.com/",
    "sargaam": "https://sargaamrestaurant.com/menu.html",
}


def test_wave_two_brands_link_only_their_own_website_hosts(menu_db, tmp_path):
    placed = {
        feed: menu_db.insert_place(name_en=feed, tags=json.dumps({"website": site}))
        for feed, site in WAVE_TWO_SITES.items()
    }
    # Names alone, a directory listing, and a lookalike domain link nothing.
    menu_db.insert_place(name_en="Alfresco Banani", name_norm="alfresco banani")
    menu_db.insert_place(
        name_en="Alfresco Gulshan",
        tags=json.dumps({"website": "https://findlocality.com/alfresco"}),
    )
    menu_db.insert_place(
        name_en="Sea Shell Fan", tags=json.dumps({"website": "https://seashelldining.com.example/"})
    )

    run(menu_db, replay(tmp_path, ",".join(WAVE_TWO_SITES)))

    assert links(menu_db) == {(placed[f], f, "website_hosts") for f in WAVE_TWO_SITES}


def test_sargaam_menu_table_rows_with_paisa_prices(menu_db, tmp_path):
    report = run(menu_db, replay(tmp_path, "sargaam"))

    assert (report.feeds["sargaam"].status, report.feeds["sargaam"].dropped) == ("ok", 0)
    rows = source_items(menu_db, "sargaam")
    # "৳145.00": whole taka; the "Special Request" box of each row is not a dish.
    assert (None, "Wonthon (6 Pcs)", None, 145) in rows
    assert not [r for r in rows if r[1] == "Special Request"]


class _CountingCursor(psycopg.Cursor):  # type: ignore[type-arg]
    """Counts the statements a cursor sends: each execute or executemany is one round trip."""

    calls = 0

    def execute(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        _CountingCursor.calls += 1
        return super().execute(*args, **kwargs)

    def executemany(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        _CountingCursor.calls += 1
        return super().executemany(*args, **kwargs)


def test_a_run_s_round_trips_grow_with_its_menus_not_its_items(menu_db, tmp_path, caplog):
    """A pooler over a slow link drops a write transaction that sends one statement per item
    (about 1,300 for Wave 1+2): the run's statements must not grow with its items."""
    source = replay(tmp_path, "")
    menus = {
        m for s in source.sources for m in ([f"{s.feed}:{o.key}" for o in s.outlets] or [s.feed])
    }
    menu_db.conn.cursor_factory = _CountingCursor
    _CountingCursor.calls = 0

    with caplog.at_level("INFO", logger="food_menu_sync.sync"):
        report = run(menu_db, source)

    items = sum(o.items for o in report.feeds.values())
    assert items > 1000
    # A few statements per menu (its source row, misses, items, gate) and a few per run.
    assert _CountingCursor.calls <= 5 * len(menus) + 20
    written = [r.getMessage() for r in caplog.records if r.getMessage().startswith("menu write")]
    assert any("kiva_han" in m and f"{report.feeds['kiva_han'].items} items" in m for m in written)
