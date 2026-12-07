"""The YouTube port of the indexer, and its httpx implementation (Rule R2).

The port has exactly the two one-unit calls the workers may make.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol, Self

import httpx

from food_youtube_index.errors import YouTubeQuotaRejected, YouTubeRejected, YouTubeUnavailable

YOUTUBE_API = "https://www.googleapis.com/youtube/v3"
PAGE_SIZE = 50  # also the most ids one videos.list call accepts
QUOTA_REASONS = frozenset({"quotaExceeded", "dailyLimitExceeded"})
THROTTLE_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class PlaylistPage:
    video_ids: list[str]
    next_page_token: str | None


@dataclass(frozen=True)
class Video:
    video_id: str
    title: str
    description: str
    published_at: str
    privacy_status: str
    embeddable: bool
    upload_status: str
    duration: str | None
    # statistics.viewCount, read by the same videos.list call at no extra quota. None: not reported.
    view_count: int | None = None


class YouTubeClient(Protocol):
    def list_playlist_items(self, playlist_id: str, page_token: str | None) -> PlaylistPage:
        """One page of a playlist, newest first for an uploads playlist."""
        ...

    def list_videos(self, video_ids: Sequence[str]) -> list[Video]:
        """Up to PAGE_SIZE videos. An id YouTube no longer serves is absent."""
        ...


class HttpxYouTubeClient:
    def __init__(self, api_key: str) -> None:
        # A header, not the `key` parameter: httpx errors and logs quote the URL.
        self._http = httpx.Client(headers={"X-Goog-Api-Key": api_key}, timeout=20.0)

    # A context manager, so that the connection pool is released without a third public method.
    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self._http.close()

    def list_playlist_items(self, playlist_id: str, page_token: str | None) -> PlaylistPage:
        params = {"part": "contentDetails", "playlistId": playlist_id, "maxResults": str(PAGE_SIZE)}
        if page_token:
            params["pageToken"] = page_token
        body = self._get("playlistItems", params)
        return PlaylistPage(
            video_ids=[item["contentDetails"]["videoId"] for item in body.get("items", [])],
            next_page_token=body.get("nextPageToken"),
        )

    def list_videos(self, video_ids: Sequence[str]) -> list[Video]:
        body = self._get(
            "videos",
            {"part": "snippet,contentDetails,status,statistics", "id": ",".join(video_ids)},
        )
        return [_video(item) for item in body.get("items", [])]

    def _get(self, resource: str, params: dict[str, str]) -> dict[str, Any]:
        try:
            response = self._http.get(f"{YOUTUBE_API}/{resource}", params=params)
        except httpx.TransportError as error:  # timeouts and connection failures
            raise YouTubeUnavailable(f"{resource}: {type(error).__name__}") from error
        if not response.is_success:
            raise _failure(resource, response)
        body: dict[str, Any] = response.json()
        return body


def _failure(resource: str, response: httpx.Response) -> Exception:
    status = response.status_code
    if status >= 500:
        return YouTubeUnavailable(f"{resource}: HTTP {status}")
    reason = _reason(response)
    message = f"{resource}: HTTP {status} {reason}"
    if status == 429 or reason in THROTTLE_REASONS:
        return YouTubeUnavailable(message)
    if reason in QUOTA_REASONS:
        return YouTubeQuotaRejected(message)
    return YouTubeRejected(message)


def _reason(response: httpx.Response) -> str:
    """The first `reason` of the API's error body."""
    try:
        return str(response.json()["error"]["errors"][0]["reason"])
    except (ValueError, LookupError, TypeError):
        log.warning('food_youtube_unreadable_errors_total{status="%s"} +1', response.status_code)
        return "unknown"


def _video(item: dict[str, Any]) -> Video:
    snippet = item.get("snippet", {})
    status = item.get("status", {})
    return Video(
        video_id=item["id"],
        title=snippet.get("title", ""),
        description=snippet.get("description", ""),
        published_at=snippet.get("publishedAt", ""),
        privacy_status=status.get("privacyStatus", ""),
        embeddable=status.get("embeddable") is True,
        upload_status=status.get("uploadStatus", ""),
        duration=item.get("contentDetails", {}).get("duration"),
        view_count=_view_count(item.get("statistics", {})),
    )


BIGINT_MAX = 2**63 - 1


def _view_count(statistics: dict[str, Any]) -> int | None:
    """A whole number that fits youtube_videos.view_count; anything else is unknown."""
    raw = statistics.get("viewCount")
    if not isinstance(raw, str) or re.fullmatch(r"[0-9]+", raw) is None:
        return None
    count = int(raw)
    return count if count <= BIGINT_MAX else None
