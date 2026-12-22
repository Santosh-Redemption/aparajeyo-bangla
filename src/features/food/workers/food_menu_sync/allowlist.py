"""The approved menu sources (spec §5): `food_shared/menu_allowlist.yaml`, reviewed by a person.

The worker reads only these. The loader refuses the whole file when any entry breaks a rule, so a
bad
edit never half-applies.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml

from food_menu_sync.hosts import is_denied_host, normalise_host
from food_shared.config import FOOD_ROOT

DEFAULT_ALLOWLIST = FOOD_ROOT / "workers" / "food_shared" / "menu_allowlist.yaml"
READERS = frozenset(
    {
        "woocommerce_store",
        "jsonld_menu",
        "kacchi_bhai",
        "herfy",
        "kiva_han",
        "food_garden",
        "alfresco",
        "bread_and_beyond",
        "sea_shell",
        "bao_dhaka",
        "sargaam",
    }
)

_FEED = re.compile(r"[a-z0-9_]+")
_ADM2 = re.compile(r"BD\d{4}")
_ADM3 = re.compile(r"BD\d{8}")
_WIKIDATA = re.compile(r"Q\d+")
# One word, as food_menu_sync.sync matches it against a place's normalised name and address.
_AREA_KEY = re.compile(r"[a-z0-9]+")
_SOURCE_KEYS = {
    "feed",
    "brand",
    "brand_bn",
    "host",
    "reader",
    "menu_urls",
    "menu_page",
    "prices_may_vary",
    "reviewed",
    "link",
    "outlets",
}
_REQUIRED = {"feed", "brand", "host", "reader", "menu_urls", "prices_may_vary", "reviewed", "link"}
_LINK_KEYS = {"chain_feed", "website_hosts", "brand_wikidata"}
_OUTLET_KEYS = {"key", "label", "upazila_ids", "district_ids", "area_keys"}


class AllowlistError(ValueError):
    """The allowlist breaks a rule; the message names the feed and the rule."""


@dataclass(frozen=True)
class LinkRules:
    """How places get a source's menu (spec §7). At least one rule is set."""

    chain_feed: str | None
    website_hosts: tuple[str, ...]
    brand_wikidata: tuple[str, ...]


@dataclass(frozen=True)
class OutletConfig:
    """One outlet's menu: places of the brand in these areas only."""

    key: str
    label: str
    upazila_ids: tuple[str, ...]
    district_ids: tuple[str, ...]
    # Words the place's name or address must contain, where COD-AB has no unit for the area.
    area_keys: tuple[str, ...]


@dataclass(frozen=True)
class MenuSourceConfig:
    feed: str
    brand: str
    brand_bn: str | None
    host: str
    reader: str
    menu_urls: tuple[str, ...]
    # The page people read, linked in the menu's credit: menu_urls[0] unless the menu is read from
    # data (a Store API) rather than from that page.
    menu_page: str
    prices_may_vary: bool
    link: LinkRules
    outlets: tuple[OutletConfig, ...]


def _strings(value: Any, what: str, feed: str) -> tuple[str, ...]:
    if value is None:
        return ()
    if not isinstance(value, list) or not all(isinstance(v, str) and v for v in value):
        raise AllowlistError(f"{feed}: {what} must be a list of strings")
    return tuple(value)


def _keys(entry: Any, allowed: set[str], what: str) -> dict[str, Any]:
    if not isinstance(entry, dict):
        raise AllowlistError(f"{what} must be a mapping")
    unknown = set(entry) - allowed
    if unknown:
        raise AllowlistError(f"{what}: unknown keys {sorted(unknown)}")
    return entry


def _link(entry: Any, feed: str) -> LinkRules:
    raw = _keys(entry, _LINK_KEYS, f"{feed}: link")
    chain_feed = raw.get("chain_feed")
    if chain_feed is not None and not (isinstance(chain_feed, str) and _FEED.fullmatch(chain_feed)):
        raise AllowlistError(f"{feed}: link.chain_feed must be a feed name")
    hosts = tuple(
        normalise_host(h) for h in _strings(raw.get("website_hosts"), "website_hosts", feed)
    )
    wikidata = _strings(raw.get("brand_wikidata"), "brand_wikidata", feed)
    if any(is_denied_host(h) for h in hosts):
        raise AllowlistError(f"{feed}: link.website_hosts names a denied host")
    if any(not _WIKIDATA.fullmatch(q) for q in wikidata):
        raise AllowlistError(f"{feed}: brand_wikidata must be Wikidata IDs")
    if chain_feed is None and not hosts and not wikidata:
        raise AllowlistError(f"{feed}: link needs at least one rule")
    return LinkRules(chain_feed, hosts, wikidata)


def _outlet(entry: Any, feed: str) -> OutletConfig:
    raw = _keys(entry, _OUTLET_KEYS, f"{feed}: outlet")
    key, label = raw.get("key"), raw.get("label")
    if not (isinstance(key, str) and _FEED.fullmatch(key)) or not (
        isinstance(label, str) and label
    ):
        raise AllowlistError(f"{feed}: an outlet needs a key ([a-z0-9_]+) and a label")
    upazilas = _strings(raw.get("upazila_ids"), "upazila_ids", feed)
    districts = _strings(raw.get("district_ids"), "district_ids", feed)
    if not upazilas and not districts:
        raise AllowlistError(f"{feed}:{key}: an outlet needs upazila_ids or district_ids")
    if any(not _ADM3.fullmatch(u) for u in upazilas) or any(
        not _ADM2.fullmatch(d) for d in districts
    ):
        raise AllowlistError(f"{feed}:{key}: P-codes must be ADM3 (BD + 8 digits) or ADM2 (BD + 4)")
    areas = tuple(a.lower() for a in _strings(raw.get("area_keys"), "area_keys", feed))
    if any(not _AREA_KEY.fullmatch(a) for a in areas):
        raise AllowlistError(f"{feed}:{key}: area_keys are single words of a-z and 0-9")
    return OutletConfig(key, label, upazilas, districts, areas)


def _source(entry: Any) -> MenuSourceConfig:
    raw = _keys(entry, _SOURCE_KEYS, "a source")
    feed = raw.get("feed")
    if not (isinstance(feed, str) and _FEED.fullmatch(feed)):
        raise AllowlistError(f"feed {feed!r} must match [a-z0-9_]+")
    missing = _REQUIRED - set(raw)
    if missing:
        raise AllowlistError(f"{feed}: missing {sorted(missing)}")
    reviewed = raw["reviewed"]
    # YAML 1.1 (PyYAML) reads the bare key `on` as the boolean True.
    if isinstance(reviewed, dict) and True in reviewed:
        reviewed = {("on" if k is True else k): v for k, v in reviewed.items()}
    if not (isinstance(reviewed, dict) and reviewed.get("by") and reviewed.get("on")):
        raise AllowlistError(f"{feed}: reviewed needs by and on")
    host = raw["host"]
    if not isinstance(host, str) or not host or "/" in host or host != host.strip().lower():
        raise AllowlistError(f"{feed}: host must be a lower-case host name")
    if is_denied_host(host):
        raise AllowlistError(f"{feed}: {host} may never be a menu source (ADR-F15)")
    if raw["reader"] not in READERS:
        raise AllowlistError(f"{feed}: unknown reader {raw['reader']!r}")
    urls = _strings(raw["menu_urls"], "menu_urls", feed)
    for url in urls or ("",):
        parts = urlsplit(url)
        if parts.scheme != "https" or (parts.hostname or "") != host.lower():
            raise AllowlistError(f"{feed}: menu_urls must be https:// URLs on {host}")
    page = raw.get("menu_page", urls[0] if urls else "")
    page_parts = urlsplit(page) if isinstance(page, str) else None
    if page_parts is None or page_parts.scheme != "https" or page_parts.hostname != host.lower():
        raise AllowlistError(f"{feed}: menu_page must be an https:// URL on {host}")
    if not isinstance(raw["prices_may_vary"], bool):
        raise AllowlistError(f"{feed}: prices_may_vary must be true or false")
    outlets = raw.get("outlets") or []
    if not isinstance(outlets, list):
        raise AllowlistError(f"{feed}: outlets must be a list")
    brand = raw["brand"]
    if not isinstance(brand, str) or not 1 <= len(brand) <= 80:
        raise AllowlistError(f"{feed}: brand must be 1-80 characters")
    return MenuSourceConfig(
        feed=feed,
        brand=brand,
        brand_bn=raw.get("brand_bn"),
        host=host.lower(),
        reader=raw["reader"],
        menu_urls=urls,
        menu_page=page,
        prices_may_vary=raw["prices_may_vary"],
        link=_link(raw["link"], feed),
        outlets=tuple(_outlet(o, feed) for o in outlets),
    )


def load_allowlist(path: Path = DEFAULT_ALLOWLIST) -> tuple[MenuSourceConfig, ...]:
    """Every approved source, in file order. Raises AllowlistError on any broken rule."""
    document = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(document, dict) or document.get("version") != 1:
        raise AllowlistError("the allowlist must be a mapping with version: 1")
    sources = tuple(_source(entry) for entry in document.get("sources") or [])
    feeds = [s.feed for s in sources]
    if len(set(feeds)) != len(feeds):
        raise AllowlistError("duplicate feed")
    return sources
