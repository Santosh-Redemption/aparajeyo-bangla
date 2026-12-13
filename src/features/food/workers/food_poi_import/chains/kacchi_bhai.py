"""Kacchi Bhai (kacchibhai.com, Webflow, server-rendered HTML).

Two pages: `/branch` (each branch's slug and Bangla name) and `/branch-contacts-and-menu` (each
branch's Bangla name and its own phone). The English area comes from the slug: the cards' image
captions are copied between branches. Each branch page also links a map, but only through a Google
short link, so the branches carry no coordinates (ADR-F07). The menu on the contacts page is never
read.
"""

from __future__ import annotations

import re

from food_poi_import.chain_scraper import ChainStore, PoliteClient, branch_key, clean_text, first
from food_shared.bangla_norm import normalize_text

SITE = "https://www.kacchibhai.com"
_CARD = re.compile(r'<a [^>]*href="/branch/([a-z0-9-]+)"[^>]*>(.*?)</a>', re.S)
_HEADING = re.compile(r"<h2[^>]*>(.*?)</h2>", re.S)
_CONTACT = re.compile(
    r'<div class="f-sub-heading-regular-5">([^<]+)</div>\s*</div>\s*'
    r'<p class="f-paragraph-regular-7">([^<]+)</p>',
    re.S,
)
_BRANCH_WORD = "ব্রাঞ্চ"


class KacchiBhai:
    feed = "kacchi_bhai"
    chain_name = "Kacchi Bhai"
    brand_names = ("Kacchi Bhai", "কাচ্চি ভাই")
    website = f"{SITE}/"
    category = "restaurant"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        # Normalised Bangla name -> English area, from the slug ("mirpur-10" is "Mirpur 10").
        index: dict[str, str] = {}
        for slug, card in _CARD.findall(client.get(f"{SITE}/branch")):
            heading = first(_HEADING, card)
            if heading:
                index[normalize_text(clean_text(heading.group(1)))] = slug.replace("-", " ").title()
        stores: list[ChainStore] = []
        for label, phone in _CONTACT.findall(client.get(f"{SITE}/branch-contacts-and-menu")):
            area_bn = clean_text(label).removesuffix(_BRANCH_WORD).strip()
            area = _lookup(index, normalize_text(area_bn))
            stores.append(
                ChainStore(
                    # The contact list's own key: stable whether or not the index lists it.
                    branch_id=branch_key(area_bn),
                    name=f"Kacchi Bhai {area}" if area else f"কাচ্চি ভাই {area_bn}",
                    name_bn=f"কাচ্চি ভাই {area_bn}",
                    area=area,
                    area_bn=area_bn,
                    phone=clean_text(phone),
                )
            )
        return stores


def _lookup(index: dict[str, str], key: str) -> str | None:
    """The English area of a normalised Bangla name, or of the one index name that starts with it
    ("বসুন্ধরা" is listed as "বসুন্ধরা গেট")."""
    if key in index:
        return index[key]
    found = [v for name, v in index.items() if name.startswith(key) or key.startswith(name)]
    return found[0] if len(found) == 1 else None
