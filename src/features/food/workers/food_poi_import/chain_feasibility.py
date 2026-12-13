"""The B-6 feasibility check (v0.6 spec B-6 step 2): for each candidate chain, whether its branch
list can be read politely, and where its coordinates come from. It reports and ingests nothing.

    python -m food_poi_import.chain_feasibility        # live: robots.txt first, 5 s per host

The decision column is the reviewed choice recorded on 2026-12-14; the other columns are measured.
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Callable
from dataclasses import asdict, dataclass

import httpx

from food_poi_import.chain_scraper import (
    PoliteClient,
    RobotsDisallowed,
    first_party_geo,
    jsonld_nodes,
)


@dataclass(frozen=True)
class Candidate:
    chain: str
    # The page that should list the branches; None when no official website was found.
    url: str | None
    decision: str


CANDIDATES = (
    Candidate("Kacchi Bhai", "https://www.kacchibhai.com/branch-contacts-and-menu",
              "adapter kacchi_bhai: per-branch phone, match only"),
    Candidate("Sultan's Dine", "https://sultansdinebd.com/our-outlets/",
              "adapter sultans_dine: area names and a shared hotline, match only"),
    Candidate("Star Kabab", "https://starkabab.com/", "skip: parked domain, no official site"),
    Candidate("Chillox", "https://chillox.com/", "skip: parked domain, Facebook only"),
    Candidate("Takeout", "https://takeoutbd.com/", "skip: placeholder site, no branch list"),
    Candidate("Coopers", "https://www.coopersbakery.com/shop-locations",
              "skip: Wix, area names only, branches rendered by JavaScript"),
    Candidate("Well Food", "https://wellfoodbd.com/", "skip: site answers 404"),
    Candidate("Mr. Baker", "https://mrbakerbd.com/outlets",
              "adapter mr_baker: address and phone per outlet, match only"),
    Candidate("Bonoful", "https://banoful.com/", "skip: domain for sale, no official site"),
    Candidate("Premium Sweets", None, "skip: no official website found"),
    Candidate("Tasty Treat", "https://tastytreatbd.com/our-outlets",
              "adapter tasty_treat: 524 outlets, Google-backed points ignored, match only"),
    Candidate("North End", "https://northendcoffee.com/cafes",
              "adapter north_end: building and area per cafe, match only"),
    Candidate("Crimson Cup", "https://crimsoncupbd.com/",
              "skip: TLS certificate is for another host"),
)  # fmt: skip

_GOOGLE_MAP = re.compile(
    r"google\.[a-z.]+/maps|maps\.google\.|goo\.gl/maps|maps\.app\.goo\.gl|googleapis\.com/maps",
    re.I,
)
_PARKED = re.compile(r'window\.location\.href\s*=\s*"/lander"|domain is for sale', re.I)


@dataclass(frozen=True)
class Finding:
    chain: str
    url: str | None
    status: str
    robots: str
    data_format: str
    coordinates: str
    decision: str


def assess(page: str) -> tuple[str, str]:
    """(data format, coordinate source) of a branch page."""
    if _PARKED.findall(page):
        return "parked or for sale", "none"
    nodes = jsonld_nodes(page)
    geo = sum(1 for node in nodes if first_party_geo(node))
    google = len(_GOOGLE_MAP.findall(page))
    data_points = page.count("data-lat=")
    data_format = f"HTML, {len(nodes)} JSON-LD node(s)" if nodes else "HTML"
    if geo:
        source = f"first-party JSON-LD geo ({geo})"
    elif google:
        source = f"Google only ({google} map link(s)/embed(s))"
        if data_points:
            source += f"; {data_points} data-lat point(s) for a Google Maps locator"
    else:
        source = "none"
    return data_format, source


def check(candidate: Candidate, make_client: Callable[[], PoliteClient]) -> Finding:
    if candidate.url is None:
        return Finding(candidate.chain, None, "no site", "n/a", "n/a", "n/a", candidate.decision)
    client = make_client()
    try:
        page = client.get(candidate.url)
    except RobotsDisallowed:
        return Finding(candidate.chain, candidate.url, "skipped", "disallowed", "n/a", "n/a",
                       candidate.decision)  # fmt: skip
    except httpx.HTTPStatusError as exc:
        return Finding(candidate.chain, candidate.url, str(exc.response.status_code), "allowed",
                       "n/a", "n/a", candidate.decision)  # fmt: skip
    except Exception as exc:
        return Finding(candidate.chain, candidate.url, type(exc).__name__, "unknown", "n/a", "n/a",
                       candidate.decision)  # fmt: skip
    finally:
        client.close()
    data_format, coordinates = assess(page)
    return Finding(
        candidate.chain, candidate.url, "200", "allowed", data_format, coordinates,
        candidate.decision,
    )  # fmt: skip


def main() -> None:
    findings = [check(c, PoliteClient) for c in CANDIDATES]
    json.dump([asdict(f) for f in findings], sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
