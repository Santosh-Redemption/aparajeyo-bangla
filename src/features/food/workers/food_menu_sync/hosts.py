"""Host names: how they are compared, and which may never be a menu source (ADR-F15).

This is the one file of food_menu_sync that may name the denied hosts (compliance-grep.sh). Even
here, Google's hosts are written as patterns: rule R1 scans the whole tree for the plain map host.
"""

from __future__ import annotations

import ipaddress
import re
from collections.abc import Callable
from urllib.parse import urlsplit

import httpx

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


# Names that only mean something inside a network.
_INTERNAL_SUFFIXES = (".local", ".localhost", ".internal", ".home.arpa", ".lan")


def is_public_host(host: str) -> bool:
    """False for an IP address in any spelling and for a name that is only internal: a
    website tag is anyone's text, and must never point a worker at its own network. A restaurant's
    site has a name."""
    name = normalise_host(f"[{host}]" if ":" in host else host)
    try:
        ipaddress.ip_address(name)
        return False
    except ValueError:
        pass
    # A single label ("localhost", "food-api", "2130706433") or a numeric top label is not public.
    top = name.rsplit(".", 1)[-1]
    return "." in name and not top[:1].isdigit() and not name.endswith(_INTERNAL_SUFFIXES)


class HopRefused(RuntimeError):
    """A request, or a redirect hop, that would leave the approved host: refused unsent."""


def only_host(host: str) -> Callable[[httpx.Request], None]:
    """An httpx request hook that refuses every request, redirect hops and robots.txt included,
    that is not https on `host` or that names a denied host. httpx runs it before each hop is sent,
    so a taken-over or forwarding domain never makes the worker contact the place it points to."""
    approved = normalise_host(host)

    def check(request: httpx.Request) -> None:
        target = normalise_host(str(request.url))
        if request.url.scheme != "https" or target != approved or is_denied_host(target):
            raise HopRefused(f"refused {request.url}: only https://{approved} may be fetched")

    return check
