"""Kiva Han (www.kivahancafe.com/menu/, server-rendered HTML, one menu per outlet).

Branch tabs (`button.branch-tab[data-branch]`) name the outlets; each outlet's menu is in
`#branch-<key>`. Inside it, category buttons (`button.category-btn[data-target]`) name the
categories of the `#<target>` lists, whose rows (`.food-list-item`) hold a name and a price. A
parenthesised suffix is the option: "Espresso (Regular)", "French Fries (R: 150g)". The "৳" mark is
the currency evidence. An outlet the allowlist does not name is not read.
"""

from __future__ import annotations

import re

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

_OPTION = re.compile(r"(.+?)\s*\(([^()]+)\)\s*")


def _name_and_option(text: str) -> tuple[str, str | None]:
    found = _OPTION.fullmatch(text)
    return (found.group(1), found.group(2).strip()) if found else (text, None)


def read_kiva_han(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    outlets = {o.label: o.key for o in source.outlets}
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        found = set()
        for tab in page.css("button.branch-tab"):
            outlet = outlets.get(tab.get_all_text(strip=True))
            branch = page.css(f'div.branch-content[id="branch-{tab.attrib.get("data-branch")}"]')
            if outlet is None or not branch:
                continue
            found.add(outlet)
            for button in branch[0].css("button.category-btn"):
                category = button.get_all_text(strip=True) or None
                target = button.attrib.get("data-target")
                for row in branch[0].css(
                    f'div.menu-items-container[id="{target}"] .food-list-item'
                ):
                    names, prices = row.css(".food-name"), row.css(".food-price")
                    if not names or not prices:
                        continue
                    price = prices[0].get_all_text(strip=True)
                    if "৳" not in price:
                        raise MenuReadError(f"{url}: a price without '৳': {price!r}")
                    name, option = _name_and_option(names[0].get_all_text(strip=True))
                    drafts.append(
                        MenuItemDraft(
                            category, name, option, None, parse_price_bdt(price), url, outlet
                        )
                    )
        missing = set(outlets.values()) - found
        if missing:
            raise MenuReadError(f"{url}: no menu for outlet(s) {sorted(missing)}")
    return drafts
