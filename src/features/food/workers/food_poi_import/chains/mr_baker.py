"""Mr. Baker (mrbakerbd.com, server-rendered HTML).

`/outlets` lists every outlet: its ID, name, address and phone. Each outlet page offers "Find on
Google Maps", a Google search for the address, so the outlets carry no coordinates (ADR-F07).
"""

from __future__ import annotations

import re

from food_poi_import.chain_scraper import ChainStore, PoliteClient, clean_text, first

SITE = "https://mrbakerbd.com"
_CARD = re.compile(
    r'<div class="col-md-4 outlet-card".*?data-bs-target="#outlet-\d+"[^>]*>(.*?)</button>'
    r'.*?<div class="card card-body">(.*?)<a class="mt-2" href="https://mrbakerbd\.com/outlets/'
    r'(\d+)"',
    re.S,
)
_CONTACT = re.compile(r"<div>\s*Contact:.*?</div>", re.S)
_PHONE = re.compile(r'href="tel:([^"]+)"')


class MrBaker:
    feed = "mr_baker"
    chain_name = "Mr. Baker"
    brand_names = ("Mr. Baker", "Mr Baker", "মিস্টার বেকার")
    website = f"{SITE}/"
    category = "sweets_bakery"

    def fetch(self, client: PoliteClient) -> list[ChainStore]:
        stores: list[ChainStore] = []
        for label, body, outlet_id in _CARD.findall(client.get(f"{SITE}/outlets")):
            name = clean_text(label)
            phone = first(_PHONE, body)
            address = clean_text(_CONTACT.sub(" ", body)).rstrip(".") or None
            stores.append(
                ChainStore(
                    branch_id=outlet_id,
                    name=f"Mr. Baker {name}",
                    area=name,
                    address=address,
                    phone=phone.group(1) if phone else None,
                )
            )
        return stores
