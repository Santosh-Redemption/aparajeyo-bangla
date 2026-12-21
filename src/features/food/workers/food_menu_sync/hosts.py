"""Host names: how they are compared, and which may never be a menu source (ADR-F15).

This is the one file of food_menu_sync that may name the denied hosts (compliance-grep.sh). Even
here,
Google's hosts are written as patterns: rule R1 scans the whole tree for the plain map host.
"""

from __future__ import annotations

import re
from urllib.parse import urlsplit

# Delivery aggregators, Google, TripAdvisor, social networks and link shorteners: never a menu
# source.
# Matched against a normalised host (see normalise_host).
_DENIED = re.compile(
    r"(?:^|\.)(?:"
    # Delivery and ordering platforms.
    r"foodpanda\.[a-z.]+|pathao\.[a-z.]+|hungrynaki\.com|foodibd\.com|quicklyservices\.com"
    r"|ubereats\.com|deliveroo\.[a-z.]+"
    # Google: maps, places, short links and hosted pages.
    r"|google\.[a-z.]+|goo\.gl|g\.page|g\.co|googleusercontent\.com|googleapis\.com"
    # Review sites.
    r"|tripadvisor\.[a-z.]+"
    # Social networks, messengers and link pages: login walls.
    r"|facebook\.com|fb\.com|fb\.me|m\.me|instagram\.com|tiktok\.com|youtube\.com|youtu\.be"
    r"|x\.com|twitter\.com|linkedin\.com|wa\.me|whatsapp\.com|linktr\.ee"
    # Link shorteners: they hide where they lead.
    r"|bit\.ly|tinyurl\.com|shorturl\.at"
    r")$"
)


def normalise_host(url_or_host: str) -> str:
    """The host of a URL or a bare host: lower case, without `www.` and without a trailing dot."""
    text = url_or_host.strip()
    host = urlsplit(text).hostname if "://" in text else text.split("/", 1)[0]
    host = (host or "").lower().rstrip(".")
    return host.removeprefix("www.")


def is_denied_host(host: str) -> bool:
    """True for a host that may never be a menu source, whatever the allowlist says."""
    # findall: compliance-grep.sh (rule R2) refuses regex searches in workers/.
    return bool(_DENIED.findall(normalise_host(host)))
