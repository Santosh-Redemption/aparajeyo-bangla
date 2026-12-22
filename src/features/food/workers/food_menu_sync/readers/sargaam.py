"""Sargaam (sargaamrestaurant.com, server-rendered ASP.NET page).

`/menu.html` lists every dish ("ALL") in one `table.cart-list`: per row, the name is the `h5` of the
first cell and the price the `strong` of the second ("৳145.00"). The last cell holds an order box
with its own `h5` ("Special Request"), which is not read. "৳" is the currency evidence: a price
without it fails the source. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError


def read_sargaam(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        for row in page.css("table.cart-list tbody tr"):
            cells = row.css("td")
            if len(cells) < 2:
                continue
            names, prices = cells[0].css("h5"), cells[1].css("strong")
            if not names or not prices:
                continue
            line = prices[0].get_all_text(strip=True)
            if "৳" not in line:
                raise MenuReadError(f"{url}: a price without '৳': {line!r}")
            name = names[0].get_all_text(strip=True)
            drafts.append(MenuItemDraft(None, name, None, None, parse_price_bdt(line), url))
    return drafts
