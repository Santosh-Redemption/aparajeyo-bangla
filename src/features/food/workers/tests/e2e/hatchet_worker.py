"""`food-hatchet-worker` with the YouTube Data API and the Food API served by respx inside the
worker process, and the POI import replaced. Started by test_hatchet_daily.py, which sets the
environment.

Everything else is real. Strict mode: an unmocked httpx request fails its step. The Hatchet SDK
does not use httpx.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

import respx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from youtube_api import API, YouTubeApi, channel_id, uploads

from food_hatchet import workflows
from food_shared.config import WorkerConfig

CHANNELS = (channel_id("a"), channel_id("b"))
VIDEOS = ("video000001", "video000002")
GONE = channel_id("c")  # its uploads playlist no longer exists


def stub_import(
    config: WorkerConfig, *, skip_download: bool = False, skip_overture: bool = False
) -> dict[str, Any]:
    return {"status": "stubbed"}


def serve() -> None:
    with respx.mock(assert_all_mocked=True, assert_all_called=False) as router:
        # Registered before YouTubeApi: the first matching route answers.
        router.get(f"{API}/playlistItems", params={"playlistId": uploads(GONE)}).respond(
            404, json={"error": {"errors": [{"reason": "playlistNotFound"}]}}
        )
        youtube = YouTubeApi(router)
        for channel, video in zip(CHANNELS, VIDEOS, strict=True):
            youtube.playlist(uploads(channel), [video])
        youtube.video(VIDEOS[0], description="12:34 Nanna Biryani, Old Dhaka", views=1234)
        router.get(url__startswith=os.environ["FOOD_API_BASE_URL"]).respond(200, json={})
        # The import itself downloads the country's datasets and has tests of its own: here only the
        # workflow around it runs.
        workflows.run_configured_import = stub_import
        workflows.main()


if __name__ == "__main__":
    serve()
