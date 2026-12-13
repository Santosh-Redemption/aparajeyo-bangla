"""Tasty Treat (tastytreatbd.com, server-rendered HTML).

`/our-outlets` lists every outlet as a card: its ID, name, address, city and phone. The cards also
carry `data-lat`/`data-lng` for the page's store-locator map, which is drawn with the Google Maps
JavaScript API; nothing shows those points are not Google's, so they are never read (ADR-F07).
"""

from __future__ import annotations

import re

from food_poi_import.chain_scraper import ChainStore, PoliteClient, clean_text, first

SITE = "https://tastytreatbd.com"
_CARD = re.compile(r'<article class="otl-pub-card"(.*?)>(.*?)</article>', re.S)
_ID = re.compile(r'data-outlet-id="(\d+)"')
_CITY = re.compile(r'data-city="([^"]*)"')
_NAME = re.compile(r'<h3 class="otl-pub-card__name"[^>]*>(.*?)</h3>', re.S)
_ADDRESS = re.compile(r'<span class="otl-pub-card__address">(.*?)</span>', re.S)
_PHONE = re.compile(r'href="tel:([^"]+)"')
_BRAND = re.compile(r"^tasty\s*treat\s*-\s*", re.I)


class TastyTreat:
    feed = "tasty_treat"
    chain_name = "Tasty Treat"
    brand_names = ("Tasty Treat", "টেস্টি ট্রিট")
    website = f"{SITE}/"
    category = "sweets_bakery"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        stores: list[ChainStore] = []
        for attrs, body in _CARD.findall(client.get(f"{SITE}/our-outlets")):
            outlet_id, name = first(_ID, attrs), first(_NAME, body)
            if not outlet_id or not name:
                continue
            title = clean_text(name.group(1))
            # "Tasty Treat-Bagerhat Sadar-Bagerhat": the outlet's area, then its city.
            area = _BRAND.sub("", title).split("-")[0].strip() or None
            address, phone, city = first(_ADDRESS, body), first(_PHONE, body), first(_CITY, attrs)
            stores.append(
                ChainStore(
                    branch_id=outlet_id.group(1),
                    name=title.replace("-", " ").strip(),
                    area=area,
                    city=clean_text(city.group(1)).title() if city else None,
                    address=clean_text(address.group(1)) if address else None,
                    phone=phone.group(1) if phone else None,
                )
            )
        return stores
