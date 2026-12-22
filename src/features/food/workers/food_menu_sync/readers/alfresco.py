"""Alfresco (alfrescobd.com, server-rendered PHP).

`/menu-classic.php` has one `section.our-menu` per category, headed by an `h2`. Each dish is a
`.menu-item-one` card: the name in `h5` and either one price (`span.price`, "৳230") or a size grid
(`span.price-variants`: a row of labels such as S / M / L or "2 Person", and a row of prices without
"৳"). The single prices carry the "৳" sign, the currency evidence: a page without one fails the
source. Descriptions and images are never read (ADR-F15).
"""

from __future__ import annotations

import re

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

# "2 Person", "3 Persons": the servings of that option. "Serves 1-2" is a range and gives none.
_PERSONS = re.compile(r"(\d{1,2})\s+persons?", re.IGNORECASE)


def _servings(option: str | None) -> int | None:
    found = _PERSONS.fullmatch(option or "")
    return int(found.group(1)) if found else None


def read_alfresco(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        if not any("৳" in p.get_all_text(strip=True) for p in page.css("span.price")):
            raise MenuReadError(f"{url}: no price carries '৳'")
        for section in page.css("section.our-menu"):
            headings = section.css("h2")
            category = headings[0].get_all_text(strip=True) if headings else None
            for card in section.css(".menu-item-one"):
                names = card.css("h5")
                prices = card.css("span.price")
                if not names or not prices:
                    continue
                name = names[0].get_all_text(strip=True)
                labels = prices[0].css(".pv-labels > span")
                values = prices[0].css(".pv-values > span")
                if not labels:
                    line = prices[0].get_all_text(strip=True)
                    drafts.append(
                        MenuItemDraft(category, name, None, None, parse_price_bdt(line), url)
                    )
                    continue
                if len(labels) != len(values):
                    raise MenuReadError(
                        f"{url}: {name!r} has {len(labels)} sizes for {len(values)} prices"
                    )
                for label, value in zip(labels, values, strict=True):
                    option = label.get_all_text(strip=True) or None
                    price = parse_price_bdt(value.get_all_text(strip=True))
                    drafts.append(
                        MenuItemDraft(category, name, option, _servings(option), price, url)
                    )
    return drafts
