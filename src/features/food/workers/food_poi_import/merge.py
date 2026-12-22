"""merge_places (ADR-F05): one place merges into another, and its reviews, views, community tags
and media move with it. The importer's automatic merges and the review-queue executor both call
it."""

from __future__ import annotations

from typing import Any

import psycopg

ODBL = "ODbL-1.0"
# The tags a survivor takes from a merged place when it has none of its own.
CONTACT_KEYS = ("phone", "website", "addr:full")
# ADR-F02: the tags a chain's own website wins, over the survivor's values too.
CHAIN_KEYS = ("phone", "website", "opening_hours")
CHAIN_SOURCE = "chain_scraper"


class MergeRefused(RuntimeError):
    """The merge would break a survivorship rule (ADR-F02, ADR-F05); the caller's transaction must
    not commit."""


def merge_places(
    cur: psycopg.Cursor[Any],
    loser_id: str,
    survivor_id: str,
    actor: str,
    *,
    refresh_youtube_shares: bool = True,
) -> int:
    """Merges `loser_id` into `survivor_id` inside the caller's transaction and returns the
    ugc.place_merges id. The caller bumps `food:epoch` after commit.

    A caller that merges many places at once may pass `refresh_youtube_shares=False` and call
    `ugc.refresh_youtube_view_counts()` once after the last merge.
    """
    cur.execute(
        "SELECT id::text AS id, merged_into, source_license FROM places"
        " WHERE id IN (%s, %s) ORDER BY id FOR UPDATE",
        (loser_id, survivor_id),
    )
    rows = {row["id"]: row for row in cur.fetchall()}
    if loser_id == survivor_id or set(rows) != {loser_id, survivor_id}:
        raise MergeRefused(f"merge {loser_id} -> {survivor_id}: both places must exist and differ")
    for role, place in (("loser", loser_id), ("survivor", survivor_id)):
        if rows[place]["merged_into"] is not None:
            # Callers pass the end of a chain, so that every merged_into stays one step deep.
            raise MergeRefused(f"merge {loser_id} -> {survivor_id}: the {role} is already merged")
    # ADR-F02: data never flows out of an ODbL row into a row under another license.
    if rows[loser_id]["source_license"] == ODBL and rows[survivor_id]["source_license"] != ODBL:
        raise MergeRefused(
            f"merge {loser_id} -> {survivor_id}: an ODbL place cannot merge into a"
            f" {rows[survivor_id]['source_license']} place"
        )

    # Provenance moves with the loser (ADR-F03): its records, and those of the places merged into
    # it, now belong to the survivor. Only the loser's own record says what the survivor took.
    cur.execute(
        "UPDATE place_source_records SET place_id = %s, contributed_fields = '{}'::jsonb"
        " WHERE place_id = %s",
        (survivor_id, loser_id),
    )
    # The survivor fills what it lacks from the loser: the first merge to supply a value wins. A
    # chain's phone, website and opening hours win over the survivor's own (ADR-F02).
    cur.execute(
        """
        WITH copied AS (
          SELECT l.source, l.source_id, l.source_license, l.last_seen_at,
                 jsonb_strip_nulls(jsonb_build_object(
                   'name_en', CASE WHEN s.name_en IS NULL THEN l.name_en END,
                   'name_bn', CASE WHEN s.name_bn IS NULL THEN l.name_bn END))
                 || COALESCE(
                      (SELECT jsonb_object_agg(key, value) FROM jsonb_each(l.tags)
                       WHERE key = ANY (%(contact)s) AND value <> 'null'::jsonb
                         AND NOT s.tags ? key),
                      '{}'::jsonb) AS filled,
                 CASE WHEN l.source = %(chain)s THEN COALESCE(
                   (SELECT jsonb_object_agg(key, value) FROM jsonb_each(l.tags)
                    WHERE key = ANY (%(chain_keys)s) AND value <> 'null'::jsonb),
                   '{}'::jsonb) ELSE '{}'::jsonb END AS wins
          FROM places s, places l
          WHERE s.id = %(survivor)s AND l.id = %(loser)s
        ),
        filled AS (
          UPDATE places p
          SET name_en = COALESCE(p.name_en, c.filled ->> 'name_en'),
              name_bn = COALESCE(p.name_bn, c.filled ->> 'name_bn'),
              tags = (c.filled - 'name_en' - 'name_bn') || p.tags || c.wins,
              updated_at = now()
          FROM copied c
          WHERE p.id = %(survivor)s
        )
        INSERT INTO place_source_records
          (place_id, source, source_id, license, contributed_fields, last_seen_at)
        SELECT %(survivor)s, source, source_id, source_license, filled || wins, last_seen_at
        FROM copied
        ON CONFLICT (source, source_id) DO UPDATE
          SET place_id = EXCLUDED.place_id, contributed_fields = EXCLUDED.contributed_fields
        """,
        {
            "survivor": survivor_id,
            "loser": loser_id,
            "contact": list(CONTACT_KEYS),
            "chain": CHAIN_SOURCE,
            "chain_keys": list(CHAIN_KEYS),
        },
    )
    # Places merged into the loser follow it: every merged_into stays one step deep. is_active is
    # derived from merged_into (ADR-F06).
    cur.execute(
        "UPDATE places SET merged_into = %s, updated_at = now() WHERE merged_into = %s",
        (survivor_id, loser_id),
    )
    cur.execute(
        "UPDATE places SET merged_into = %s, updated_at = now() WHERE id = %s",
        (survivor_id, loser_id),
    )
    cur.execute(
        "SELECT app_view_count FROM ugc.place_stats WHERE place_id = %s FOR UPDATE", (loser_id,)
    )
    found = cur.fetchall()
    app_views = int(found[0]["app_view_count"]) if found else 0
    cur.execute(
        "INSERT INTO ugc.place_merges (loser_place_id, survivor_place_id, app_views_moved, actor)"
        " VALUES (%s, %s, %s, %s) RETURNING id",
        (loser_id, survivor_id, app_views, actor),
    )
    (merge,) = cur.fetchall()
    merge_id = int(merge["id"])

    _move_reviews(cur, loser_id, survivor_id, merge_id)
    _move_community_tags(cur, loser_id, survivor_id, merge_id)
    _move_menu_links(cur, loser_id, survivor_id)
    _move_community_dish_prices(cur, loser_id, survivor_id, merge_id)
    _move_app_views(cur, loser_id, survivor_id, app_views)
    # A match the survivor already has stays on the inactive loser, where nothing shows it.
    cur.execute(
        """
        UPDATE video_place_matches m SET place_id = %(survivor)s
        WHERE m.place_id = %(loser)s
          AND NOT EXISTS (SELECT 1 FROM video_place_matches s
                          WHERE s.place_id = %(survivor)s AND s.video_id = m.video_id)
        """,
        {"loser": loser_id, "survivor": survivor_id},
    )
    cur.execute(
        """
        UPDATE place_photos ph SET place_id = %(survivor)s
        WHERE ph.place_id = %(loser)s
          AND NOT EXISTS (SELECT 1 FROM place_photos s
                          WHERE s.place_id = %(survivor)s AND s.sha256 = ph.sha256)
        """,
        {"loser": loser_id, "survivor": survivor_id},
    )
    if refresh_youtube_shares:
        cur.execute("SELECT ugc.refresh_youtube_view_counts()")
    return merge_id


def _move_app_views(cur: psycopg.Cursor[Any], loser_id: str, survivor_id: str, views: int) -> None:
    """Adds the loser's beacon views to the survivor's and sets the loser's to 0. YouTube shares
    are recomputed, never summed."""
    if not views:
        return
    cur.execute(
        "UPDATE ugc.place_stats SET app_view_count = 0, updated_at = now() WHERE place_id = %s",
        (loser_id,),
    )
    cur.execute(
        """
        INSERT INTO ugc.place_stats AS s (place_id, app_view_count) VALUES (%s, %s)
        ON CONFLICT (place_id) DO UPDATE
          SET app_view_count = s.app_view_count + EXCLUDED.app_view_count, updated_at = now()
        """,
        (survivor_id, views),
    )


def _move_reviews(cur: psycopg.Cursor[Any], loser_id: str, survivor_id: str, merge_id: int) -> None:
    """Moves the loser's reviews to the survivor. A guest with a review on both keeps the newer one
    (by updated_at; the survivor's on a tie) on the survivor, and the older one is superseded on the
    loser's ID. Each touched review gets a ugc.place_review_moves row."""
    ids = {"loser": loser_id, "survivor": survivor_id, "merge": merge_id}
    cur.execute(
        """
        SELECT s.id AS survivor_review, l.id AS loser_review, s.reviewer_hash,
               l.updated_at > s.updated_at AS loser_is_newer
        FROM ugc.place_reviews l
        JOIN ugc.place_reviews s ON s.reviewer_hash = l.reviewer_hash AND s.place_id = %(survivor)s
        WHERE l.place_id = %(loser)s AND l.status <> 'superseded' AND s.status <> 'superseded'
        """,
        ids,
    )
    collisions = cur.fetchall()
    # The loser's older review stays where it is.
    _supersede(
        cur, [c["loser_review"] for c in collisions if not c["loser_is_newer"]], loser_id, ids
    )
    # The survivor's older review leaves the guest's slot on the survivor free: its hash is set
    # aside until the loser's slot is free in turn.
    displaced = [c for c in collisions if c["loser_is_newer"]]
    cur.execute(
        "UPDATE ugc.place_reviews SET reviewer_hash = reviewer_hash || ':merge:' || %s"
        " WHERE id = ANY (%s)",
        (merge_id, [c["survivor_review"] for c in displaced]),
    )
    cur.execute(
        """
        WITH moved AS (
          UPDATE ugc.place_reviews r SET place_id = %(survivor)s
          WHERE r.place_id = %(loser)s AND r.status <> 'superseded'
          RETURNING r.id, r.status
        )
        INSERT INTO ugc.place_review_moves
          (review_id, merge_id, from_place_id, to_place_id, prior_status)
        SELECT id, %(merge)s, %(loser)s, %(survivor)s, status FROM moved
        """,
        ids,
    )
    for c in displaced:
        cur.execute(
            "UPDATE ugc.place_reviews SET place_id = %s, reviewer_hash = %s WHERE id = %s",
            (loser_id, c["reviewer_hash"], c["survivor_review"]),
        )
    _supersede(cur, [c["survivor_review"] for c in displaced], survivor_id, ids)


def _move_community_tags(
    cur: psycopg.Cursor[Any], loser_id: str, survivor_id: str, merge_id: int
) -> None:
    """Points the posts and replies that tag the loser to the survivor, with a
    ugc.community_place_moves row for each. A post stays in its district, also when the survivor is
    across the border (ADR-F10)."""
    cur.execute(
        """
        WITH posts AS (
          UPDATE ugc.community_posts SET place_id = %(survivor)s
          WHERE place_id = %(loser)s RETURNING id
        ),
        replies AS (
          UPDATE ugc.community_replies SET place_id = %(survivor)s
          WHERE place_id = %(loser)s RETURNING id
        )
        INSERT INTO ugc.community_place_moves
          (merge_id, post_id, reply_id, from_place_id, to_place_id)
        SELECT %(merge)s, id, NULL::uuid, %(loser)s, %(survivor)s FROM posts
        UNION ALL
        SELECT %(merge)s, NULL::uuid, id, %(loser)s, %(survivor)s FROM replies
        """,
        {"loser": loser_id, "survivor": survivor_id, "merge": merge_id},
    )


def _move_menu_links(cur: psycopg.Cursor[Any], loser_id: str, survivor_id: str) -> None:
    """Gives the survivor the loser's menu links (v0.8, spec §7): a link the survivor already has is
    kept once. The next menu sync recomputes every link from its rules anyway."""
    cur.execute(
        """
        WITH moved AS (
          DELETE FROM place_menu_links WHERE place_id = %(loser)s
          RETURNING menu_source_id, linked_by
        )
        INSERT INTO place_menu_links (place_id, menu_source_id, linked_by)
        SELECT %(survivor)s, menu_source_id, linked_by FROM moved
        ON CONFLICT (place_id, menu_source_id) DO NOTHING
        """,
        {"loser": loser_id, "survivor": survivor_id},
    )


def _move_community_dish_prices(
    cur: psycopg.Cursor[Any], loser_id: str, survivor_id: str, merge_id: int
) -> None:
    """Moves the loser's community dish prices to the survivor (v0.9, spec §8.1), whatever the
    survivor serves: rule P1 decides at read time, and the prices stay stored.

    An author with a live report of one dish on both places keeps the newer one (by observed_on,
    then created_at; the survivor's on a tie); the older is superseded by it first, which frees the
    author's slot for the move. Each moved price gets a ugc.community_dish_price_moves row, with
    `superseded` set for one that the collision superseded."""
    ids = {"loser": loser_id, "survivor": survivor_id, "merge": merge_id}
    cur.execute(
        """
        WITH collisions AS (
          SELECT l.id AS loser_price, s.id AS survivor_price,
                 (l.observed_on, l.created_at) > (s.observed_on, s.created_at) AS loser_is_newer
          FROM ugc.community_dish_prices l
          JOIN ugc.community_dish_prices s
            ON s.place_id = %(survivor)s AND s.dish_key = l.dish_key
           AND s.author_token_hash = l.author_token_hash
          WHERE l.place_id = %(loser)s
            AND l.superseded_at IS NULL AND l.deleted_at IS NULL AND l.purged_at IS NULL
            AND l.moderation_status <> 'rejected'
            AND s.superseded_at IS NULL AND s.deleted_at IS NULL AND s.purged_at IS NULL
            AND s.moderation_status <> 'rejected'
        ),
        pairs AS (
          SELECT CASE WHEN loser_is_newer THEN survivor_price ELSE loser_price END AS older,
                 CASE WHEN loser_is_newer THEN loser_price ELSE survivor_price END AS newer
          FROM collisions
        )
        UPDATE ugc.community_dish_prices d
        SET superseded_at = now(), superseded_by = pairs.newer
        FROM pairs
        WHERE d.id = pairs.older
        RETURNING d.id::text AS id
        """,
        ids,
    )
    superseded = [row["id"] for row in cur.fetchall()]
    cur.execute(
        """
        WITH moved AS (
          UPDATE ugc.community_dish_prices SET place_id = %(survivor)s
          WHERE place_id = %(loser)s
          RETURNING id
        )
        INSERT INTO ugc.community_dish_price_moves
          (merge_id, dish_price_id, from_place_id, to_place_id, superseded)
        SELECT %(merge)s, id, %(loser)s, %(survivor)s, id::text = ANY (%(superseded)s)
        FROM moved
        """,
        {**ids, "superseded": superseded},
    )


def _supersede(
    cur: psycopg.Cursor[Any], review_ids: list[Any], from_id: str, ids: dict[str, Any]
) -> None:
    """Marks the reviews superseded, now on the loser's ID, and records where each came from."""
    cur.execute(
        """
        WITH superseded AS (
          UPDATE ugc.place_reviews new SET status = 'superseded'
          FROM ugc.place_reviews old
          WHERE new.id = old.id AND new.id = ANY (%(reviews)s)
          RETURNING new.id, old.status
        )
        INSERT INTO ugc.place_review_moves
          (review_id, merge_id, from_place_id, to_place_id, prior_status)
        SELECT id, %(merge)s, %(from)s, %(loser)s, status FROM superseded
        """,
        {**ids, "reviews": review_ids, "from": from_id},
    )
