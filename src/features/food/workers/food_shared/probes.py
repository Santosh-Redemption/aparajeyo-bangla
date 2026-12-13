"""Database probes for the two alerts of Guide §10.3 that no worker signal covers:

- the age of the stalest available video verification (alert above 28 days);
- the share of candidates that the last POI import rejected for their location (alert above 2 %).

Each returns None when there is nothing to measure, so that an empty database raises no alert. The
connection is the one from `get_pg_connection`, whose rows are dicts.
"""

from __future__ import annotations

from typing import Any

import psycopg

SECONDS_PER_DAY = 86_400
# The food_import_rejects reasons that the reject-ratio alert watches.
LOCATION_REASONS = ("outside_admin_polygons", "foreign_country")


def oldest_video_verification_days(conn: psycopg.Connection[Any]) -> float | None:
    """Max of `now() - last_verified_at` in days over the available videos."""
    row = conn.execute(
        "SELECT EXTRACT(EPOCH FROM now() - min(last_verified_at)) AS age"
        " FROM youtube_videos WHERE is_available"
    ).fetchone()
    return None if row is None or row["age"] is None else float(row["age"]) / SECONDS_PER_DAY


def import_reject_ratio(conn: psycopg.Connection[Any]) -> float | None:
    """Location rejects over candidates of the latest succeeded `food_poi_import` run.

    Since v0.6 A1-5 every dropped candidate is logged, but a nameless, unmapped, low-confidence or
    closed one says nothing about a broken boundary or a truncated extract, so it is not counted.
    """
    row = conn.execute(
        """
        SELECT
          (SELECT count(*) FROM food_import_rejects r
           WHERE r.run_id = s.id AND r.reason = ANY (%s)) AS rejected,
          (SELECT COALESCE(sum(value::numeric), 0)
             FROM jsonb_each_text(s.notes -> 'candidates')) AS candidates
        FROM sync_runs s
        WHERE s.source = 'food_poi_import' AND s.status = 'succeeded'
        ORDER BY s.finished_at DESC, s.id DESC
        LIMIT 1
        """,
        (list(LOCATION_REASONS),),
    ).fetchone()
    if row is None or not row["candidates"]:
        return None
    return float(row["rejected"]) / float(row["candidates"])
