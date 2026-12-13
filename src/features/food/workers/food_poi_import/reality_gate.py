"""The Reality Gate's text rules (v0.6 B-2, ADR-F06): a home kitchen, and a street-level address."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlsplit

from food_shared.bangla_norm import has_match

HOME_KITCHEN = "home_kitchen"

# A road, house, lane, block, sector, holding or market-junction token, or a house or road number
# beside a locality ("12/A, Dhanmondi"). Bare localities ("Mirpur, Dhaka") are not street-level.
_STREET_TOKEN = re.compile(
    r"\b(road|rd\.?|lane|house|h#|block|sector|holding|bazar|more)(\b|(?=\d))"
    r"|রোড|সড়ক|লেন|বাড়ি|হোল্ডিং|ব্লক|সেক্টর|বাজার|মোড়",
    re.IGNORECASE,
)
_NUMBER_BESIDE_LOCALITY = re.compile(r"\b\d+[a-z]?(/\d+[a-z]?)?\s*,\s*\w", re.IGNORECASE)
# "Cakes by Nusrat": a person's kitchen.
_BY_PERSON = re.compile(r"\bby\s+\w", re.IGNORECASE)
_SOCIAL_HOSTS = ("facebook.com", "fb.com", "instagram.com")


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text).lower()


def is_street_level(address: str | None) -> bool:
    if not address:
        return False
    text = _nfc(address)
    return has_match(_STREET_TOKEN, text) or has_match(_NUMBER_BESIDE_LOCALITY, text)


def _social_only(links: Iterable[str]) -> bool:
    """At least one link, and every one on Facebook or Instagram."""
    hosts = [(urlsplit(link if "//" in link else f"//{link}").hostname or "") for link in links]
    return bool(hosts) and all(
        any(host == social or host.endswith(f".{social}") for social in _SOCIAL_HOSTS)
        for host in hosts
    )


def is_home_kitchen(
    names: Iterable[str | None], links: Iterable[str], address: str | None, cmap: dict[str, Any]
) -> bool:
    """A name with a home-kitchen word, or only Facebook and Instagram links and no street address.
    Ghoroa (ঘরোয়া) does not count for a hotel or restaurant with a street address."""
    name = _nfc(" ".join(n for n in names if n))
    street = is_street_level(address)
    words = [_nfc(w) for w in cmap["home_kitchen_keywords"]]
    ghoroa = [_nfc(w) for w in cmap["ghoroa_keywords"]]
    establishment = [_nfc(w) for w in cmap["establishment_keywords"]]
    if any(w in name for w in words) or has_match(_BY_PERSON, name):
        return True
    if any(w in name for w in ghoroa) and not (street and any(w in name for w in establishment)):
        return True
    return _social_only(links) and not street
