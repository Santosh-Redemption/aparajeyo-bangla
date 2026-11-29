"""Slice 3.5 c1: the YouTube client can make the two one-unit calls and nothing else (Rule R2)."""

from food_youtube_index.client import HttpxYouTubeClient, YouTubeClient

ALLOWED = {"list_playlist_items", "list_videos"}


def public(cls: type) -> set[str]:
    return {name for name in vars(cls) if not name.startswith("_")}


def test_neither_the_port_nor_the_client_has_a_third_call():
    assert not hasattr(HttpxYouTubeClient, "search")
    assert public(YouTubeClient) == ALLOWED
    assert public(HttpxYouTubeClient) == ALLOWED
