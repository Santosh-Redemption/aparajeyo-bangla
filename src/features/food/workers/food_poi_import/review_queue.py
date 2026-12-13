"""The conflation review queue (v0.6 A1-8): merges the pairs a human approved in Directus, and
re-scores the pairs queued before v0.6.

`food-poi-import --apply-review-queue` and the `food_review_queue` Hatchet schedule run the first;
`food-poi-import --rescore-review-queue` runs the second, once.
"""

from __future__ import annotations

import logging
from typing import Any

import psycopg
from psycopg.rows import dict_row
from valkey import Valkey

from food_poi_import.conflate import IMPORTER, PENDING_PAIRS, build_match_keys, score_pairs
from food_poi_import.merge import MergeRefused, merge_places
from food_shared.cache import bump_epoch

log = logging.getLogger(__name__)

# ugc.place_merges.actor of a merge a human approved. The queue records no reviewer.
REVIEW_QUEUE = "review_queue"


def apply_review_queue(conn: psycopg.Connection[Any], valkey: Valkey) -> dict[str, int]:
    """Merges every `approved` pair and marks it `merged`, in one transaction, then bumps
    `food:epoch` if anything merged. A pair that merge_places refuses stays `approved`."""
    merged = refused = 0
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT q.id, a.id::text AS a, b.id::text AS b
            FROM conflation_review_queue q
            JOIN places a ON a.id = q.primary_place_id
            JOIN places b ON b.id = q.candidate_place_id
            WHERE q.status = 'approved'
            ORDER BY q.created_at, q.id
            FOR UPDATE OF q
            """
        )
        for row in cur.fetchall():
            ends = _chain_ends(cur, row["a"], row["b"])
            if ends is not None:
                survivor, loser = ends
                try:
                    with conn.transaction():
                        merge_places(cur, loser, survivor, REVIEW_QUEUE)
                except MergeRefused as refusal:
                    log.warning("review queue %s stays approved: %s", row["id"], refusal)
                    refused += 1
                    continue
                merged += 1
            cur.execute(
                "UPDATE conflation_review_queue SET status = 'merged' WHERE id = %s", (row["id"],)
            )
    if merged:
        bump_epoch(valkey, "merge")
    return {"merged": merged, "refused": refused}


def _chain_ends(cur: psycopg.Cursor[Any], a: str, b: str) -> tuple[str, str] | None:
    """(survivor, loser) for the places that a and b now resolve to, the one that ranks first
    surviving (ADR-F02); a wins a tie. None when both already resolve to the same place."""
    cur.execute(
        """
        SELECT e.id::text AS id
        FROM unnest(%s::uuid[]) WITH ORDINALITY AS given (id, position)
        JOIN places p ON p.id = given.id
        JOIN places e ON e.id = COALESCE(p.merged_into, p.id)
        ORDER BY food_survivor_rank(e.source_license, e.source), given.position
        """,
        ([a, b],),
    )
    survivor, loser = (row["id"] for row in cur.fetchall())
    return None if survivor == loser else (survivor, loser)


def rescore_review_queue(conn: psycopg.Connection[Any], valkey: Valkey) -> dict[str, int]:
    """Scores every `pending` pair again under the v0.6 rules, in one transaction: a pair that now
    merges automatically is merged, a pair that still reaches the review threshold stays `pending`
    with its new scores, and every other one is `dismissed` (an automated drop, which a later
    import may queue or merge again; only a human `rejected` is final). Bumps `food:epoch` if
    anything merged."""
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        build_match_keys(cur)
        score_pairs(cur, "tmp_food_rescored", PENDING_PAIRS)
        cur.execute(
            """
            SELECT queue_id, survivor_id::text AS a, loser_id::text AS b
            FROM tmp_food_rescored WHERE auto_merge
            ORDER BY name_sim DESC, dist_m, queue_id
            """
        )
        merges = 0
        for row in cur.fetchall():
            ends = _chain_ends(cur, row["a"], row["b"])
            if ends is None:
                continue
            survivor, loser = ends
            try:
                with conn.transaction():
                    merge_places(cur, loser, survivor, IMPORTER, refresh_youtube_shares=False)
            except MergeRefused as refusal:
                log.warning("review queue %s stays pending: %s", row["queue_id"], refusal)
                continue
            merges += 1
        if merges:
            cur.execute("SELECT ugc.refresh_youtube_view_counts()")
        # A pair whose places now resolve to one place is settled, whoever merged it.
        cur.execute(
            """
            UPDATE conflation_review_queue q SET status = 'merged'
            FROM places a, places b
            WHERE q.status = 'pending' AND a.id = q.primary_place_id AND b.id = q.candidate_place_id
              AND COALESCE(a.merged_into, a.id) = COALESCE(b.merged_into, b.id)
            """
        )
        merged = cur.rowcount
        cur.execute(
            """
            UPDATE conflation_review_queue q
            SET distance_m = round(r.dist_m::numeric, 2),
                name_similarity = round(r.name_sim::numeric, 2)
            FROM tmp_food_rescored r
            WHERE q.id = r.queue_id AND q.status = 'pending' AND r.reviewable AND NOT r.auto_merge
            """
        )
        pending = cur.rowcount
        cur.execute(
            """
            UPDATE conflation_review_queue q SET status = 'dismissed'
            WHERE q.status = 'pending'
              AND NOT EXISTS (SELECT 1 FROM tmp_food_rescored r
                              WHERE r.queue_id = q.id AND r.reviewable AND NOT r.auto_merge)
            """
        )
        dismissed = cur.rowcount
    if merges:
        bump_epoch(valkey, "merge")
    return {"merged": merged, "pending": pending, "dismissed": dismissed}
