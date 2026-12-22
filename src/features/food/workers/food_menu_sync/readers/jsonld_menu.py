"""Generic reader: schema.org menus in a page's JSON-LD (`Restaurant.hasMenu`, `Menu`,
`MenuSection`, `MenuItem`, `offers`).

Every `MenuItem` found anywhere in the page's JSON-LD becomes one row per offer; its category is the
nearest enclosing `MenuSection`. Only offers priced in BDT are kept: an offer in another currency
is kept as an unpriced row, which validation drops and counts. Descriptions and images are never
read (ADR-F15).
"""

from __future__ import annotations

import json
from collections.abc import Iterator

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient


def _types(node: dict[str, object]) -> set[str]:
    kind = node.get("@type")
    if isinstance(kind, str):
        return {kind}
    return {k for k in kind if isinstance(k, str)} if isinstance(kind, list) else set()


def _as_list(value: object) -> list[object]:
    return value if isinstance(value, list) else [value]


def _menu_items(
    node: object, section: str | None
) -> Iterator[tuple[str | None, dict[str, object]]]:
    """(category, MenuItem node) for every MenuItem under node."""
    if isinstance(node, list):
        for child in node:
            yield from _menu_items(child, section)
        return
    if not isinstance(node, dict):
        return
    kinds = _types(node)
    if "MenuItem" in kinds:
        yield section, node
        return
    if "MenuSection" in kinds and isinstance(node.get("name"), str):
        section = str(node["name"]).strip() or section
    for key, value in node.items():
        if key not in {"description", "image", "offers"}:
            yield from _menu_items(value, section)


def _offer(offer: object) -> tuple[str | None, int | None]:
    """The offer's own name (the option) and its whole-taka price, None unless priced in BDT."""
    if not isinstance(offer, dict):
        return None, None
    name = offer.get("name")
    option = name.strip() or None if isinstance(name, str) else None
    if offer.get("priceCurrency") != "BDT":
        return option, None
    return option, parse_price_bdt(str(offer.get("price", "")))


def read_jsonld_menu(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        for script in page.css('script[type="application/ld+json"]'):
            try:
                data = json.loads(str(script.text))
            except ValueError:
                continue
            for category, item in _menu_items(data, None):
                name = item.get("name")
                if not isinstance(name, str):
                    continue
                for offer in _as_list(item.get("offers")):
                    option, price = _offer(offer)
                    # An offer that repeats the dish's name names no portion.
                    if option is not None and option.casefold() == name.strip().casefold():
                        option = None
                    drafts.append(MenuItemDraft(category, name, option, None, price, url))
    return drafts
