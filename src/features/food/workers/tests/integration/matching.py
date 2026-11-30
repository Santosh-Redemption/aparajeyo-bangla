"""Seed and run helpers shared by the video matcher tests (seam S6)."""

from __future__ import annotations

from youtube_api import NOW, FixedClock, add_channel, channel_id

from food_video_match.areas import load_gazetteer
from food_video_match.match import MatchOutcome, match_incremental

CHANNEL = channel_id("a")
# The aliases of food_shared/area_aliases.yaml come on top of this.
GAZETTEER = load_gazetteer(
    {"districts": [{"id": "BD3026", "name_en": "Dhaka", "name_bn": ""}], "upazilas": []}
)


def seed_channel(db):
    db.migrate()
    db.seed_geo()
    add_channel(db, CHANNEL)
    return db


def seed_place(db, key: str, **overrides) -> str:
    return db.insert_place(**{"name_en": key.title(), "name_norm": key} | overrides)


def seed_video(db, video_id: str, *, title: str = "A food vlog", description: str = "") -> None:
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, description, published_at,"
        " duration_seconds, last_verified_at, content_changed_at)"
        " VALUES (%s, %s, %s, %s, '2026-11-01T10:00:00Z', 600, %s, %s)",
        (video_id, CHANNEL, title, description, NOW, NOW),
    )


def run(db, valkey, *, clock: FixedClock | None = None, full: bool = False) -> MatchOutcome:
    return match_incremental(db.conn, valkey, clock or FixedClock(), GAZETTEER, full=full)


def matches(db, columns: str = "video_id, place_id::text AS place_id, status") -> list[dict]:
    return db.conn.execute(
        # Column names come from the tests.
        f"SELECT {columns} FROM video_place_matches ORDER BY video_id, start_seconds, place_id"  # noqa: S608
    ).fetchall()
