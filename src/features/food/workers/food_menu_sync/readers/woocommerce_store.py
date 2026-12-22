"""Generic reader: the WooCommerce Store API (`/wp-json/wc/store/v1/products`), public JSON.

Products are read page by page (`per_page=100`) until an empty page. Variable products list their
variations with structured attributes, but without prices: the prices come from one more paged list,
`type=variation`, instead of one request per variation. Every price must be in BDT; any other
currency fails the source. `currency_minor_unit` is respected. Only names, categories, options and
prices are kept: descriptions and images are never read (ADR-F15).
"""

from __future__ import annotations

import html
import json
import re
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.hosts import normalise_host
from food_menu_sync.model import PRICE_MIN, MenuItemDraft
from food_menu_sync.readers.base import ApprovedClient, MenuReadError

PER_PAGE = 100
# More pages than any restaurant needs: a site that never returns an empty page fails the source.
MAX_PAGES = 20
# Store attribute terms such as "1:3" (one order for three people) give the servings.
_PERSONS = re.compile(r"1:(\d{1,2})")


def _pages(client: ApprovedClient, url: str, query: str) -> Iterator[dict[str, Any]]:
    for page in range(1, MAX_PAGES + 1):
        text = client.fetch(f"{url}?{query}per_page={PER_PAGE}&page={page}").text
        try:
            found = json.loads(text)
        except ValueError as exc:
            raise MenuReadError(f"{url} page {page} is not JSON") from exc
        if not isinstance(found, list):
            raise MenuReadError(f"{url} page {page} is not a product list")
        if not found:
            return
        for product in found:
            if isinstance(product, dict):
                yield product
    raise MenuReadError(f"{url} returned more than {MAX_PAGES} pages")


def _price(product: dict[str, Any]) -> int | None:
    prices = product.get("prices")
    if not isinstance(prices, dict):
        return None
    if prices.get("currency_code") != "BDT":
        raise MenuReadError(
            f"product {product.get('id')} is priced in {prices.get('currency_code')}"
        )
    minor = prices.get("currency_minor_unit")
    amount = prices.get("price")
    if not isinstance(minor, int) or not isinstance(amount, str) or not amount.isdigit():
        return None
    whole, cents = divmod(int(amount), 10**minor)
    return whole if cents == 0 else None


def _text(value: object) -> str | None:
    return html.unescape(value).strip() or None if isinstance(value, str) else None


def _category(product: dict[str, Any]) -> str | None:
    categories = product.get("categories")
    if isinstance(categories, list) and categories and isinstance(categories[0], dict):
        return _text(categories[0].get("name"))
    return None


def _term_names(product: dict[str, Any]) -> dict[tuple[str, str], str]:
    """(attribute name, term slug) to the term's own name: a variation names terms by slug."""
    names: dict[tuple[str, str], str] = {}
    for attribute in product.get("attributes") or []:
        for term in attribute.get("terms") or []:
            names[(str(attribute.get("name")), str(term.get("slug")))] = str(term.get("name"))
    return names


def _option(
    attributes: list[dict[str, Any]], terms: dict[tuple[str, str], str]
) -> tuple[str | None, int | None]:
    """The variation's option text and servings: "1:3" reads "3 persons"."""
    parts: list[str] = []
    servings = None
    for attribute in attributes:
        name, value = str(attribute.get("name")), str(attribute.get("value"))
        value = html.unescape(terms.get((name, value), value)).strip()
        persons = _PERSONS.fullmatch(value)
        if persons:
            servings = int(persons.group(1))
            value = "1 person" if servings == 1 else f"{servings} persons"
        if value:
            parts.append(value)
    return (", ".join(parts) or None), servings


def read_woocommerce_store(client: ApprovedClient, source: MenuSourceConfig) -> list[MenuItemDraft]:
    url = source.menu_urls[0]
    products = list(_pages(client, url, ""))
    variable = [p for p in products if p.get("type") == "variable" and p.get("variations")]
    priced = {}
    if variable:
        priced = {v.get("id"): _price(v) for v in _pages(client, url, "type=variation&")}
    drafts: list[MenuItemDraft] = []
    for product in products:
        name = _text(product.get("name")) or ""
        category = _category(product)
        link = product.get("permalink")
        on_host = isinstance(link, str) and normalise_host(link) == normalise_host(source.host)
        page = link if on_host and isinstance(link, str) else url
        if product.get("type") != "variable":
            drafts.append(MenuItemDraft(category, name, None, None, _price(product), page))
            continue
        terms = _term_names(product)
        variants = []
        for variation in product.get("variations") or []:
            option, servings = _option(variation.get("attributes") or [], terms)
            price = priced.get(variation.get("id"))
            variants.append(MenuItemDraft(category, name, option, servings, price, page))
        drafts += _one_price_is_one_item(variants)
    return drafts


def _one_price_is_one_item(variants: list[MenuItemDraft]) -> list[MenuItemDraft]:
    """Variations that all cost the same are add-on choices ("With, Cheese", "Without, Tomato"),
    not portions: they become one item without an option. Unpriced variations stay as they are, so
    validation still drops and counts them."""
    valid = [v for v in variants if v.price_bdt is not None and v.price_bdt >= PRICE_MIN]
    if len(valid) < 2 or len({v.price_bdt for v in valid}) != 1 or any(v.servings for v in valid):
        return variants
    first = valid[0]
    return [replace(first, option=None), *(v for v in variants if v not in valid)]
