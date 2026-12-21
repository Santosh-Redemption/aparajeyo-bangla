"""S11, sync_menus (v0.8, ADR-F15): approved first-party menus, replayed from recorded pages."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

from food_menu_sync.sync import MenuInput, locate_menus, sync_menus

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

    def handle_request(self, request):
        if request.url.host == KACCHI and request.url.path == "/menu":
            return httpx.Response(
                302, headers={"location": "https://slot.example/"}, request=request
            )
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


def test_one_failing_source_never_stops_the_others(menu_db, tmp_path):
    # No recorded Herfy pages: Herfy fails, Kacchi Bhai is read all the same.
    report = run(menu_db, replay(tmp_path, "kacchi_bhai,herfy"))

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
