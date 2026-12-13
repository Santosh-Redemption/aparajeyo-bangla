"""Pure category and cuisine classification for OSM and Overture records (Guide §5.2-5.3)."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

# Bangla letters include combining vowel signs, so a word ends only at a space or punctuation.
_WORD_SEPARATORS = re.compile(r"[\s\-\u2013\u2014,.;:/()|।]+")


def extract_cuisines(search_blob: str, category: str, cmap: dict[str, Any]) -> list[str]:
    cuisines: list[str] = []
    for slug, keywords in cmap["cuisine_keywords"].items():
        if any(kw in search_blob for kw in keywords):
            cuisines.append(slug)
    if category == "sweets_bakery" and "mishti" not in cuisines:
        cuisines.append("mishti")
    return cuisines or ["other"]


def classify_osm_tags(tags: dict[str, str], cmap: dict[str, Any]) -> tuple[str | None, list[str]]:
    amenity = (tags.get("amenity") or "").strip().lower()
    shop = (tags.get("shop") or "").strip().lower()
    cuisine_raw = (tags.get("cuisine") or "").strip().lower()
    vending = (tags.get("vending") or "").strip().lower()
    name_blob = " ".join(
        filter(None, [tags.get("name"), tags.get("name:en"), tags.get("name:bn"), cuisine_raw])
    ).lower()

    category: str | None = None
    if amenity == "cafe":
        category = (
            "tea_stall"
            if ("tea" in cuisine_raw or any(kw in name_blob for kw in cmap["tea_keywords"]))
            else "cafe"
        )
    elif amenity in cmap["osm_amenity_map"]:
        if (
            amenity == "street_vendor"
            and not cuisine_raw
            and not _sells_street_food(name_blob, cmap)
        ):
            category = None
        else:
            category = cmap["osm_amenity_map"][amenity]
    elif shop in cmap["osm_shop_map"]:
        # A drinks shop is food only when it says what it serves.
        if shop != "beverages" or cuisine_raw:
            category = cmap["osm_shop_map"][shop]
    elif (amenity == "vending_machine" and vending == "food") or (shop == "kiosk" and cuisine_raw):
        category = "street_food"

    if category is None:
        return None, []
    if any(kw in cuisine_raw for kw in ("sweets", "mishti")):
        category = "sweets_bakery"
    elif "dessert" in cuisine_raw and category == "other":
        category = "dessert"

    return category, extract_cuisines(f"{cuisine_raw} {name_blob}", category, cmap)


def _sells_street_food(name_blob: str, cmap: dict[str, Any]) -> bool:
    """NFC on both sides: Bangla letters such as ড় have more than one encoding. Keywords match
    anywhere in the name; street-vendor words only as a whole word."""
    name = unicodedata.normalize("NFC", name_blob)
    keywords = ["food", *cmap["street_vendor_keywords"]]
    if any(unicodedata.normalize("NFC", keyword) in name for keyword in keywords):
        return True
    words = set(_WORD_SEPARATORS.split(name))
    return any(unicodedata.normalize("NFC", word) in words for word in cmap["street_vendor_words"])


def classify_overture_row(
    row: dict[str, Any], cmap: dict[str, Any]
) -> tuple[str | None, list[str]]:
    tax = row.get("taxonomy") or {}
    primary = (tax.get("primary") or "").lower()
    hierarchy = [h.lower() for h in (tax.get("hierarchy") or [])]
    alternates = [a.lower() for a in (tax.get("alternates") or [])]
    basic = (row.get("basic_category") or "").lower()

    candidates = [primary, basic, *alternates, *hierarchy]
    ovt_map = cmap["overture_category_map"]
    category: str | None = None
    for c in candidates:
        if c in ovt_map:
            category = ovt_map[c]
            break

    if not category:
        fallback = cmap["overture_fallback_map"]
        category = next((fallback[h] for h in hierarchy if h in fallback), None)

    if not category:
        return None, []

    blob = " ".join(candidates)
    return category, extract_cuisines(blob, category, cmap)


# The root of Foursquare's food categories (v0.6 B-4).
FOURSQUARE_FOOD_ROOT = "Dining and Drinking"
_FSQ_LEVEL = " > "


def foursquare_food_label(label: str, cmap: dict[str, Any]) -> str | None:
    """The category of one fsq_category_labels entry: its longest whole-level prefix in
    foursquare_category_map, or None."""
    levels = label.split(_FSQ_LEVEL)
    for depth in range(len(levels), 0, -1):
        category = cmap["foursquare_category_map"].get(_FSQ_LEVEL.join(levels[:depth]))
        if category:
            return str(category)
    return None


def classify_foursquare_row(
    labels: list[str], name: str | None, cmap: dict[str, Any]
) -> tuple[str | None, list[str]]:
    """The category of the first label that maps, and the cuisines its labels and name suggest."""
    for label in labels:
        category = foursquare_food_label(label, cmap)
        if category:
            blob = " ".join([*labels, name or ""]).lower()
            return category, extract_cuisines(blob, category, cmap)
    return None, []
