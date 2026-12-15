"""YouTube description timestamp chapter parser."""

from __future__ import annotations

import re
from dataclasses import dataclass

_CHAPTER_LINE_RE = re.compile(
    r"^\s*\[?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]?\s*(?:[-\u2013—:|)]+\s*)?(.+?)\s*$"
)


@dataclass(frozen=True)
class VideoChapter:
    start_seconds: int
    title: str


def parse_video_chapters(description: str | None) -> list[VideoChapter]:
    """Parse timestamped chapter lines (`0:00`, `02:15`, `1:05:30`) sorted ascending."""
    if not description:
        return []

    chapters: list[VideoChapter] = []
    for raw_line in description.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        match = _CHAPTER_LINE_RE.fullmatch(line)
        if match is None:
            continue
        hours_raw, minutes_raw, seconds_raw, title_raw = match.groups()
        hours = int(hours_raw or 0)
        minutes = int(minutes_raw)
        seconds = int(seconds_raw)
        if seconds >= 60 or (hours_raw is not None and minutes >= 60):
            continue
        title = title_raw.strip(" -\u2013—:|")
        if not title:
            continue
        start_seconds = (hours * 3600) + (minutes * 60) + seconds
        chapters.append(VideoChapter(start_seconds=start_seconds, title=title))

    chapters.sort(key=lambda ch: ch.start_seconds)
    return chapters
