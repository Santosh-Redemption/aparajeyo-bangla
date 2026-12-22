"""Food Garden (www.foodgardencafe.com, server-rendered HTML).

The home page lists the menu as cards: a name (`h6`), a portion line (`p.fg_fs-xs`, "1 পিস ছোট")
and a price line (`p.fg_fs-sm`, "৳250"). Names are Bangla. The "৳" sign is the currency evidence: a
card whose price lacks it fails the source. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError


def read_food_garden(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for url in source.menu_urls:
        page = Selector(client.fetch(url).text, url=url)
        for name in page.css("h6"):
            card = name.parent
            prices = card.css("p.fg_fs-sm") if card is not None else []
            if not prices:
                continue
            line = prices[0].get_all_text(strip=True)
            if "৳" not in line:
                raise MenuReadError(f"{url}: a price without '৳': {line!r}")
            portions = card.css("p.fg_fs-xs") if card is not None else []
            option = portions[0].get_all_text(strip=True) if portions else None
            drafts.append(
                MenuItemDraft(
                    None, name.get_all_text(strip=True), option or None, None,
                    parse_price_bdt(line), url,
                )
            )  # fmt: skip
    return drafts
