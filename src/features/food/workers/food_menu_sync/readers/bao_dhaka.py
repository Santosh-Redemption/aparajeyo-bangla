"""Bao Dhaka (www.baodhaka.com, server-rendered WordPress page).

`/bao-menu-gulshan-1/` is the menu of one outlet. Each dish is a `.red-food-item` card whose
`data-cat` names its category button (`filterRedMenu('<cat>', this)`, labelled "APPETIZERS"); the
name is the card's `h3` and the price its `.price` ("৳265"). "৳" is the currency evidence: a price
without it fails the source. The page is one outlet's menu, so the allowlist entry names exactly one
outlet and every item belongs to it. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

import re

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

_BUTTON = re.compile(r"filterRedMenu\('([a-z0-9_-]+)'")


def read_bao_dhaka(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    if len(source.outlets) != 1:
        raise MenuReadError(f"{source.feed}: the menu page is one outlet's; name exactly one")
    outlet = source.outlets[0].key
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        labels = {}
        for button in page.css("button.cat-btn"):
            found = _BUTTON.match(str(button.attrib.get("onclick") or "").strip())
            if found:
                labels[found.group(1)] = button.get_all_text(strip=True)
        for card in page.css(".red-food-item"):
            names, prices = card.css("h3"), card.css(".price")
            if not names or not prices:
                continue
            category = labels.get(str(card.attrib.get("data-cat"))) or None
            # "PHILLY STEAK BAO <span>Single</span>": the span labels the first price.
            name = " ".join(str(names[0].text or "").split())
            first_labels = names[0].css("span")
            first = first_labels[0].get_all_text(strip=True) if first_labels else None
            line = prices[0].get_all_text(separator=" ", strip=True)
            for index, (label, price) in enumerate(_prices(line, url)):
                option = label or (first if index == 0 else None) or None
                drafts.append(MenuItemDraft(category, name, option, None, price, url, outlet))
    return drafts


# One price of a line such as "৳400 | ৳440 (Set)": the amount and an optional label in brackets.
_PRICE = re.compile(r"^৳\s*(?P<amount>[\d,]+)\s*(?:\((?P<label>[^)]+)\))?$")


def _prices(line: str, url: str) -> list[tuple[str | None, int | None]]:
    found = []
    for part in line.split("|"):
        match = _PRICE.match(part.strip())
        if match is None:
            raise MenuReadError(f"{url}: a price without '৳': {line!r}")
        found.append((match["label"], parse_price_bdt(match["amount"])))
    return found
