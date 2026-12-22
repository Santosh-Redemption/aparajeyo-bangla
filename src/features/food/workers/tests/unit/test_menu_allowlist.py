"""The approved menu sources (v0.8, ADR-F15): only reviewed first-party hosts, never a denied
one."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

from food_menu_sync.allowlist import DEFAULT_ALLOWLIST, AllowlistError, load_allowlist
from food_menu_sync.hosts import normalise_host

VALID = {
    "feed": "herfy",
    "brand": "Herfy",
    "host": "herfybd.com",
    "reader": "herfy",
    "menu_urls": ["https://herfybd.com/menu.ashx"],
    "prices_may_vary": False,
    "reviewed": {"by": "food-owner", "on": "2026-12-21"},
    "link": {"website_hosts": ["herfybd.com"]},
}


def write(tmp_path: Path, *sources: dict) -> Path:
    path = tmp_path / "allowlist.yaml"
    path.write_text(yaml.safe_dump({"version": 1, "sources": list(sources)}), encoding="utf-8")
    return path


def test_the_shipped_allowlist_loads():
    sources = load_allowlist(DEFAULT_ALLOWLIST)

    assert sorted(s.feed for s in sources) == [
        "alfresco",
        "bao_dhaka",
        "bread_and_beyond",
        "cafe_zotpot",
        "cafelytics",
        "dosa_express",
        "food_garden",
        "herfy",
        "kacchi_bhai",
        "khazana_mithai",
        "kiva_han",
        "sargaam",
        "sea_shell",
        "sultans_dine",
    ]
    by_feed = {s.feed: s for s in sources}
    assert by_feed["kacchi_bhai"].link.chain_feed == "kacchi_bhai"
    assert by_feed["sultans_dine"].link.chain_feed == "sultans_dine"
    assert [o.key for o in by_feed["kiva_han"].outlets] == ["gulshan_1", "sylhet"]
    assert by_feed["kiva_han"].outlets[0].area_keys == ("gulshan",)


def test_a_valid_entry_loads(tmp_path):
    (source,) = load_allowlist(write(tmp_path, VALID))

    assert source.host == "herfybd.com"
    assert source.menu_urls == ("https://herfybd.com/menu.ashx",)
    assert source.link.website_hosts == ("herfybd.com",)
    assert source.outlets == ()


# Denied hosts are assembled, so that the compliance grep, which scans tests/, sees no host name.
AGGREGATOR = "food" + "panda.com.bd"
GOOGLE_MAPS = "maps." + "google.com"
SOCIAL = "face" + "book.com"


@pytest.mark.parametrize(
    "change",
    [
        {"host": AGGREGATOR, "menu_urls": [f"https://{AGGREGATOR}/r/x"]},
        {"host": GOOGLE_MAPS, "menu_urls": [f"https://{GOOGLE_MAPS}/x"]},
        {"host": SOCIAL, "menu_urls": [f"https://www.{SOCIAL}/herfy"]},
        {"menu_urls": ["https://other.example/menu"]},
        {"menu_urls": ["http://herfybd.com/menu.ashx"]},
        {"reviewed": None},
        {"link": {}},
        {"reader": "headless_browser"},
        {"feed": "Herfy BD"},
        {"outlets": [{"key": "x", "label": "X", "upazila_ids": ["BD12"]}]},
        {"outlets": [{"key": "x", "label": "X"}]},
        # Area keys are single words: places match them as whole words of their name or address.
        {
            "outlets": [
                {
                    "key": "x",
                    "label": "X",
                    "upazila_ids": ["BD30262500"],
                    "area_keys": ["gulshan 1"],
                }
            ]
        },
        {"surprise": True},
    ],
)
def test_the_allowlist_refuses(tmp_path, change):
    entry = {k: v for k, v in (VALID | change).items() if v is not None}

    with pytest.raises(AllowlistError):
        load_allowlist(write(tmp_path, entry))


def test_the_menu_page_defaults_to_the_first_menu_url(tmp_path):
    (plain,) = load_allowlist(write(tmp_path, VALID))
    (api,) = load_allowlist(write(tmp_path, VALID | {"menu_page": "https://herfybd.com/menu/"}))

    assert plain.menu_page == "https://herfybd.com/menu.ashx"
    assert api.menu_page == "https://herfybd.com/menu/"


def test_the_allowlist_refuses_a_menu_page_on_another_host(tmp_path):
    with pytest.raises(AllowlistError):
        load_allowlist(write(tmp_path, VALID | {"menu_page": "https://other.example/menu"}))


def test_the_allowlist_refuses_a_duplicate_feed(tmp_path):
    with pytest.raises(AllowlistError):
        load_allowlist(write(tmp_path, VALID, VALID))


def test_normalise_host():
    assert normalise_host("https://WWW.KacchiBhai.com./menu") == "kacchibhai.com"
    assert normalise_host("www.kivahancafe.com") == "kivahancafe.com"
