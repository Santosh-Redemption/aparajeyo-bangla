"""Wikimedia Commons & Wikidata API client and tag parser for free Travel photos."""

from __future__ import annotations

import hashlib
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import quote, unquote

import httpx

from travel_photo_sync.license import PhotoCredit, PhotoRejected, credit_from_extmetadata

COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
USER_AGENT = "AparajeyoTravelSync/0.1 (+https://aparajeyo.com)"
THUMBNAIL_WIDTH = 2048
MIN_PHOTO_WIDTH = 320
PHOTO_MAX_BYTES_DEFAULT = 10 * 1024 * 1024

ALLOWED_MIME_TYPES: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}


@dataclass(frozen=True)
class CommonsImageInfo:
    title: str
    source_page_url: str
    download_url: str
    width: int
    height: int
    mime: str
    extmetadata: Mapping[str, Any]


@dataclass(frozen=True)
class DownloadedPhoto:
    body: bytes
    mime: str
    ext: str
    sha256: str


@dataclass(frozen=True)
class VerifiedCommonsPhoto:
    title: str
    body: bytes
    mime: str
    ext: str
    sha256: str
    width: int
    height: int
    credit: PhotoCredit


class CommonsClient(Protocol):
    def get_image_info(self, title: str) -> CommonsImageInfo | None:
        """Fetch file metadata and download candidate URL for a Commons `File:` title."""
        ...

    def list_category_files(self, category_title: str, *, limit: int = 10) -> list[str]:
        """List `File:` titles inside a Wikimedia Commons `Category:`."""
        ...

    def get_wikidata_image(self, qid: str) -> str | None:
        """Resolve Wikidata P18 image filename (`File:...`) for a Q-ID."""
        ...

    def download_bytes(self, url: str) -> DownloadedPhoto:
        """Download raw photo bytes, enforcing max byte limit and MIME checks."""
        ...


def canonical_file_page_url(title: str) -> str:
    """Build canonical `https://commons.wikimedia.org/wiki/File:...` attribution URL."""
    stripped = title.strip()
    if stripped.lower().startswith("file:"):
        stripped = stripped[5:].strip()
    underscored = stripped.replace(" ", "_")
    return f"https://commons.wikimedia.org/wiki/File:{quote(underscored, safe='()_.-~')}"


def normalize_file_title(raw_title: str) -> str | None:
    """Normalize a Commons `File:` title (accepting raw filenames or Commons wiki URLs)."""
    cleaned = raw_title.strip()
    if not cleaned:
        return None
    if "commons.wikimedia.org/wiki/" in cleaned:
        suffix = cleaned.split("commons.wikimedia.org/wiki/", 1)[1]
        cleaned = unquote(suffix.split("#", 1)[0].split("?", 1)[0]).strip()
    if cleaned.lower().startswith("category:"):
        return None
    if cleaned.lower().startswith("file:"):
        name = cleaned[5:].strip()
        return f"File:{name}" if name else None
    if cleaned.startswith(("http://", "https://")):
        return None
    return f"File:{cleaned}"


def _detect_image_mime(body: bytes, header_mime: str) -> str:
    norm_header = header_mime.split(";")[0].strip().lower()
    if norm_header in ALLOWED_MIME_TYPES:
        return norm_header
    if body.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if body.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(body) >= 12 and body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "image/webp"
    return norm_header


class HttpCommonsClient:
    """HTTP client for Wikimedia Commons & Wikidata APIs with polite throttling."""

    def __init__(
        self,
        *,
        user_agent: str = USER_AGENT,
        max_bytes: int = PHOTO_MAX_BYTES_DEFAULT,
        min_interval: float = 0.0,
        timeout: float = 20.0,
    ) -> None:
        self._max_bytes = max_bytes
        self._min_interval = min_interval
        self._next_request_at = 0.0
        self._http = httpx.Client(
            headers={"User-Agent": user_agent},
            timeout=timeout,
            follow_redirects=True,
        )

    def __enter__(self) -> HttpCommonsClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()

    def _throttle(self) -> None:
        if self._min_interval <= 0:
            return
        now = time.monotonic()
        wait = self._next_request_at - now
        if wait > 0:
            time.sleep(wait)
        self._next_request_at = time.monotonic() + self._min_interval

    def _get_json(self, url: str, params: Mapping[str, str]) -> dict[str, Any]:
        self._throttle()
        resp = self._http.get(url, params=params)
        resp.raise_for_status()
        payload: dict[str, Any] = resp.json()
        if "error" in payload:
            code = payload["error"].get("code")
            raise RuntimeError(f"Wikimedia API error: {code}")
        return payload

    def get_image_info(self, title: str) -> CommonsImageInfo | None:
        norm = normalize_file_title(title)
        if norm is None:
            return None
        body = self._get_json(
            COMMONS_API,
            {
                "action": "query",
                "titles": norm,
                "prop": "imageinfo",
                "iiprop": "url|size|mime|sha1|extmetadata",
                "iiurlwidth": str(THUMBNAIL_WIDTH),
                "format": "json",
                "formatversion": "2",
            },
        )
        pages = body.get("query", {}).get("pages", [])
        for page in pages:
            for info in page.get("imageinfo", []):
                download_url = str(info.get("thumburl") or info.get("url") or "").strip()
                if not download_url:
                    return None
                resolved_title = str(page.get("title") or norm)
                width = int(info.get("thumbwidth") or info.get("width") or 0)
                height = int(info.get("thumbheight") or info.get("height") or 0)
                extmetadata = info.get("extmetadata")
                return CommonsImageInfo(
                    title=resolved_title,
                    source_page_url=canonical_file_page_url(resolved_title),
                    download_url=download_url,
                    width=width,
                    height=height,
                    mime=str(info.get("mime") or "").strip().lower(),
                    extmetadata=extmetadata if isinstance(extmetadata, Mapping) else {},
                )
        return None

    def list_category_files(self, category_title: str, *, limit: int = 10) -> list[str]:
        cleaned = category_title.strip()
        if not cleaned.lower().startswith("category:"):
            cleaned = f"Category:{cleaned}"
        body = self._get_json(
            COMMONS_API,
            {
                "action": "query",
                "list": "categorymembers",
                "cmtitle": cleaned,
                "cmtype": "file",
                "cmlimit": str(limit),
                "format": "json",
                "formatversion": "2",
            },
        )
        members = body.get("query", {}).get("categorymembers", [])
        titles: list[str] = []
        for member in members:
            raw_title = member.get("title")
            if isinstance(raw_title, str):
                norm = normalize_file_title(raw_title)
                if norm is not None:
                    titles.append(norm)
        return titles

    def get_wikidata_image(self, qid: str) -> str | None:
        cleaned = qid.strip().upper()
        if not cleaned.startswith("Q") or not cleaned[1:].isdigit():
            return None
        body = self._get_json(
            WIKIDATA_API,
            {
                "action": "wbgetclaims",
                "entity": cleaned,
                "property": "P18",
                "format": "json",
            },
        )
        claims = body.get("claims", {}).get("P18", [])
        if not claims:
            return None
        filename = claims[0].get("mainsnak", {}).get("datavalue", {}).get("value")
        return normalize_file_title(filename) if isinstance(filename, str) else None

    def download_bytes(self, url: str) -> DownloadedPhoto:
        self._throttle()
        buf = bytearray()
        with self._http.stream("GET", url) as resp:
            resp.raise_for_status()
            header_mime = resp.headers.get("Content-Type", "")
            for chunk in resp.iter_bytes():
                buf += chunk
                if len(buf) > self._max_bytes:
                    raise PhotoRejected("too_large")
        body = bytes(buf)
        mime = _detect_image_mime(body, header_mime)
        ext = ALLOWED_MIME_TYPES.get(mime)
        if ext is None:
            raise PhotoRejected("unsupported_type")
        sha256 = hashlib.sha256(body).hexdigest()
        return DownloadedPhoto(body=body, mime=mime, ext=ext, sha256=sha256)


def extract_commons_titles(
    tags: Mapping[str, Any],
    commons: CommonsClient,
    *,
    max_titles: int = 10,
) -> list[str]:
    """Extract ordered distinct Commons `File:` candidate titles from place tags."""
    ordered: list[str] = []
    seen_norm: set[str] = set()

    def add_title(raw: str | None) -> None:
        if not raw:
            return
        norm = normalize_file_title(raw)
        if norm is None:
            return
        dedup_key = norm.replace("_", " ").lower()
        if dedup_key not in seen_norm and len(ordered) < max_titles:
            seen_norm.add(dedup_key)
            ordered.append(norm)

    wc_raw = str(tags.get("wikimedia_commons") or "").strip()
    if wc_raw:
        if wc_raw.lower().startswith("category:"):
            for member_title in commons.list_category_files(wc_raw, limit=max_titles):
                add_title(member_title)
        else:
            for part in wc_raw.split(";"):
                add_title(part)

    extra_raw = tags.get("wikimedia_commons_candidates")
    if isinstance(extra_raw, (list, tuple)):
        for item in extra_raw:
            add_title(str(item))

    image_raw = str(tags.get("image") or "").strip()
    if image_raw:
        add_title(image_raw)

    qid_raw = str(tags.get("wikidata") or "").strip()
    if qid_raw:
        p18_title = commons.get_wikidata_image(qid_raw)
        add_title(p18_title)

    return ordered


def fetch_verified_commons_photo(
    title: str,
    commons: CommonsClient,
) -> VerifiedCommonsPhoto:
    """Resolve metadata, enforce free-license + minimum width, download bytes, and hash."""
    info = commons.get_image_info(title)
    if info is None:
        raise PhotoRejected("file_not_found")
    if info.width < MIN_PHOTO_WIDTH or info.height <= 0:
        raise PhotoRejected("below_min_width")
    credit = credit_from_extmetadata(info.extmetadata, info.source_page_url)
    downloaded = commons.download_bytes(info.download_url)
    return VerifiedCommonsPhoto(
        title=info.title,
        body=downloaded.body,
        mime=downloaded.mime,
        ext=downloaded.ext,
        sha256=downloaded.sha256,
        width=info.width,
        height=info.height,
        credit=credit,
    )
