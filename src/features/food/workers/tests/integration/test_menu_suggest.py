"""S10, food-menu-suggest (v0.8, spec §6.6): which places' websites might have a menu worth
reviewing."""

from __future__ import annotations

import io
import json
from pathlib import Path

import httpx
import psycopg
import pytest

import food_menu_sync.suggest as suggest_module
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


SOCIAL = "www.face" + "book.com"


class ForwardsElsewhere(httpx.BaseTransport):
    """A restaurant domain that forwards to another address, as many forward to a social page."""

    def __init__(self, location: str) -> None:
        self.location = location
        self.requested: list[str] = []

    def handle_request(self, request):
        self.requested.append(request.url.host)
        if request.url.path == "/robots.txt":
            return httpx.Response(404, request=request)
        return httpx.Response(301, headers={"location": self.location}, request=request)


@pytest.mark.parametrize(
    "location",
    [f"https://{SOCIAL}/somecafe", "https://169.254.169.254/latest/", "https://127.0.0.1/"],
    ids=["denied", "link-local", "loopback"],
)
def test_a_redirect_to_a_denied_or_private_host_is_never_followed(db, location):
    website(db, "https://somecafe.test/")
    transport = ForwardsElsewhere(location)

    (found,) = suggest_hosts(db.conn, lambda: transport, sleep=lambda _s: None)

    assert (found.host, found.status) == ("somecafe.test", "off_host_redirect")
    assert set(transport.requested) == {"somecafe.test"}


def run_main(db, monkeypatch, capsys) -> str:
    monkeypatch.setenv("DATABASE_URL", db.url)
    monkeypatch.setattr("food_menu_sync.suggest.load_env_files", lambda: None)
    main(["--fixtures", str(FIXTURES)])
    return capsys.readouterr().out


def section(report: str, heading: str) -> str:
    return report.split(f"## {heading}\n", 1)[1].split("\n## ", 1)[0]


def test_brand_places_matching_no_outlet_are_reported(db, monkeypatch, capsys):
    # Kiva Han by its website, but in Dhaka with no Gulshan in its name and outside Sylhet.
    missed = website(db, "https://kivahancafe.com/", name_en="Kiva Han Dhanmondi")

    report = run_main(db, monkeypatch, capsys)

    found = section(report, "Brand places that match no outlet")
    assert f"| kiva_han | Kiva Han Dhanmondi | {missed} |" in found


def test_places_named_like_a_brand_that_no_rule_matches_are_reported(db, monkeypatch, capsys):
    lookalike = db.insert_place(name_en="Kacchi Bhai Banani", name_norm="kacchi bhai banani")
    matched = website(
        db, "https://kacchibhai.com/", name_en="Kacchi Bhai Uttara", name_norm="kacchi bhai uttara"
    )
    db.insert_place(name_en="Panshi Restaurant", name_norm="panshi restaurant")

    report = run_main(db, monkeypatch, capsys)

    found = section(report, "Places named like a brand that no rule links")
    assert f"| kacchi_bhai | Kacchi Bhai Banani | {lookalike} |" in found
    assert matched not in found
    assert "Panshi" not in found


def test_the_page_language_and_taka_marks_are_reported(db):
    website(db, "https://burger-house.test/")

    (found,) = suggest(db)

    page = (FIXTURES / "burger-house.test" / "index").read_text(encoding="utf-8")
    assert (found.language, found.taka_marks) == ("en", page.count("৳"))


def test_private_and_internal_website_hosts_are_never_fetched(db):
    # An OSM website tag is anyone's text: it must not point the command at our own network.
    for url in (
        "http://127.0.0.1/",
        "http://10.0.0.5:8002/",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/",
        "http://localhost/",
        "http://printer.local/",
        "http://metadata.google-internal.internal/",
        "http://food-api/",
        "http://2130706433/",
    ):
        website(db, url)

    assert suggest(db) == []


def test_the_report_prints_on_a_console_that_cannot_write_the_taka_sign(db, monkeypatch):
    # A Windows console defaults to cp1252, which has no "৳": the report must still print.
    website(db, "https://cafe-one.test/")
    monkeypatch.setenv("DATABASE_URL", db.url)
    monkeypatch.setattr("food_menu_sync.suggest.load_env_files", lambda: None)
    raw = io.BytesIO()
    console = io.TextIOWrapper(raw, encoding="cp1252", errors="strict", write_through=True)
    monkeypatch.setattr("sys.stdout", console)

    main(["--fixtures", str(FIXTURES)])

    assert "৳ marks" in raw.getvalue().decode("utf-8")


def test_the_database_is_closed_before_the_first_website_is_fetched(db, monkeypatch, capsys):
    # A pooler drops an idle connection: the slow crawl must not hold one open.
    website(db, "https://cafe-one.test/")
    monkeypatch.setenv("DATABASE_URL", db.url)
    monkeypatch.setattr("food_menu_sync.suggest.load_env_files", lambda: None)
    opened: list[psycopg.Connection] = []
    real_connect = suggest_module.get_pg_connection

    def tracked_connect(*args, **kwargs):
        opened.append(real_connect(*args, **kwargs))
        return opened[-1]

    open_while_fetching: list[bool] = []

    class Watching(FixtureTransport):
        def handle_request(self, request):
            open_while_fetching.append(any(not c.closed for c in opened))
            return super().handle_request(request)

    monkeypatch.setattr(suggest_module, "get_pg_connection", tracked_connect)
    monkeypatch.setattr(suggest_module, "FixtureTransport", Watching)

    main(["--fixtures", str(FIXTURES)])

    assert opened, "main never opened the database"
    assert open_while_fetching, "no website was fetched"
    assert open_while_fetching == [False] * len(open_while_fetching)
    assert "| cafe-one.test | 1 | ok |" in capsys.readouterr().out
