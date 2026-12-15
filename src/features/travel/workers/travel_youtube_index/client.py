"""1-unit YouTube Data API v3 client using playlistItems.list and videos.list only."""

from __future__ import annotations

import os
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from travel_shared.config import ConfigError

YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"
PAGE_SIZE = 50
BIGINT_MAX = (2**63) - 1
ISO_DURATION_RE = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")


class YouTubeApiError(RuntimeError):
    """Raised when YouTube Data API returns an error or network failure."""


class YouTubeQuotaError(YouTubeApiError):
    """Raised when the upstream YouTube API rejects with quotaExceeded / dailyLimitExceeded."""


@dataclass(frozen=True)
class PlaylistItemsPage:
    video_ids: list[str]
    next_page_token: str | None


@dataclass(frozen=True)
class YouTubeVideoMetadata:
    video_id: str
    channel_id: str
    title: str
    description: str
    published_at: str
    duration_seconds: int
    view_count: int | None
    privacy_status: str
    embeddable: bool
    is_available: bool


class YouTubeDataClient(Protocol):
    def list_playlist_items(
        self, playlist_id: str, page_token: str | None = None
    ) -> PlaylistItemsPage:
        """Fetch up to 50 items from an uploads playlist (1 quota unit)."""
        ...

    def list_videos(self, video_ids: Sequence[str]) -> list[YouTubeVideoMetadata]:
        """Fetch metadata for video IDs in <=50 chunks (1 quota unit per chunk)."""
        ...


def parse_iso8601_duration(raw_duration: str | None) -> int:
    """Parse ISO-8601 YouTube duration (`PT#H#M#S`) into whole seconds."""
    if not raw_duration:
        return 0
    match = ISO_DURATION_RE.fullmatch(raw_duration.strip())
    if match is None:
        return 0
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def load_youtube_api_key(env: Mapping[str, str] | None = None) -> str:
    """Load `YOUTUBE_API_KEY` fail-fast from environment without hardcoded defaults."""
    source = os.environ if env is None else env
    key = (source.get("TRAVEL_YOUTUBE_API_KEY") or source.get("YOUTUBE_API_KEY") or "").strip()
    if not key:
        raise ConfigError("Missing required environment variable: YOUTUBE_API_KEY")
    return key


def _parse_view_count(statistics: Mapping[str, Any]) -> int | None:
    raw = statistics.get("viewCount")
    if isinstance(raw, int):
        return raw if 0 <= raw <= BIGINT_MAX else None
    if isinstance(raw, str) and re.fullmatch(r"[0-9]+", raw):
        count = int(raw)
        return count if 0 <= count <= BIGINT_MAX else None
    return None


def _parse_video_item(item: Mapping[str, Any]) -> YouTubeVideoMetadata:
    snippet_raw = item.get("snippet")
    snippet: Mapping[str, Any] = snippet_raw if isinstance(snippet_raw, Mapping) else {}
    details_raw = item.get("contentDetails")
    details: Mapping[str, Any] = details_raw if isinstance(details_raw, Mapping) else {}
    status_raw = item.get("status")
    status: Mapping[str, Any] = status_raw if isinstance(status_raw, Mapping) else {}
    stats_raw = item.get("statistics")
    stats: Mapping[str, Any] = stats_raw if isinstance(stats_raw, Mapping) else {}

    privacy_status = str(status.get("privacyStatus") or "").strip().lower()
    embeddable = status.get("embeddable") is True
    duration_seconds = parse_iso8601_duration(
        str(details["duration"]) if details.get("duration") is not None else None
    )

    return YouTubeVideoMetadata(
        video_id=str(item["id"]),
        channel_id=str(snippet.get("channelId") or ""),
        title=str(snippet.get("title") or ""),
        description=str(snippet.get("description") or ""),
        published_at=str(snippet.get("publishedAt") or ""),
        duration_seconds=duration_seconds,
        view_count=_parse_view_count(stats),
        privacy_status=privacy_status,
        embeddable=embeddable,
        is_available=(privacy_status == "public" and embeddable),
    )


class HttpxYouTubeClient:
    """Strictly 1-unit YouTube v3 client sending `X-Goog-Api-Key` via HTTP headers only."""

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = YOUTUBE_API_BASE,
        timeout: float = 20.0,
    ) -> None:
        if not api_key.strip():
            raise ValueError("YouTube API key must not be empty")
        self._base_url = base_url.rstrip("/")
        # Always transmit API key via X-Goog-Api-Key header so query URLs/logs never leak it.
        self._http = httpx.Client(
            headers={"X-Goog-Api-Key": api_key.strip()},
            timeout=timeout,
        )

    def __enter__(self) -> HttpxYouTubeClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()

    def _get(self, resource: str, params: Mapping[str, str]) -> dict[str, Any]:
        try:
            response = self._http.get(f"{self._base_url}/{resource}", params=params)
        except httpx.TransportError as exc:
            raise YouTubeApiError(f"{resource}: transport error {type(exc).__name__}") from exc

        if not response.is_success:
            reason = _extract_error_reason(response)
            if reason in {"quotaExceeded", "dailyLimitExceeded"}:
                raise YouTubeQuotaError(f"{resource}: HTTP {response.status_code} ({reason})")
            raise YouTubeApiError(f"{resource}: HTTP {response.status_code} ({reason})")

        payload: dict[str, Any] = response.json()
        return payload

    def list_playlist_items(
        self, playlist_id: str, page_token: str | None = None
    ) -> PlaylistItemsPage:
        params: dict[str, str] = {
            "part": "snippet,contentDetails",
            "playlistId": playlist_id,
            "maxResults": str(PAGE_SIZE),
        }
        if page_token:
            params["pageToken"] = page_token

        body = self._get("playlistItems", params)
        video_ids: list[str] = []
        for item in body.get("items", []):
            if not isinstance(item, Mapping):
                continue
            content_details = item.get("contentDetails")
            vid = content_details.get("videoId") if isinstance(content_details, Mapping) else None
            if isinstance(vid, str) and vid.strip():
                video_ids.append(vid.strip())

        raw_next = body.get("nextPageToken")
        next_token = str(raw_next) if isinstance(raw_next, str) and raw_next else None
        return PlaylistItemsPage(video_ids=video_ids, next_page_token=next_token)

    def list_videos(self, video_ids: Sequence[str]) -> list[YouTubeVideoMetadata]:
        clean_ids = [vid.strip() for vid in video_ids if vid.strip()]
        if not clean_ids:
            return []

        results: list[YouTubeVideoMetadata] = []
        for offset in range(0, len(clean_ids), PAGE_SIZE):
            batch = clean_ids[offset : offset + PAGE_SIZE]
            body = self._get(
                "videos",
                {
                    "part": "snippet,contentDetails,statistics,status",
                    "id": ",".join(batch),
                    "maxResults": str(PAGE_SIZE),
                },
            )
            for item in body.get("items", []):
                if isinstance(item, Mapping) and item.get("id"):
                    results.append(_parse_video_item(item))
        return results


def _extract_error_reason(response: httpx.Response) -> str:
    try:
        payload = response.json()
        errors = payload.get("error", {}).get("errors", [])
        if errors and isinstance(errors[0], Mapping):
            return str(errors[0].get("reason") or "unknown")
    except (ValueError, AttributeError, TypeError):
        pass
    return "unknown"
