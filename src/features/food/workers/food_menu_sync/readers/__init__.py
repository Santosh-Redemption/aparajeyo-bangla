"""One reader per menu format (spec §6.2). A reader returns drafts or raises MenuReadError; the
gates in food_menu_sync.sync decide what is stored."""

from __future__ import annotations

from collections.abc import Callable, Mapping

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft
from food_menu_sync.readers.base import ApprovedClient, MenuReadError
from food_menu_sync.readers.food_garden import read_food_garden
from food_menu_sync.readers.herfy import read_herfy
from food_menu_sync.readers.jsonld_menu import read_jsonld_menu
from food_menu_sync.readers.kacchi_bhai import read_kacchi_bhai
from food_menu_sync.readers.kiva_han import read_kiva_han
from food_menu_sync.readers.woocommerce_store import read_woocommerce_store

MenuReader = Callable[[ApprovedClient, MenuSourceConfig], list[MenuItemDraft]]

READERS: Mapping[str, MenuReader] = {
    "food_garden": read_food_garden,
    "herfy": read_herfy,
    "jsonld_menu": read_jsonld_menu,
    "kacchi_bhai": read_kacchi_bhai,
    "kiva_han": read_kiva_han,
    "woocommerce_store": read_woocommerce_store,
}

__all__ = ["READERS", "ApprovedClient", "MenuReadError", "MenuReader"]
