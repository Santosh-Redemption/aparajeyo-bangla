"""Unit tests for YouTube 1-unit HTTP client, ISO duration parsing, and quota ledger."""

from __future__ import annotations

from datetime import date
from typing import Any

import httpx
import pytest
import respx

from travel_shared.config import ConfigError
from travel_youtube_index.client import (
    YOUTUBE_API_BASE,
    HttpxYouTubeClient,
    YouTubeApiError,
    YouTubeQuotaError,
    load_youtube_api_key,
    parse_iso8601_duration,
)
from travel_youtube_index.quota import QuotaStatus, try_reserve_quota

pytestmark = pytest.mark.unit


@pytest.mark.parametrize(
    ("raw_duration", "expected_seconds"),
    [
        ("PT12M34S", 754),
        ("PT1H2M3S", 3723),
        ("PT45S", 45),
        ("PT2H", 7200),
        ("PT5M", 300),
        ("", 0),
        (None, 0),
        ("invalid", 0),
    ],
)
def test_parse_iso8601_duration(raw_duration: str | None, expected_seconds: int) -> None:
    assert parse_iso8601_duration(raw_duration) == expected_seconds


@respx.mock
def test_httpx_youtube_client_uses_header_key_and_1_unit_endpoints() -> None:
    playlist_route = respx.get(f"{YOUTUBE_API_BASE}/playlistItems").mock(
        return_value=httpx.Response(
            200,
            json={
                "items": [
                    {"contentDetails": {"videoId": "vidPublic01"}},
                    {"contentDetails": {"videoId": "vidPriv0002"}},
                ],
                "nextPageToken": "NEXT_TOKEN_1",
            },
        )
    )
    videos_route = respx.get(f"{YOUTUBE_API_BASE}/videos").mock(
        return_value=httpx.Response(
            200,
            json={
                "items": [
                    {
                        "id": "vidPublic01",
                        "snippet": {
                            "channelId": "UCtravel0000000000000001",
                            "title": "Sajek Valley Guide",
                            "description": "Cloud peaks of Rangamati",
                            "publishedAt": "2026-11-15T10:00:00Z",
                        },
                        "contentDetails": {"duration": "PT12M34S"},
                        "statistics": {"viewCount": "15200"},
                        "status": {"privacyStatus": "public", "embeddable": True},
                    },
                    {
                        "id": "vidPriv0002",
                        "snippet": {
                            "channelId": "UCtravel0000000000000001",
                            "title": "Unembeddable Clip",
                            "description": "Private or blocked embed",
                            "publishedAt": "2026-11-10T10:00:00Z",
                        },
                        "contentDetails": {"duration": "PT45S"},
                        "statistics": {},
                        "status": {"privacyStatus": "private", "embeddable": False},
                    },
                ]
            },
        )
    )

    api_key = "test-yt-key-secret-value"
    with HttpxYouTubeClient(api_key) as client:
        page = client.list_playlist_items("UUtravel0000000000000001")
        assert page.video_ids == ["vidPublic01", "vidPriv0002"]
        assert page.next_page_token == "NEXT_TOKEN_1"

        videos = client.list_videos(page.video_ids)
        assert len(videos) == 2

    # Verify API key was transmitted strictly via X-Goog-Api-Key header and NEVER in URL query.
    for route in (playlist_route, videos_route):
        assert route.called
        req = route.calls[0].request
        assert req.headers["X-Goog-Api-Key"] == api_key
        assert "key=" not in str(req.url)
        assert req.url.path.endswith(("/playlistItems", "/videos"))

    assert videos[0].duration_seconds == 754
    assert videos[0].view_count == 15200
    assert videos[0].is_available is True

    assert videos[1].duration_seconds == 45
    assert videos[1].view_count is None
    assert videos[1].is_available is False


@respx.mock
def test_httpx_youtube_client_raises_quota_and_api_errors() -> None:
    respx.get(f"{YOUTUBE_API_BASE}/videos").mock(
        return_value=httpx.Response(
            403,
            json={"error": {"errors": [{"reason": "quotaExceeded"}]}},
        )
    )
    with HttpxYouTubeClient("dummy-key") as client, pytest.raises(YouTubeQuotaError):
        client.list_videos(["vid00000001"])

    respx.get(f"{YOUTUBE_API_BASE}/playlistItems").mock(
        return_value=httpx.Response(503, text="Upstream down")
    )
    with HttpxYouTubeClient("dummy-key") as client, pytest.raises(YouTubeApiError):
        client.list_playlist_items("UUtravel01")


class _FakeQuotaCursor:
    def __init__(self, initial_used: int = 0) -> None:
        self.units_used = initial_used
        self.units_budget = 10000
        self._last_result: dict[str, Any] | None = None

    def execute(self, query: str, params: tuple[Any, ...]) -> None:
        normalized = " ".join(query.split())
        if "INSERT INTO public.youtube_quota_ledger" in normalized:
            self.units_budget = int(params[1])
            self._last_result = None
        elif "UPDATE public.youtube_quota_ledger" in normalized:
            units = int(params[0])
            travel_cap = int(params[3])
            effective_limit = min(self.units_budget, travel_cap)
            if self.units_used + units <= effective_limit:
                self.units_used += units
                self._last_result = {"units_used": self.units_used}
            else:
                self._last_result = None

    def fetchone(self) -> dict[str, Any] | None:
        return self._last_result


def test_quota_reservation_respects_travel_cap_and_env_loader() -> None:
    fake_cur = _FakeQuotaCursor(initial_used=2499)
    day = date(2026, 12, 15)

    # One more unit reaches 2500 -> allowed; next unit at 2501 -> denied.
    assert try_reserve_quota(fake_cur, day, units=1, travel_cap=2500) is True
    assert try_reserve_quota(fake_cur, day, units=1, travel_cap=2500) is False

    status = QuotaStatus(bst_date=day, units_budget=10000, units_used=2500, travel_cap=2500)
    assert status.travel_remaining == 0

    with pytest.raises(ConfigError, match="YOUTUBE_API_KEY"):
        load_youtube_api_key({})
    assert load_youtube_api_key({"YOUTUBE_API_KEY": "abc123"}) == "abc123"
