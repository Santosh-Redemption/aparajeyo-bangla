"""North End Coffee Roasters (northendcoffee.com, Next.js, server-rendered HTML).

`/cafes` lists every cafe: its ID and "<building> | <area>". The one-line tagline under it is a
description and is never kept. Locations are Google embeds and short links only, so the cafes carry
no coordinates (ADR-F07).
"""

from __future__ import annotations

import re

from food_poi_import.chain_scraper import ChainStore, PoliteClient, clean_text

SITE = "https://northendcoffee.com"
_CARD = re.compile(r'<a [^>]*href="/cafes/([0-9a-f-]{36})"[^>]*>.*?<h3[^>]*>(.*?)</h3>', re.S)


class NorthEnd:
    feed = "north_end"
    chain_name = "North End Coffee Roasters"
    brand_names = ("North End", "নর্থ এন্ড")
    website = f"{SITE}/"
    category = "cafe"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        stores: list[ChainStore] = []
        for cafe_id, heading in _CARD.findall(client.get(f"{SITE}/cafes")):
            building, _, area = clean_text(heading).partition("|")
            building, area = building.strip(), area.strip()
            stores.append(
                ChainStore(
                    branch_id=cafe_id,
                    name=f"North End Coffee {area or building}",
                    area=area or None,
                    address=", ".join(p for p in (building, area) if p),
                )
            )
        return stores
