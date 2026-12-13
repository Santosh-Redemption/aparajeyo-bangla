"""Sultan's Dine (sultansdinebd.com, WordPress and Elementor, server-rendered HTML).

`/our-outlets/` names each branch by its area ("Dhanmondi Branch") with the chain's shared hotline
and a Google Maps short link. The hotline is not a branch's own number and the link is Google's, so
a branch is matched by brand and area only and carries no coordinates (ADR-F07).
"""

from __future__ import annotations

import re

from food_poi_import.chain_scraper import ChainStore, PoliteClient, branch_key, clean_text, first

SITE = "https://sultansdinebd.com"
_BOX = re.compile(
    r'<h3 class="elementor-icon-box-title">(.*?)</h3>\s*<p class="elementor-icon-box-description">'
    r"(.*?)</p>",
    re.S,
)
_PHONE = re.compile(r'href="tel:([^"]+)"')
_BRANCH = re.compile(r"\s+branch$", re.I)


class SultansDine:
    feed = "sultans_dine"
    chain_name = "Sultan's Dine"
    brand_names = ("Sultan's Dine", "Sultans Dine", "সুলতান'স ডাইন", "সুলতানস ডাইন")
    website = f"{SITE}/"
    category = "restaurant"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        stores: list[ChainStore] = []
        for title, body in _BOX.findall(client.get(f"{SITE}/our-outlets/")):
            label = clean_text(title)
            if not first(_BRANCH, label):
                continue
            area = _BRANCH.sub("", label)
            phone = first(_PHONE, body)
            stores.append(
                ChainStore(
                    branch_id=branch_key(area),
                    name=f"Sultan's Dine {area}",
                    area=area,
                    phone=phone.group(1) if phone else None,
                )
            )
        return stores
