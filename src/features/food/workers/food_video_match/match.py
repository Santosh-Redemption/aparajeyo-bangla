"""Matches indexed videos to food places (Guide §9.2). Only the chapter rule so far."""

from __future__ import annotations

import re
from typing import Any

import psycopg
from psycopg.rows import dict_row

from food_shared.bangla_norm import normalize_match_key
from food_shared.clock import Clock

CHAPTER_RE = re.compile(r"^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+(.+)$", re.MULTILINE)
MIN_KEY_LENGTH = 6
CHAPTER_SCORE = 0.95


def _names(segment: str, place: dict[str, Any]) -> bool:
    """Whether a stored match key of the place appears in the segment as whole words."""
    return any(
        key and len(key) >= MIN_KEY_LENGTH and f" {key} " in f" {segment} "
        for key in (place["name_norm"], place["name_roman"])
    )


def match_incremental(conn: psycopg.Connection[Any], clock: Clock) -> None:
    """Auto-approves the places named on a video's chapter lines. `conn` must not be in a
    transaction."""
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "SELECT id, name_norm, name_roman FROM places"
            " WHERE overlay_type = 'food' AND is_active AND NOT is_hidden"
        )
        places = cur.fetchall()
        cur.execute("SELECT video_id, description FROM youtube_videos WHERE is_available")
        for video in cur.fetchall():
            chapters = CHAPTER_RE.findall(video["description"] or "")
            for hours, minutes, seconds, text in chapters:
                segment = normalize_match_key(text)
                start = int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)
                for place in places:
                    if not _names(segment, place):
                        continue
                    cur.execute(
                        """
                        INSERT INTO video_place_matches (
                          video_id, place_id, confidence, method, start_seconds, status, matched_at
                        ) VALUES (%s, %s, %s, 'chapter', %s, 'auto_approved', %s)
                        ON CONFLICT (video_id, place_id) DO NOTHING
                        """,
                        (video["video_id"], place["id"], CHAPTER_SCORE, start, clock.now()),
                    )
