"""One reader per menu format (spec §6.2). A reader returns drafts or raises MenuReadError; the
gates in food_menu_sync.sync decide what is stored."""

from __future__ import annotations

from collections.abc import Callable, Mapping

from food_menu_sync.allowlist import MenuSourceConfig
from food_menu_sync.model import MenuItemDraft
from food_menu_sync.readers.base import ApprovedClient, MenuReadError
from food_menu_sync.readers.kacchi_bhai import read_kacchi_bhai

MenuReader = Callable[[ApprovedClient, MenuSourceConfig], list[MenuItemDraft]]

READERS: Mapping[str, MenuReader] = {
    "kacchi_bhai": read_kacchi_bhai,
}

__all__ = ["READERS", "ApprovedClient", "MenuReadError", "MenuReader"]
