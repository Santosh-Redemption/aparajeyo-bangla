"""Kacchi Bhai (www.kacchibhai.com/menu, Webflow, server-rendered HTML).

One tab pane per category (`div.w-tab-pane[data-w-tab]`); the tab links carry the Bangla category
names. Each card has the dish name (`h2`) and one `h5.price` per portion, after an icon whose file
name says the portion: "One person", "Icon 3", "Icon 5". Prices are Bangla digits ending in "/-",
which is the currency evidence. The "Popular" tab repeats dishes of the other tabs, sometimes at
another price, so it is skipped. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

_SKIPPED_TABS = frozenset({"Popular"})
# Portion icon file name -> (option, servings).
_PORTIONS = (("One%20person", ("1 person", 1)), ("Icon%203", ("3 persons", 3)),
             ("Icon%205", ("5 persons", 5)))  # fmt: skip


def _portion(icon_src: str) -> tuple[str | None, int | None]:
    return next((portion for marker, portion in _PORTIONS if marker in icon_src), (None, None))


def read_kacchi_bhai(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        labels = {
            str(link.attrib.get("data-w-tab")): link.get_all_text(strip=True)
            for link in page.css("a.w-tab-link")
        }
        for pane in page.css("div.w-tab-pane"):
            tab = str(pane.attrib.get("data-w-tab"))
            if tab in _SKIPPED_TABS:
                continue
            for card in pane.css(".kacchibhai---card"):
                names = card.css("h2")
                if not names:
                    continue
                name = names[0]
                for price in card.css("h5.price"):
                    text = price.get_all_text(strip=True)
                    if not text.endswith("/-"):
                        raise MenuReadError(f"{url}: a price without its '/-' mark: {text!r}")
                    icon = price.previous
                    option, servings = (
                        _portion(str(icon.attrib.get("src", ""))) if icon else (None, None)
                    )
                    drafts.append(
                        MenuItemDraft(
                            category=labels.get(tab) or tab,
                            name=name.get_all_text(strip=True),
                            option=option,
                            servings=servings,
                            price_bdt=parse_price_bdt(text),
                            source_url=url,
                        )
                    )
    return drafts
