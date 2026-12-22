"""food-menu-suggest (v0.8, spec §6.6): which websites of food places may hold a menu worth a
person's review.

Reads the websites of served food places, drops denied hosts and link shorteners, and politely
fetches robots.txt and the home page of the most common hosts. From the database alone it also lists
the brand places no outlet covers, and places named like an allowlisted brand that no link rule
matches. It prints a Markdown report and never edits the allowlist: adding a source stays a reviewed
change (ADR-F15).
"""

from __future__ import annotations

import argparse
import io
import logging
import os
import re
import sys
import time
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import httpx
import psycopg
from scrapling.parser import Selector

from food_menu_sync.allowlist import load_allowlist
from food_menu_sync.hosts import (
    HopRefused,
    is_denied_host,
    is_public_host,
    normalise_host,
    only_host,
)
from food_menu_sync.sync import UnlinkedPlace, unlinked_places
from food_poi_import.chain_scraper import FixtureTransport, PoliteClient
from food_shared.config import load_env_files, require
from food_shared.db import get_pg_connection

log = logging.getLogger(__name__)

Status = Literal["ok", "dns_or_http_error", "off_host_redirect", "suspect_takeover"]
# Per host: robots.txt and one page, at least 5 s apart, or the host's Crawl-delay.
HOST_BUDGET_S = 60.0
REQUEST_TIMEOUT_S = 30.0
_TAKEOVER_WORDS = re.compile(r"\b(?:slot|togel|casino)\b", re.IGNORECASE)
_MENU_WORD = re.compile(r"menu|মেনু", re.IGNORECASE)

_WEBSITES = """
SELECT tags->>'website' AS website, tags->>'contact:website' AS contact
FROM places p
WHERE p.overlay_type = 'food' AND p.merged_into IS NULL AND p.is_active AND NOT p.is_hidden
  AND (tags ? 'website' OR tags ? 'contact:website')
"""


@dataclass(frozen=True)
class HostSignal:
    host: str
    places: int
    status: Status
    signals: frozenset[str]
    # The page's <html lang>, else the script most of its letters are in; None when it was not read.
    language: str | None = None
    taka_marks: int = 0


def _hosts(conn: psycopg.Connection[Any]) -> Counter[str]:
    """Places per website host; a place with both tags on one host counts once."""
    counts: Counter[str] = Counter()
    with conn.cursor() as cur:
        cur.execute(_WEBSITES)
        for row in cur.fetchall():
            values = row.values() if isinstance(row, dict) else row
            hosts = {normalise_host(str(v)) for v in values if v}
            counts.update(h for h in hosts if h and is_public_host(h) and not is_denied_host(h))
    return counts


_BANGLA_LETTERS = re.compile(r"[\u0985-\u09b9]")
_LATIN_LETTERS = re.compile(r"[A-Za-z]")


def _language(page: Selector) -> str:
    declared = str(page.css("html").xpath("@lang").get() or "").strip().lower()
    if declared:
        return declared.split("-")[0]
    text = str(page.get_all_text())
    return "bn" if len(_BANGLA_LETTERS.findall(text)) > len(_LATIN_LETTERS.findall(text)) else "en"


def _signals(page: Selector, html: str) -> tuple[bool, frozenset[str]]:
    """Whether the page reads like a taken-over domain, and its menu signals."""
    found: set[str] = set()
    for link in page.css("a"):
        target = f"{link.attrib.get('href', '')} {link.get_all_text(strip=True)}"
        if _MENU_WORD.findall(target):
            found.add("pdf_menu" if ".pdf" in target.lower() else "menu_link")
    for image in page.css("img"):
        if _MENU_WORD.findall(f"{image.attrib.get('src', '')} {image.attrib.get('alt', '')}"):
            found.add("image_menu")
    for script in page.css('script[type="application/ld+json"]'):
        text = str(script.text)
        if '"Menu"' in text or "hasMenu" in text:
            found.add("jsonld_menu")
    if "woocommerce" in html.lower() or "wp-json/wc/store" in html:
        found.add("woocommerce_store")
    if "৳" in html:
        found.add("bdt_prices")
    return bool(_TAKEOVER_WORDS.findall(page.get_all_text())), frozenset(found)


def _probe(
    host: str,
    places: int,
    transport_factory: Callable[[], httpx.BaseTransport] | None,
    sleep: Callable[[float], None],
) -> HostSignal:
    client = PoliteClient(
        transport_factory() if transport_factory else None,
        sleep=sleep,
        budget_s=HOST_BUDGET_S,
        request_timeout_s=REQUEST_TIMEOUT_S,
        on_request=only_host(host),
    )
    try:
        page = client.fetch(f"https://{host}/")
    except HopRefused as exc:
        log.info("%s: %s", host, exc)
        return HostSignal(host, places, "off_host_redirect", frozenset())
    except Exception as exc:
        log.info("%s: %s", host, exc)
        return HostSignal(host, places, "dns_or_http_error", frozenset())
    finally:
        client.close()
    if normalise_host(page.final_url) != host:
        return HostSignal(host, places, "off_host_redirect", frozenset())
    document = Selector(page.text)
    takeover, signals = _signals(document, page.text)
    language = _language(document)
    if takeover:
        return HostSignal(host, places, "suspect_takeover", frozenset(), language)
    return HostSignal(host, places, "ok", signals, language, page.text.count("৳"))


def ranked_hosts(conn: psycopg.Connection[Any], top: int = 30) -> list[tuple[str, int]]:
    """The `top` website hosts by place count (ties by name): the database half of the command."""
    return sorted(_hosts(conn).items(), key=lambda item: (-item[1], item[0]))[:top]


def probe_hosts(
    ranked: Sequence[tuple[str, int]],
    transport_factory: Callable[[], httpx.BaseTransport] | None,
    *,
    sleep: Callable[[float], None] = time.sleep,
) -> list[HostSignal]:
    """What each host's home page shows. Slow, and needs no database."""
    return [_probe(host, places, transport_factory, sleep) for host, places in ranked]


def suggest_hosts(
    conn: psycopg.Connection[Any],
    transport_factory: Callable[[], httpx.BaseTransport] | None,
    *,
    top: int = 30,
    sleep: Callable[[float], None] = time.sleep,
) -> list[HostSignal]:
    """The `top` hosts by place count (ties by name), each with what its home page shows."""
    return probe_hosts(ranked_hosts(conn, top), transport_factory, sleep=sleep)


def _unlinked(heading: str, places: Sequence[UnlinkedPlace]) -> list[str]:
    lines = ["", f"## {heading}", ""]
    if not places:
        return [*lines, "None."]
    lines += ["| feed | place | id |", "| --- | --- | --- |"]
    # A place name is data: a "|" in it must not add a column.
    return lines + [f"| {p.feed} | {p.name.replace('|', '/')} | {p.place_id} |" for p in places]


def report(
    signals: Sequence[HostSignal],
    no_outlet: Sequence[UnlinkedPlace] = (),
    named_like: Sequence[UnlinkedPlace] = (),
) -> str:
    lines = [
        "# Menu source candidates (for review; nothing is added automatically)",
        "",
        "| host | places | status | signals | language | ৳ marks |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    lines += [
        f"| {s.host} | {s.places} | {s.status} | {', '.join(sorted(s.signals)) or '-'} "
        f"| {s.language or '-'} | {s.taka_marks} |"
        for s in signals
    ]
    lines += _unlinked("Brand places that match no outlet", no_outlet)
    lines += _unlinked("Places named like a brand that no rule links", named_like)
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--top", type=int, default=30, help="how many hosts to fetch (default 30)")
    parser.add_argument("--fixtures", type=Path, help="read recorded pages from this folder")
    args = parser.parse_args(argv)
    # The report holds "৳", which a Windows console (cp1252) cannot print.
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")
    load_env_files()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    (database_url,) = require(os.environ, "DATABASE_URL")
    fixtures: Path | None = args.fixtures
    factory = (lambda: FixtureTransport(fixtures)) if fixtures else None
    sleep: Callable[[float], None] = (lambda _s: None) if fixtures else time.sleep
    # Both database reads finish, and the connection closes, before the slow crawl starts: a pooler
    # drops a connection that sits idle while the websites are fetched five seconds apart.
    with get_pg_connection(database_url) as conn:
        ranked = ranked_hosts(conn, args.top)
        no_outlet, named_like = unlinked_places(conn, load_allowlist())
    found = probe_hosts(ranked, factory, sleep=sleep)
    print(report(found, no_outlet, named_like))
