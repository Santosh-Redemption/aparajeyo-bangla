"""Herfy (herfybd.com/menu.ashx, server-rendered HTML).

The menu index lists the whole menu, so one request reads it. Each section has a heading
(an `h1`-`h3` in a section `header`), the category; each item (`a.btMenuItem`) has a name
(`span.headline`), a subtitle naming its options ("Beef Burger / Combo", "6 PCS / 12 PCS") and a
price line with one price per option ("399 / 598 TK"). "TK" is the currency evidence. A subtitle
that only repeats its section's name ("Meals" under "Meals") is not an option. Images and
descriptions are never read (ADR-F15).
"""

from __future__ import annotations

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError
from food_shared.bangla_norm import normalize_text

_HEADINGS_AND_ITEMS = ", ".join(
    [*(f".btContent header .dash {h}" for h in ("h1", "h2", "h3")), ".btContent a.btMenuItem"]
)


def _options(subtitle: str, category: str | None, count: int) -> list[str | None]:
    parts = [p.strip() for p in subtitle.split("/")]
    if count > 1:
        # One label per price, or none when the site's labels do not line up with its prices.
        return list(parts) if len(parts) == count else [None] * count
    label = subtitle.strip() or None
    if label and category and normalize_text(category).startswith(normalize_text(label)):
        return [None]
    return [label]


def read_herfy(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        category: str | None = None
        # Headings and items in page order: each item belongs to the heading above it.
        for node in page.css(_HEADINGS_AND_ITEMS):
            if node.tag in {"h1", "h2", "h3"}:
                category = node.get_all_text(strip=True) or None
                continue
            names = node.css("span.headline")
            prices = node.css(".btMenuItemPrice")
            if not names or not prices:
                continue
            line = prices[0].get_all_text(strip=True)
            if not line.upper().endswith("TK"):
                raise MenuReadError(f"{url}: a price without 'TK': {line!r}")
            amounts = [parse_price_bdt(p) for p in line[:-2].split("/")]
            subtitles = node.css(".btSubTitle")
            subtitle = subtitles[0].get_all_text(strip=True) if subtitles else ""
            options = _options(subtitle, category, len(amounts))
            name = names[0].get_all_text(strip=True)
            for option, amount in zip(options, amounts, strict=True):
                drafts.append(MenuItemDraft(category, name, option, None, amount, url))
    return drafts
