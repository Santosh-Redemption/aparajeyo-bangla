"""Matches indexed videos to food places (Guide §9.2)."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

import psycopg
from psycopg.rows import dict_row
from valkey import Valkey

from food_shared.cache import bump_epoch
from food_shared.clock import Clock
from food_video_match.areas import Gazetteer, detect_areas
from food_video_match.scoring import (
    AUTO_APPROVE_SCORE,
    MIN_SCORE,
    Candidate,
    Match,
    match_segment,
)

CHAPTER_RE = re.compile(r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+(.+)")

Places = Mapping[str, Sequence[Candidate]]  # by district id
Method = Literal["chapter", "title_fuzzy"]


@dataclass(frozen=True)
class VideoMatch:
    """A video's strongest evidence for one place."""

    match: Match
    method: Method
    start_seconds: int | None

    @property
    def status(self) -> str:
        return "auto_approved" if self.match.confidence >= AUTO_APPROVE_SCORE else "pending"


@dataclass(frozen=True)
class MatchOutcome:
    videos_matched: int
    rows_changed: int


def _segments(title: str, description: str) -> tuple[list[tuple[str, int]], list[str]]:
    """The chapter lines with their offsets, and every other line of text."""
    chapters: list[tuple[str, int]] = []
    lines = [title]
    for line in description.splitlines():
        if chapter := CHAPTER_RE.fullmatch(line.rstrip()):
            hours, minutes, seconds, text = chapter.groups()
            chapters.append((text, int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)))
        else:
            lines.append(line)
    return chapters, lines


def match_video(
    title: str, description: str, places: Places, gazetteer: Gazetteer
) -> list[VideoMatch]:
    """The strongest evidence for each place the video may be about, including evidence too weak to
    keep.

    Only places in the districts the text names are candidates. A video that names no district can
    match through its chapter lines alone.
    """
    districts = detect_areas(f"{title}\n{description}", gazetteer).districts
    chapters, lines = _segments(title, description)
    segments: list[tuple[str, int | None]] = [*chapters]
    if districts:
        segments += [(line, None) for line in lines]
    if not segments:
        return []
    candidates = [p for d in sorted(districts or places) for p in places.get(d, ())]

    best: dict[str, VideoMatch] = {}
    for text, start in segments:
        method: Method = "title_fuzzy" if start is None else "chapter"
        for match in match_segment(
            text, candidates, district_detected=bool(districts), chapter_line=start is not None
        ):
            held = best.get(match.place_id)
            # Chapter lines come first, so an equal score keeps the offset into the video.
            if held is None or match.confidence > held.match.confidence:
                best[match.place_id] = VideoMatch(match, method, start)
    return list(best.values())


def _places(conn: psycopg.Connection[Any]) -> dict[str, list[Candidate]]:
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "SELECT id::text AS id, district_id, name_norm, name_roman FROM places"
            " WHERE overlay_type = 'food' AND is_active AND NOT is_hidden"
        )
        places: dict[str, list[Candidate]] = {}
        for row in cur.fetchall():
            places.setdefault(row["district_id"], []).append(
                Candidate(id=row["id"], name_norm=row["name_norm"], name_roman=row["name_roman"])
            )
        return places


def _videos(conn: psycopg.Connection[Any], full: bool) -> list[dict[str, Any]]:
    """The videos never matched or changed since they were; with `full`, all of them."""
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "SELECT video_id, title, description FROM youtube_videos WHERE is_available"
            " AND (%s OR matched_at IS NULL OR matched_at < content_changed_at)"
            " ORDER BY video_id",
            (full,),
        )
        return cur.fetchall()


def _store(
    conn: psycopg.Connection[Any], now: datetime, video_id: str, found: list[VideoMatch]
) -> int:
    """Saves one video's result. Returns how many rows changed.

    An editor's `approved` or `rejected` row is never touched (§9.2 rule 6). The matcher's own rows
    follow the newest score, downwards too, and go when their place is no longer matched.
    """
    kept = [m for m in found if m.match.confidence >= MIN_SCORE]
    dropped = [m for m in found if m.match.confidence < MIN_SCORE]
    changed = 0
    with conn.transaction():
        for result in kept:
            changed += conn.execute(
                """
                INSERT INTO video_place_matches AS m (
                  video_id, place_id, confidence, method, start_seconds, status, matched_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (video_id, place_id) DO UPDATE SET
                  confidence = EXCLUDED.confidence, method = EXCLUDED.method,
                  start_seconds = EXCLUDED.start_seconds, status = EXCLUDED.status,
                  matched_at = EXCLUDED.matched_at
                WHERE m.status IN ('auto_approved', 'pending')
                  AND (m.confidence, m.method, m.start_seconds, m.status) IS DISTINCT FROM
                    (EXCLUDED.confidence, EXCLUDED.method, EXCLUDED.start_seconds, EXCLUDED.status)
                """,
                (
                    video_id,
                    result.match.place_id,
                    result.match.confidence,
                    result.method,
                    result.start_seconds,
                    result.status,
                    now,
                ),
            ).rowcount
        changed += conn.execute(
            "DELETE FROM video_place_matches WHERE video_id = %s"
            " AND status IN ('auto_approved', 'pending') AND NOT (place_id = ANY (%s::uuid[]))",
            (video_id, [m.match.place_id for m in kept]),
        ).rowcount
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO video_match_log"
                " (video_id, place_id, confidence, method, reason, logged_at)"
                " VALUES (%s, %s, %s, %s, %s, %s)",
                [
                    (
                        video_id,
                        result.match.place_id,
                        result.match.confidence,
                        result.method,
                        f"below_threshold:{result.match.evidence}",
                        now,
                    )
                    for result in dropped
                ],
            )
        conn.execute(
            "UPDATE youtube_videos SET matched_at = %s WHERE video_id = %s", (now, video_id)
        )
    return changed


def match_incremental(
    conn: psycopg.Connection[Any],
    valkey: Valkey,
    clock: Clock,
    gazetteer: Gazetteer,
    *,
    full: bool = False,
) -> MatchOutcome:
    """Matches the new and changed videos to places, or with `full` every video, as after a POI
    import. `conn` must not be in a transaction."""
    # Taken before the videos are read: text that changes during the run is matched again.
    started = clock.now()
    places = _places(conn)
    videos = _videos(conn, full)
    changed = 0
    try:
        for video in videos:
            found = match_video(video["title"], video["description"] or "", places, gazetteer)
            changed += _store(conn, started, video["video_id"], found)
    finally:
        # Also when the run dies part way: the changes already committed must reach the API.
        if changed:
            bump_epoch(valkey, "food_video_match")
    return MatchOutcome(len(videos), changed)
