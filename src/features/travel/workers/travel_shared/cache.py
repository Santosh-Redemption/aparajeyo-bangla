"""Valkey cache invalidation helper for Travel workers."""

from __future__ import annotations

from contextlib import closing

from valkey import Valkey


def get_travel_epoch(valkey_url: str, *, key_prefix: str = "") -> int:
    """Read the current Travel API cache epoch from Valkey (returns 0 if unset)."""
    with closing(Valkey.from_url(valkey_url)) as client:
        raw = client.get(f"{key_prefix}travel:epoch")
        if raw is None:
            return 0
        if isinstance(raw, (int, bytes, str)):
            return int(raw)
        raise TypeError(f"Unexpected Valkey GET result type: {type(raw).__name__}")


def bump_travel_epoch(valkey_url: str, *, key_prefix: str = "") -> int:
    """Increment the Travel API cache epoch in Valkey and return the new epoch integer."""
    with closing(Valkey.from_url(valkey_url)) as client:
        raw = client.incr(f"{key_prefix}travel:epoch")
        if isinstance(raw, (int, bytes, str)):
            return int(raw)
        raise TypeError(f"Unexpected Valkey INCR result type: {type(raw).__name__}")
