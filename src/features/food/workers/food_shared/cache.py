"""Writer side of the Valkey cache contract: bumping the epoch invalidates the API's cached
responses."""

from __future__ import annotations

import logging
from typing import cast

from valkey import Valkey

EPOCH_KEY = "food:epoch"  # must equal EPOCH_KEY in api/valkey.ts
# v0.9 (spec §9.4): bumped by a served change of community dish prices. Never moves food:epoch.
COMMUNITY_MENU_EPOCH_KEY = "food:cmenu:epoch"  # the API reads it from M2 on (api/valkey.ts)

log = logging.getLogger(__name__)


def bump_epoch(valkey: Valkey, reason: str) -> int:
    """Raises on failure: a writer must know that its change was not published."""
    epoch = cast(int, valkey.incr(EPOCH_KEY))  # typed for the async client too
    log.info("cache epoch bumped to %s (%s)", epoch, reason)
    return epoch


def bump_community_menu_epoch(valkey: Valkey, reason: str) -> int:
    """Raises on failure, like bump_epoch. It never moves food:epoch (v0.8 keys stay put)."""
    epoch = cast(int, valkey.incr(COMMUNITY_MENU_EPOCH_KEY))
    log.info("community menu epoch bumped to %s (%s)", epoch, reason)
    return epoch
