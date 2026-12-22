"""Bread & Beyond (breadandbeyondbd.com, server-rendered shop pages).

Each `menu_urls` entry is one category page; its name is the page `<title>` after the last "|"
("BREAD & Beyond | Savory"). A product card is `.product-details`: the name in `.product-name` and
the current price in `.product-price ins.new-price` ("Tk.160"). A struck-through old price
(`del`) is never read. A category longer than one page links its next page with `rel="next"`,
which is followed on the same host. "Tk" is the currency evidence: a current price without it
fails the source. Images and descriptions are never read (ADR-F15).
"""

from __future__ import annotations

from scrapling.parser import Selector

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft, parse_price_bdt
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

# More pages than one category needs: a page that keeps linking a next page fails the source.
MAX_PAGES = 5


def _category(page: Selector) -> str | None:
    titles = page.css("title")
    title = titles[0].get_all_text(strip=True) if titles else ""
    return title.rsplit("|", 1)[-1].strip() or None if "|" in title else None


def read_bread_and_beyond(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    drafts: list[MenuItemDraft] = []
    for first in source.menu_urls:
        url: str | None = first
        for _ in range(MAX_PAGES):
            if url is None:
                break
            page = Selector(client.fetch(url).text, url=url)
            category = _category(page)
            for card in page.css(".product-details"):
                names = card.css(".product-name")
                prices = card.css(".product-price ins.new-price")
                if not names or not prices:
                    continue
                line = prices[0].get_all_text(strip=True)
                if "tk" not in line.lower():
                    raise MenuReadError(f"{url}: a price without 'Tk': {line!r}")
                name = names[0].get_all_text(strip=True)
                drafts.append(MenuItemDraft(category, name, None, None, parse_price_bdt(line), url))
            following = page.css('a[rel="next"]')
            url = str(following[0].attrib.get("href") or "") or None if following else None
        else:
            if url is not None:
                raise MenuReadError(f"{first} has more than {MAX_PAGES} pages")
    return drafts
