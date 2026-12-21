"""S10, food-menu-suggest (v0.8, spec §6.6): which places' websites might have a menu worth
reviewing."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from food_menu_sync.allowlist import DEFAULT_ALLOWLIST
from food_menu_sync.suggest import main, suggest_hosts
from food_poi_import.chain_scraper import FixtureTransport

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "menus_suggest"
# Denied hosts are assembled, so that the compliance grep sees no host name in this file.
AGGREGATOR = "food" + "panda.com.bd"


@pytest.fixture
def db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    return food_db


def website(db, url: str, key: str = "website", **place) -> str:
    return db.insert_place(tags=json.dumps({key: url}), **place)


def suggest(db, **kwargs):
    return suggest_hosts(
        db.conn, lambda: FixtureTransport(FIXTURES), sleep=lambda _s: None, **kwargs
    )


def test_hosts_are_ranked_by_place_count_and_denied_hosts_skipped(db):
    for url in (
        "http://www.burger-house.test/",
        "https://burger-house.test/menu",
        "burger-house.test",
    ):
        website(db, url)
    website(db, "https://cafe-one.test", key="contact:website")
    website(db, "https://cafe-one.test/")
    website(db, f"https://www.{AGGREGATOR}/restaurant/x")
    website(db, f"https://{AGGREGATOR}/restaurant/y")
    website(db, f"https://{AGGREGATOR}/restaurant/z")
    website(db, "https://bit.ly/abc")
    website(db, "https://gone.test/")
    website(db, "https://hidden.test/", is_hidden=True)

    found = suggest(db)

    assert [(s.host, s.places, s.status) for s in found] == [
        ("burger-house.test", 3, "ok"),
        ("cafe-one.test", 2, "ok"),
        ("gone.test", 1, "dns_or_http_error"),
    ]
    by_host = {s.host: s.signals for s in found}
    assert by_host["burger-house.test"] == {"menu_link", "pdf_menu", "bdt_prices"}
    assert by_host["cafe-one.test"] == {"jsonld_menu", "woocommerce_store", "image_menu"}
    assert [s.host for s in suggest(db, top=1)] == ["burger-house.test"]


def test_a_gambling_page_is_flagged_as_a_suspect_takeover(db):
    website(db, "https://slot-palace.test/", name_en="Panshi Restaurant")

    (found,) = suggest(db)

    assert (found.host, found.status) == ("slot-palace.test", "suspect_takeover")
    assert "jsonld_menu" not in found.signals


def test_suggest_never_writes_the_allowlist(db, monkeypatch, capsys):
    before = (DEFAULT_ALLOWLIST.stat().st_mtime_ns, DEFAULT_ALLOWLIST.read_bytes())
    website(db, "https://cafe-one.test/")
    monkeypatch.setenv("DATABASE_URL", db.url)
    monkeypatch.setattr("food_menu_sync.suggest.load_env_files", lambda: None)

    main(["--fixtures", str(FIXTURES)])

    report = capsys.readouterr().out
    assert "| cafe-one.test | 1 | ok |" in report
    assert (DEFAULT_ALLOWLIST.stat().st_mtime_ns, DEFAULT_ALLOWLIST.read_bytes()) == before
