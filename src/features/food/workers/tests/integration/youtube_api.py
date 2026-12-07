"""The YouTube Data API double and seed helpers shared by the YouTube worker tests."""

from __future__ import annotations

from datetime import datetime

import httpx
import respx

from food_shared.clock import BST

API = "https://www.googleapis.com/youtube/v3"
# 03:00 BST, when the daily workflow runs.
NOW = datetime(2026, 11, 28, 3, 0, tzinfo=BST)


class FixedClock:
    def __init__(self, now: datetime = NOW) -> None:
        self.value = now

    def now(self) -> datetime:
        return self.value


def channel_id(letter: str) -> str:
    return "UC" + letter * 22


def uploads(channel: str) -> str:
    return "UU" + channel[2:]


def add_channel(db, channel: str) -> None:
    db.conn.execute(
        "INSERT INTO youtube_channels (channel_id, title, overlay_type)"
        " VALUES (%s, 'Test Channel', 'food')",
        (channel,),
    )


class YouTubeApi:
    """Serves `playlistItems` pages and `videos` items. A video is public, embeddable and
    processed unless the test says otherwise; an id without a video is absent from the answer."""

    def __init__(self, router: respx.MockRouter) -> None:
        self._playlists: dict[str, list[list[str]]] = {}
        self._videos: dict[str, dict] = {}
        self.playlist_calls = router.get(f"{API}/playlistItems").mock(side_effect=self._page)
        self.video_calls = router.get(f"{API}/videos").mock(side_effect=self._list)

    def playlist(self, playlist_id: str, *pages: list[str]) -> None:
        """Replaces the playlist. Page n+1 is reached with the token `page-n`."""
        self._playlists[playlist_id] = list(pages)
        for video_id in (v for page in pages for v in page):
            if video_id not in self._videos:
                self.video(video_id)

    def video(
        self,
        video_id: str,
        *,
        title: str = "A food vlog",
        description: str = "",
        privacy: str = "public",
        embeddable: bool = True,
        upload: str = "processed",
        duration: str | None = "PT10M",
        views: int | None = None,
        statistics: dict | None = None,
    ) -> None:
        """`views` becomes `statistics.viewCount`, a string as in the real API. `statistics` is
        the raw object, for an owner who hides the count. Without either, the item has none."""
        self._videos[video_id] = {
            "id": video_id,
            "snippet": {
                "title": title,
                "description": description,
                "publishedAt": "2026-11-01T10:00:00Z",
            },
            "contentDetails": {} if duration is None else {"duration": duration},
            "status": {"privacyStatus": privacy, "embeddable": embeddable, "uploadStatus": upload},
        }
        if views is not None:
            statistics = {"viewCount": str(views)}
        if statistics is not None:
            self._videos[video_id]["statistics"] = statistics

    def recover(self) -> None:
        """Serves `videos` again after a test made it fail."""
        self.video_calls.mock(side_effect=self._list)

    def remove(self, video_id: str) -> None:
        del self._videos[video_id]

    def _page(self, request: httpx.Request) -> httpx.Response:
        pages = self._playlists[request.url.params["playlistId"]]
        token = request.url.params.get("pageToken")
        index = int(token.removeprefix("page-")) if token else 0
        body: dict = {"items": [{"contentDetails": {"videoId": v}} for v in pages[index]]}
        if index + 1 < len(pages):
            body["nextPageToken"] = f"page-{index + 1}"
        return httpx.Response(200, json=body)

    def _list(self, request: httpx.Request) -> httpx.Response:
        ids = request.url.params["id"].split(",")
        return httpx.Response(
            200, json={"items": [self._videos[i] for i in ids if i in self._videos]}
        )
