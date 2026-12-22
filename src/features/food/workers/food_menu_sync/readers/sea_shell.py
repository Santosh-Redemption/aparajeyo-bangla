"""Sea Shell (seashelldining.com, server-rendered HTML).

The home page holds the menu in tabs, one `.tab-panel` per cuisine (its `data-tab` names a button
with the cuisine's label). Each tab lists `.menu-cat` blocks headed by an `h4` ("Chicken"), and each
dish is a `.menu-row`: `.mr-name` and `.mr-price`, either "৳ 730" or sizes, "Small ৳ 850 · Large
৳ 1100". The category is "<cuisine>: <block>". The "Chef's Pick" cards (`.picks-strip`) repeat
dishes of the lists and are not read. "৳" is the currency evidence: a price without it fails the
source. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

import re

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

# One size of a price line: an optional label, then "৳" and the amount.
_SIZE = re.compile(r"^(?P<label>[^৳]*?)\s*৳\s*(?P<amount>[\d,]+)$")


def _sizes(line: str, url: str) -> list[tuple[str | None, int | None]]:
    sizes: list[tuple[str | None, int | None]] = []
    for part in line.split("·"):
        found = _SIZE.match(part.strip())
        if found is None:
            raise MenuReadError(f"{url}: a price without '৳': {line!r}")
        sizes.append((found["label"] or None, parse_price_bdt(found["amount"])))
    return sizes


def read_sea_shell(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        cuisines = {
            str(b.attrib.get("data-tab")): b.get_all_text(strip=True)
            for b in page.css(".tab-buttons button")
        }
        for panel in page.css(".tab-panel"):
            cuisine = cuisines.get(str(panel.attrib.get("data-tab")))
            for block in panel.css(".menu-cat"):
                headings = block.css("h4")
                heading = headings[0].get_all_text(strip=True) if headings else ""
                category = ": ".join(p for p in (cuisine, heading) if p) or None
                for row in block.css(".menu-row"):
                    names, prices = row.css(".mr-name"), row.css(".mr-price")
                    if not names or not prices:
                        continue
                    name = names[0].get_all_text(strip=True)
                    for option, price in _sizes(prices[0].get_all_text(strip=True), url):
                        drafts.append(MenuItemDraft(category, name, option, None, price, url))
    return drafts
