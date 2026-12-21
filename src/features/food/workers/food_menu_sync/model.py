"""Menu items: what a reader drafts, and what passes into menu_items (ADR-F15: facts only)."""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass

from food_shared.bangla_norm import (
    contains_bengali,
    contains_latin,
    normalize_bangla,
    normalize_text,
    transliterate_bn_for_matching,
)

PRICE_MIN, PRICE_MAX = 10, 50_000
NAME_MIN, NAME_MAX = 2, 120
OPTION_MAX = 40
CATEGORY_MAX = 60
SERVINGS_MAX = 50

_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
# Currency words and marks around a price: "৳ 1,599", "399 TK", "৩৩০/-", "200 টাকা".
_CURRENCY = re.compile(r"৳|\btk\b\.?|\bbdt\b|টাকা|/-", re.IGNORECASE)
_PRICE = re.compile(r"(\d+)(?:\.0+)?")
_BENGALI_LETTER = re.compile(r"[\u0980-\u09FF]")
_LATIN_LETTER = re.compile(r"[A-Za-z]")


@dataclass(frozen=True)
class MenuItemDraft:
    """One priced row as a reader found it, before validation."""

    category: str | None
    name: str
    option: str | None
    servings: int | None
    price_bdt: int | None
    source_url: str
    # The allowlist outlet key, for readers of per-outlet menus; None for a brand's menu.
    outlet: str | None = None


@dataclass(frozen=True)
class MenuItem:
    """A valid item, with the keys the API searches by (built here, never in TypeScript)."""

    item_key: str
    category: str | None
    dish_name_en: str | None
    dish_name_bn: str | None
    dish_name_norm: str
    dish_name_roman: str | None
    option: str | None
    servings: int | None
    price_bdt: int
    source_url: str


def parse_price_bdt(text: str) -> int | None:
    """Whole taka from a price as menus write it, Bangla digits included; None when it is not one
    price ("৳ 330 - 930" is not)."""
    plain = _CURRENCY.sub(" ", text.translate(_BN_DIGITS)).replace(",", "").strip()
    found = _PRICE.fullmatch(plain)
    return int(found.group(1)) if found else None


def _clean(text: str | None) -> str | None:
    if text is None:
        return None
    cleaned = " ".join(unicodedata.normalize("NFC", text).split())
    return cleaned or None


def _script_of(name: str) -> str:
    """ "bn" or "en": the script of the name's first letter."""
    first = next(
        (ch for ch in name if _BENGALI_LETTER.fullmatch(ch) or _LATIN_LETTER.fullmatch(ch)), ""
    )
    return "bn" if _BENGALI_LETTER.fullmatch(first) else "en"


def to_item(draft: MenuItemDraft) -> MenuItem | None:
    """The valid item, or None when the draft breaks a rule of spec §6.3."""
    name = _clean(draft.name)
    option = _clean(draft.option)
    category = _clean(draft.category)
    price = draft.price_bdt
    if name is None or not NAME_MIN <= len(name) <= NAME_MAX:
        return None
    if price is None or not PRICE_MIN <= price <= PRICE_MAX:
        return None
    if option is not None and len(option) > OPTION_MAX:
        return None
    if draft.servings is not None and not 1 <= draft.servings <= SERVINGS_MAX:
        return None
    if not draft.source_url.startswith("https://"):
        return None
    if category is not None and len(category) > CATEGORY_MAX:
        category = None
    bengali = contains_bengali(name)
    is_bn = bengali and (not contains_latin(name) or _script_of(name) == "bn")
    norm = normalize_text(name)
    if not norm:
        return None
    key = "|".join((normalize_text(category), norm, normalize_text(option)))
    return MenuItem(
        item_key=hashlib.sha1(key.encode("utf-8")).hexdigest(),  # noqa: S324 (an identity, not a secret)
        category=category,
        dish_name_en=None if is_bn else normalize_bangla(name),
        dish_name_bn=normalize_bangla(name) if is_bn else None,
        dish_name_norm=norm,
        dish_name_roman=transliterate_bn_for_matching(name) if bengali else None,
        option=option,
        servings=draft.servings,
        price_bdt=price,
        source_url=draft.source_url,
    )
