"""Strict Wikimedia Commons free-license verification and HTML credit sanitization."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any

# Matches Postgres `place_photos_license_chk` in 0002_place_photos_per_place.sql.
DB_ALLOWED_LICENSE_RE = re.compile(
    r"^(CC0( 1\.0)?|Public domain|PD(-[A-Za-z0-9.-]+)?"
    r"|CC BY(-SA)? (1\.0|2\.0|2\.5|3\.0|4\.0)( [a-z]{2,4})?)$"
)

_PD_ALIASES = frozenset({"public domain", "pdm", "cc-pd-mark", "pd-mark", "cc0 pdm"})
_PD_PREFIX_RE = re.compile(r"^PD(-[A-Za-z0-9.-]+)?$")
_CC0_RE = re.compile(r"^CC0(?: 1\.0)?(?:\s+Universal)?$", re.IGNORECASE)
_CC_BY_RE = re.compile(
    r"^CC[-\s]BY(-SA)?[-\s](1\.0|2\.0|2\.5|3\.0|4\.0)(?:[-\s]([a-z]{2,4}))?$",
    re.IGNORECASE,
)

DEFAULT_LICENSE_URLS: dict[str, str] = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
}


class PhotoRejected(RuntimeError):
    """Raised when a Wikimedia photo fails licensing, metadata, or technical checks."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class _PlainTextExtractor(HTMLParser):
    _SEPARATING = frozenset({"br", "div", "li", "p", "table", "td", "th", "tr", "ul", "ol"})
    _UNSEEN = frozenset({"script", "style"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._unseen = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self._UNSEEN:
            self._unseen += 1
        elif tag in self._SEPARATING:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag in self._UNSEEN and self._unseen > 0:
            self._unseen -= 1
        elif tag in self._SEPARATING:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        if self._unseen == 0:
            self.parts.append(data)


def plain_text(value: str | None) -> str:
    """Strip HTML tags cleanly while collapsing internal whitespace."""
    if not value:
        return ""
    extractor = _PlainTextExtractor()
    extractor.feed(value)
    extractor.close()
    return " ".join("".join(extractor.parts).split())


def canonicalize_free_license(raw_license: str | None) -> str | None:
    """Return canonical DB-safe license string if strictly free, else `None`."""
    cleaned = " ".join((raw_license or "").split()).strip()
    if not cleaned:
        return None
    lowered = cleaned.lower()

    # Reject restrictive / copyrighted markers explicitly before pattern checks.
    if any(
        blocked in lowered
        for blocked in (
            "non-commercial",
            "noncommercial",
            "-nc",
            "by-nc",
            " by nc",
            "-nd",
            "by-nd",
            " by nd",
            "noderivs",
            "no-derivatives",
            "fair use",
            "copyright",
            "all rights reserved",
        )
    ):
        return None

    if lowered in _PD_ALIASES:
        return "Public domain"

    if _CC0_RE.fullmatch(cleaned):
        return "CC0 1.0" if "1.0" in cleaned else "CC0"

    if _PD_PREFIX_RE.fullmatch(cleaned):
        return cleaned

    cc_match = _CC_BY_RE.fullmatch(cleaned)
    if cc_match:
        sa = "-SA" if cc_match.group(1) else ""
        version = cc_match.group(2)
        jurisdiction = f" {cc_match.group(3).lower()}" if cc_match.group(3) else ""
        canonical = f"CC BY{sa} {version}{jurisdiction}"
        if DB_ALLOWED_LICENSE_RE.fullmatch(canonical):
            return canonical

    return None


def _default_cc_license_url(canonical_license: str) -> str:
    if canonical_license in DEFAULT_LICENSE_URLS:
        return DEFAULT_LICENSE_URLS[canonical_license]
    if canonical_license.startswith("PD"):
        return "https://creativecommons.org/publicdomain/mark/1.0/"
    parts = canonical_license.split()
    if len(parts) >= 3 and parts[0] == "CC" and parts[1].startswith("BY"):
        slug = parts[1].lower()
        version = parts[2]
        if len(parts) == 4:
            return f"https://creativecommons.org/licenses/{slug}/{version}/{parts[3]}/"
        return f"https://creativecommons.org/licenses/{slug}/{version}/"
    return "https://creativecommons.org/publicdomain/mark/1.0/"


@dataclass(frozen=True)
class LicenseDecision:
    allowed: bool
    canonical_license: str | None
    canonical_license_url: str | None
    author: str | None
    reject_reason: str | None = None


@dataclass(frozen=True)
class PhotoCredit:
    author: str
    license: str
    license_url: str
    source_page_url: str


def verify_free_license(
    license_name: str | None,
    author: str | None,
    *,
    non_free: str | None = None,
    license_url: str | None = None,
) -> LicenseDecision:
    """Validate license and credit against Travel's strict free-license allowlist."""
    cleaned_license = " ".join((license_name or "").split()).strip()
    if not cleaned_license:
        return LicenseDecision(
            allowed=False,
            canonical_license=None,
            canonical_license_url=None,
            author=None,
            reject_reason="missing_license",
        )

    if (non_free or "").strip().lower() == "true":
        return LicenseDecision(
            allowed=False,
            canonical_license=None,
            canonical_license_url=None,
            author=None,
            reject_reason="non_free_license",
        )

    canonical = canonicalize_free_license(cleaned_license)
    if canonical is None:
        return LicenseDecision(
            allowed=False,
            canonical_license=None,
            canonical_license_url=None,
            author=None,
            reject_reason="non_free_license",
        )

    cleaned_author = plain_text(author)[:200].strip()
    if not cleaned_author:
        return LicenseDecision(
            allowed=False,
            canonical_license=canonical,
            canonical_license_url=None,
            author=None,
            reject_reason="missing_author",
        )

    url_clean = (license_url or "").strip()
    resolved_url = (
        url_clean
        if url_clean.startswith(("https://", "http://"))
        else _default_cc_license_url(canonical)
    )
    return LicenseDecision(
        allowed=True,
        canonical_license=canonical,
        canonical_license_url=resolved_url,
        author=cleaned_author,
        reject_reason=None,
    )


def credit_from_extmetadata(
    extmetadata: Mapping[str, Any],
    source_page_url: str,
) -> PhotoCredit:
    """Extract verified attribution metadata from Wikimedia `extmetadata`."""

    def meta_text(key: str) -> str:
        entry = extmetadata.get(key)
        if isinstance(entry, Mapping):
            return plain_text(str(entry.get("value") or ""))
        return ""

    raw_non_free: str | None = None
    non_free_entry = extmetadata.get("NonFree")
    if isinstance(non_free_entry, Mapping) and non_free_entry.get("value") is not None:
        raw_non_free = str(non_free_entry.get("value"))

    decision = verify_free_license(
        meta_text("LicenseShortName"),
        meta_text("Artist"),
        non_free=raw_non_free,
        license_url=meta_text("LicenseUrl"),
    )
    if not decision.allowed or not decision.canonical_license or not decision.author:
        raise PhotoRejected(decision.reject_reason or "non_free_license")

    if not source_page_url.startswith("https://commons.wikimedia.org/wiki/File:"):
        raise PhotoRejected("invalid_source_page_url")

    resolved_url = decision.canonical_license_url or _default_cc_license_url(
        decision.canonical_license
    )
    return PhotoCredit(
        author=decision.author,
        license=decision.canonical_license,
        license_url=resolved_url,
        source_page_url=source_page_url,
    )
