"""Merges Overture duplicates into OSM survivors (Guide §5.4, v0.6 A1-6): compares conflation's
own name keys (ADR-F04) by pg_trgm similarity, with thresholds that depend on the distance."""

from __future__ import annotations

from collections import Counter

import psycopg
from psycopg import sql
from psycopg.rows import DictRow

from food_poi_import.match_keys import name_keys, phone_e164
from food_poi_import.merge import CHAIN_KEYS, CHAIN_SOURCE, CONTACT_KEYS, merge_places

# (up to metres, merge at similarity, queue at similarity), nearest band first (spec A1-6).
DISTANCE_BANDS = ((25, 0.45, 0.30), (50, 0.55, 0.35))
# Beyond 50 m, only a unique phone and this similarity merge a pair; it is never queued.
PHONE_ONLY_M = 150
PHONE_ONLY_SIMILARITY = 0.60
# Categories that may name the same place. street_food matches only itself.
CATEGORY_GROUPS = (
    ("restaurant", "fast_food", "food_court"),
    ("cafe", "tea_stall", "dessert"),
    ("sweets_bakery", "dessert"),
)
# Neighbouring groups: compatible only with this similarity or a unique phone.
CROSS_GROUP_PAIRS = (("cafe", "restaurant"), ("sweets_bakery", "fast_food"))
CROSS_GROUP_SIMILARITY = 0.65
# An Overture row built from a Foursquare record names its fsq_place_id; the two merge with no
# other check within this distance (spec A1-6, exact ID link, v0.6 B-4).
FOURSQUARE_LINK_M = 500
# ADR-F07: an AllThePlaces or chain row merges with a national place within this distance when the
# brand matches (a name key or brand:wikidata). Its own coordinate is never shown: while it is
# unverified it ranks below every other place, so the national place survives with its geometry.
BRAND_MATCH_M = 150
NATIONAL_SOURCES = ("osm", "overture", "foursquare")
BRAND_FEED_SOURCES = ("alltheplaces", "chain_scraper")
COORDS_UNVERIFIED = "coords_unverified"
UNVERIFIED_RANK_PENALTY = 1000


def _category_pairs(groups: tuple[tuple[str, ...], ...]) -> list[str]:
    """Each ordered pair of categories within one of the groups, as "a|b"."""
    return sorted({f"{a}|{b}" for group in groups for a in group for b in group})


# ugc.place_merges.actor of an automatic merge.
IMPORTER = "importer"


def keep_merged_details(cur: psycopg.Cursor[DictRow]) -> None:
    """Reapplies to staged survivors what they took from the places merged into them
    (place_source_records.contributed_fields, ADR-F03), so that the upsert neither discards it nor
    reports a change. As in a merge, the earlier merge wins a field the survivor lacks, and a
    chain's phone, website and opening hours win over the survivor's own, the later chain merge
    first (ADR-F02)."""
    cur.execute(
        """
        WITH contributed AS (
          SELECT s.cand_id, r.id AS position, r.source, r.contributed_fields AS fields
          FROM tmp_food_candidates s
          JOIN places survivor ON survivor.source = s.source AND survivor.source_id = s.source_id
          JOIN place_source_records r
            ON r.place_id = survivor.id
           AND (r.source, r.source_id) <> (survivor.source, survivor.source_id)
          WHERE r.contributed_fields <> '{}'::jsonb
        ),
        names AS (
          SELECT cand_id,
                 (array_agg(fields ->> 'name_en' ORDER BY position)
                    FILTER (WHERE fields ? 'name_en'))[1] AS name_en,
                 (array_agg(fields ->> 'name_bn' ORDER BY position)
                    FILTER (WHERE fields ? 'name_bn'))[1] AS name_bn
          FROM contributed GROUP BY cand_id
        ),
        contact AS (
          SELECT cand_id, jsonb_object_agg(key, value) AS tags
          FROM (
            SELECT DISTINCT ON (cand_id, key) cand_id, key, value
            FROM contributed CROSS JOIN LATERAL jsonb_each(contributed.fields)
            WHERE key = ANY (%s)
            ORDER BY cand_id, key, position
          ) first_value
          GROUP BY cand_id
        ),
        chain AS (
          SELECT cand_id, jsonb_object_agg(key, value) AS wins
          FROM (
            SELECT DISTINCT ON (cand_id, key) cand_id, key, value
            FROM contributed CROSS JOIN LATERAL jsonb_each(contributed.fields)
            WHERE contributed.source = %s AND key = ANY (%s)
            ORDER BY cand_id, key, position DESC
          ) last_value
          GROUP BY cand_id
        )
        UPDATE tmp_food_candidates s
        SET name_en = COALESCE(s.name_en, found.name_en),
            name_bn = COALESCE(s.name_bn, found.name_bn),
            tags    = COALESCE(found.tags, '{}'::jsonb) || s.tags
                      || COALESCE(found.wins, '{}'::jsonb)
        FROM (SELECT * FROM names LEFT JOIN contact USING (cand_id) LEFT JOIN chain USING (cand_id))
             found
        WHERE s.cand_id = found.cand_id
        """,
        (list(CONTACT_KEYS), CHAIN_SOURCE, list(CHAIN_KEYS)),
    )


def build_match_keys(cur: psycopg.Cursor[DictRow]) -> None:
    """tmp_food_match_keys: conflation's keys for every present food place (ADR-F04, ADR-F06)."""
    # A staged row's quarantine reasons are still in staging: the gate writes them after conflation.
    cur.execute("SELECT to_regclass('pg_temp.tmp_food_candidates') IS NOT NULL AS staged")
    (staging,) = cur.fetchall()
    reasons = (
        "COALESCE((SELECT c.quarantine_reasons FROM tmp_food_candidates c"
        " WHERE c.source = places.source AND c.source_id = places.source_id),"
        " places.quarantine_reasons)"
        if staging["staged"]
        else "places.quarantine_reasons"
    )
    query = sql.SQL(
        """
        SELECT id, source, source_license, name_en, name_bn, category, geom, first_seen_at,
               food_survivor_rank(source_license, source)
                 -- Stability: a place that already has merged rows keeps its ID in its tier.
                 * 2 + CASE WHEN EXISTS (SELECT 1 FROM places m WHERE m.merged_into = places.id)
                            THEN 0 ELSE 1 END
                 -- ADR-F07: a row whose coordinate is unverified never survives a merge.
                 + CASE WHEN %(unverified)s = ANY ({reasons}) THEN %(penalty)s ELSE 0 END
                 AS survivor_rank,
               tags->>'brand' AS brand, NULLIF(tags->>'brand:wikidata', '') AS brand_wikidata,
               tags->>'phone' AS phone, tags->>'contact:phone' AS contact_phone,
               -- The national place a chain branch was placed on (v0.6 B-6).
               tags->>'chain_match' AS chain_match,
               -- The Foursquare place this row is: its own ID, or an Overture source record's.
               CASE WHEN source = 'foursquare' THEN source_id
                    WHEN source = 'overture' AND jsonb_typeof(tags->'overture_sources') = 'array'
                    THEN (SELECT split_part(s->>'record_id', '@', 1)
                          FROM jsonb_array_elements(tags->'overture_sources') AS s
                          WHERE lower(s->>'dataset') = 'foursquare' AND s->>'record_id' <> ''
                          LIMIT 1)
               END AS fsq_link
        -- Present places, published or not: a quarantined place is matched and merged like any
        -- other (ADR-F06). A chain branch staged at its area's point is not where it is (B-6).
        FROM places WHERE overlay_type = 'food' AND merged_into IS NULL AND missed_imports < 2
          AND NOT tags ? 'coords_placeholder'
        """
    ).format(reasons=sql.SQL(reasons))
    cur.execute(query, {"unverified": COORDS_UNVERIFIED, "penalty": UNVERIFIED_RANK_PENALTY})
    rows = cur.fetchall()
    keys = [name_keys(row["name_en"], row["name_bn"]) for row in rows]
    phones = [phone_e164(row["phone"], row["contact_phone"]) for row in rows]
    # A number on two active places of one source is a chain's, not a place's.
    per_source = Counter((p.e164, row["source"]) for p, row in zip(phones, rows, strict=True) if p)
    # The keys are only compared (similarity() and equality), never sorted: in the "C" collation
    # ANALYZE samples them in milliseconds instead of seconds of glibc sorting of Bangla.
    cur.execute(
        """
        CREATE TEMP TABLE tmp_food_match_keys (
          place_id uuid PRIMARY KEY, source text NOT NULL, source_license text NOT NULL,
          key_en text COLLATE "C", key_bn text COLLATE "C",
          roman_en text COLLATE "C", roman_bn text COLLATE "C",
          phone_e164 text, phone_unique_in_source boolean NOT NULL,
          category text NOT NULL, geom geometry(Point, 4326) NOT NULL,
          survivor_rank integer NOT NULL, first_seen_at timestamptz NOT NULL, fsq_link text,
          brand_key text COLLATE "C", brand_wikidata text, chain_match uuid
        ) ON COMMIT DROP
        """
    )
    with cur.copy(
        "COPY tmp_food_match_keys (place_id, source, source_license, key_en, key_bn, roman_en,"
        " roman_bn, phone_e164, phone_unique_in_source, category, geom, survivor_rank,"
        " first_seen_at, fsq_link, brand_key, brand_wikidata, chain_match) FROM STDIN"
    ) as copy:
        for row, key, phone in zip(rows, keys, phones, strict=True):
            holders = per_source[phone.e164, row["source"]] if phone else 0
            unique = phone is not None and phone.can_be_unique and holders == 1
            copy.write_row(
                (
                    row["id"],
                    row["source"],
                    row["source_license"],
                    key.key_en,
                    key.key_bn,
                    key.roman_en,
                    key.roman_bn,
                    phone.e164 if phone else None,
                    unique,
                    row["category"],
                    row["geom"],
                    row["survivor_rank"],
                    row["first_seen_at"],
                    row["fsq_link"],
                    name_keys(row["brand"], None).roman_en,
                    row["brand_wikidata"],
                    row["chain_match"],
                )
            )
    # Never UPDATE this table before its index is built: an index built over updated (HOT) rows is
    # unusable for the rest of the building transaction (pg_index.indcheckxmin), which is the whole
    # import, and every pair scan then compares every pair of places.
    cur.execute("CREATE INDEX ON tmp_food_match_keys USING gist (geom)")
    cur.execute("ANALYZE tmp_food_match_keys")


# Every pair of places within the phone-only distance, the better-ranked one first (ADR-F02), except
# those a human rejected.
NEARBY_PAIRS = """
  NULL::uuid AS queue_id
  FROM tmp_food_match_keys o
  JOIN tmp_food_match_keys v
    ON (o.survivor_rank, o.first_seen_at, o.place_id)
       < (v.survivor_rank, v.first_seen_at, v.place_id)
   AND o.geom && ST_Expand(v.geom, 0.0015)
   AND ST_DWithin(o.geom::geography, v.geom::geography, %(phone_m)s)
  -- Only a human rejection stops a pair for good; a dismissed one is scored again.
  WHERE NOT EXISTS (
    SELECT 1 FROM conflation_review_queue q
    WHERE q.status = 'rejected'
      AND ((q.primary_place_id, q.candidate_place_id) = (o.place_id, v.place_id)
           OR (q.primary_place_id, q.candidate_place_id) = (v.place_id, o.place_id)))
"""
# Every pending queue row whose places are both active, in the queue's own orientation.
PENDING_PAIRS = """
  q.id AS queue_id
  FROM conflation_review_queue q
  JOIN tmp_food_match_keys o ON o.place_id = q.primary_place_id
  JOIN tmp_food_match_keys v ON v.place_id = q.candidate_place_id
  WHERE q.status = 'pending'
"""


def score_pairs(cur: psycopg.Cursor[DictRow], table: str, pairs: str) -> None:
    """Creates the temp table `table` of the scored `pairs` (NEARBY_PAIRS or PENDING_PAIRS): the
    distance, the name similarity, whether the pair merges automatically and whether it reaches
    the review threshold (spec A1-6). Needs tmp_food_match_keys."""
    (near, far) = DISTANCE_BANDS
    params = {
        "near_m": near[0], "near_merge": near[1], "near_review": near[2],
        "far_m": far[0], "far_merge": far[1], "far_review": far[2],
        "phone_m": PHONE_ONLY_M, "phone_sim": PHONE_ONLY_SIMILARITY,
        "same_group": _category_pairs(CATEGORY_GROUPS),
        "cross_group": _category_pairs(tuple(CROSS_GROUP_PAIRS)),
        "cross_sim": CROSS_GROUP_SIMILARITY,
    }  # fmt: skip
    # Materialised because merging deactivates rows that the matching reads. The thresholds are cast
    # to real, the type of similarity(), so that a score equal to a threshold reaches it.
    cur.execute(
        "CREATE TEMP TABLE " + table + " ON COMMIT DROP AS"  # noqa: S608  (constant names only)
        """
        WITH pairs AS (
          SELECT o.place_id AS survivor_id, v.place_id AS loser_id,
                 o.source = 'osm' AND v.source = 'osm' AS both_osm,
                 ST_Distance(o.geom::geography, v.geom::geography) AS dist_m,
                 COALESCE(GREATEST(
                   similarity(o.roman_en, v.roman_en), similarity(o.roman_en, v.roman_bn),
                   similarity(o.roman_bn, v.roman_en), similarity(o.roman_bn, v.roman_bn)
                 ), 0) AS name_sim,
                 (o.phone_unique_in_source AND v.phone_unique_in_source
                  AND o.phone_e164 = v.phone_e164) AS phone_match,
                 o.category || '|' || v.category = ANY (%(same_group)s) AS same_group,
                 o.category || '|' || v.category = ANY (%(cross_group)s) AS cross_group,
        """
        + pairs
        + """
        ),
        scored AS (
          SELECT *,
                 CASE WHEN dist_m <= %(near_m)s THEN %(near_merge)s
                      WHEN dist_m <= %(far_m)s THEN %(far_merge)s END::real AS merge_at,
                 CASE WHEN dist_m <= %(near_m)s THEN %(near_review)s
                      WHEN dist_m <= %(far_m)s THEN %(far_review)s END::real AS review_at,
                 -- A neighbouring group counts only with close names or one phone.
                 (same_group OR (cross_group AND (name_sim >= %(cross_sim)s::real OR phone_match)))
                   AS compatible
          FROM pairs
        ),
        decided AS (
          SELECT *,
                 CASE
                   WHEN both_osm OR NOT (same_group OR cross_group) THEN false
                   WHEN dist_m > %(far_m)s THEN phone_match AND name_sim >= %(phone_sim)s::real
                   ELSE (name_sim >= merge_at AND compatible)
                        OR (phone_match AND name_sim >= review_at)
                 END AS auto_merge
          FROM scored
        )
        SELECT queue_id, survivor_id, loser_id, dist_m, name_sim, auto_merge, both_osm,
               COALESCE(name_sim >= review_at, false) AS reviewable
        FROM decided
        """,
        params,
    )


def conflate_osm_and_overture(cur: psycopg.Cursor[DictRow]) -> dict[str, int]:
    """Merges or queues each place with its best match among the places that rank above it
    (ADR-F02): the one that merges, then the most similar, then the nearest. Two OSM places are
    only ever queued."""
    build_match_keys(cur)
    score_pairs(cur, "tmp_food_pairs", NEARBY_PAIRS)
    cur.execute("DELETE FROM tmp_food_pairs WHERE NOT (auto_merge OR reviewable)")
    _add_foursquare_links(cur)
    _add_brand_matches(cur)
    merges = _group_merges(cur)
    cur.execute(
        "CREATE TEMP TABLE tmp_food_merges (survivor_id uuid NOT NULL, loser_id uuid PRIMARY KEY,"
        " position integer NOT NULL) ON COMMIT DROP"
    )
    with cur.copy("COPY tmp_food_merges (survivor_id, loser_id, position) FROM STDIN") as copy:
        for merge in merges:
            copy.write_row(merge)
    # Every pair that did not merge, with each place's best partner: the most similar, then the
    # nearest. A place merged in this run is settled.
    cur.execute(
        """
        CREATE TEMP TABLE tmp_food_queued ON COMMIT DROP AS
        SELECT DISTINCT ON (loser_id) survivor_id, loser_id, dist_m, name_sim
        FROM tmp_food_pairs p
        WHERE NOT EXISTS (SELECT 1 FROM tmp_food_merges m
                          WHERE m.loser_id IN (p.survivor_id, p.loser_id))
        ORDER BY loser_id, name_sim DESC, dist_m, survivor_id
        """
    )
    # In the order the groups were joined, so that a survivor takes each missing value from the
    # earliest merge that has it.
    for survivor_id, loser_id, _ in merges:
        merge_places(cur, loser_id, survivor_id, IMPORTER, refresh_youtube_shares=False)
    if merges:
        cur.execute("SELECT ugc.refresh_youtube_view_counts()")
    # An open or dismissed queue row whose pair this run merged is settled.
    cur.execute(
        """
        UPDATE conflation_review_queue q SET status = 'merged'
        FROM places a, places b
        WHERE a.id = q.primary_place_id AND b.id = q.candidate_place_id
          AND q.status IN ('pending', 'dismissed')
          AND COALESCE(a.merged_into, a.id) = COALESCE(b.merged_into, b.id)
          AND (a.id IN (SELECT loser_id FROM tmp_food_merges)
               OR b.id IN (SELECT loser_id FROM tmp_food_merges))
        """
    )
    cur.execute(
        """
        INSERT INTO conflation_review_queue
          (primary_place_id, candidate_place_id, distance_m, name_similarity)
        SELECT pair.primary_id, pair.candidate_id,
               round(q.dist_m::numeric, 2), round(q.name_sim::numeric, 2)
        FROM tmp_food_queued q
        -- A pair already queued the other way round keeps its orientation.
        CROSS JOIN LATERAL (
          SELECT CASE WHEN reverse.id IS NULL THEN q.survivor_id ELSE q.loser_id END AS primary_id,
                 CASE WHEN reverse.id IS NULL THEN q.loser_id ELSE q.survivor_id END AS candidate_id
          FROM (SELECT 1) one
          LEFT JOIN conflation_review_queue reverse
            ON reverse.primary_place_id = q.loser_id AND reverse.candidate_place_id = q.survivor_id
        ) pair
        ORDER BY q.name_sim DESC, q.dist_m, q.loser_id
        -- Only an automated drop is scored again; every other status is a decision or still open.
        ON CONFLICT (primary_place_id, candidate_place_id) DO UPDATE
          SET status = 'pending', distance_m = EXCLUDED.distance_m,
              name_similarity = EXCLUDED.name_similarity
          WHERE conflation_review_queue.status = 'dismissed'
        """
    )
    # Counted from this run's pairs: a pair that is already queued still counts.
    cur.execute(
        """
        SELECT (SELECT COUNT(*) FROM tmp_food_merges) AS auto_merged,
               (SELECT COUNT(*) FROM tmp_food_queued) AS review_queued
        """
    )
    (counts,) = cur.fetchall()
    return dict(counts)


def _add_foursquare_links(cur: psycopg.Cursor[DictRow]) -> None:
    """Adds a merging pair for each Overture row and Foursquare place with the same fsq_place_id
    within FOURSQUARE_LINK_M, unless a human rejected it. Its similarity counts as 1, so that it
    is joined before any other pair."""
    cur.execute(
        """
        INSERT INTO tmp_food_pairs
          (queue_id, survivor_id, loser_id, dist_m, name_sim, auto_merge, both_osm, reviewable)
        SELECT NULL, o.place_id, v.place_id, ST_Distance(o.geom::geography, v.geom::geography),
               1, true, false, true
        FROM tmp_food_match_keys o
        JOIN tmp_food_match_keys v
          ON o.fsq_link = v.fsq_link AND o.source <> v.source
         AND (o.survivor_rank, o.first_seen_at, o.place_id)
             < (v.survivor_rank, v.first_seen_at, v.place_id)
         AND ST_DWithin(o.geom::geography, v.geom::geography, %(link_m)s)
        WHERE NOT EXISTS (
          SELECT 1 FROM conflation_review_queue q
          WHERE q.status = 'rejected'
            AND ((q.primary_place_id, q.candidate_place_id) = (o.place_id, v.place_id)
                 OR (q.primary_place_id, q.candidate_place_id) = (v.place_id, o.place_id)))
        """,
        {"link_m": FOURSQUARE_LINK_M},
    )


def _add_brand_matches(cur: psycopg.Cursor[DictRow]) -> None:
    """Adds a merging pair for each AllThePlaces or chain row and national place within
    BRAND_MATCH_M whose brand matches: the same brand:wikidata, or a name key of one equal to a name
    or brand key of the other (ADR-F07), or the chain branch was placed on it (B-6). Unless a human
    rejected it."""
    cur.execute(
        """
        INSERT INTO tmp_food_pairs
          (queue_id, survivor_id, loser_id, dist_m, name_sim, auto_merge, both_osm, reviewable)
        SELECT NULL, o.place_id, v.place_id, ST_Distance(o.geom::geography, v.geom::geography),
               1, true, false, true
        FROM tmp_food_match_keys o
        JOIN tmp_food_match_keys v
          ON o.source = ANY (%(national)s) AND v.source = ANY (%(feeds)s)
         AND o.geom && ST_Expand(v.geom, 0.0015)
         AND ST_DWithin(o.geom::geography, v.geom::geography, %(brand_m)s)
         AND (o.brand_wikidata = v.brand_wikidata
              OR ARRAY[o.roman_en, o.roman_bn, o.brand_key]
                 && ARRAY[v.roman_en, v.roman_bn, v.brand_key]
              -- A chain branch merges with the place it was matched to by phone or area (B-6).
              OR v.chain_match = o.place_id)
        WHERE NOT EXISTS (
          SELECT 1 FROM conflation_review_queue q
          WHERE q.status = 'rejected'
            AND ((q.primary_place_id, q.candidate_place_id) = (o.place_id, v.place_id)
                 OR (q.primary_place_id, q.candidate_place_id) = (v.place_id, o.place_id)))
        """,
        {
            "national": list(NATIONAL_SOURCES),
            "feeds": list(BRAND_FEED_SOURCES),
            "brand_m": BRAND_MATCH_M,
        },
    )


def _group_merges(cur: psycopg.Cursor[DictRow]) -> list[tuple[str, str, int]]:
    """Joins the pairs that merge into groups, strongest pair first, and returns (survivor, loser,
    position) for every other member of each group: every loser points straight at its group's
    survivor, the member that ranks first (ADR-F02). A pair that would put two OSM places in one
    group is skipped: OSM duplicates are only queued."""
    cur.execute(
        """
        SELECT p.survivor_id::text AS a, p.loser_id::text AS b
        FROM tmp_food_pairs p WHERE p.auto_merge
        ORDER BY p.name_sim DESC, p.dist_m, p.survivor_id, p.loser_id
        """
    )
    edges = [(row["a"], row["b"]) for row in cur.fetchall()]
    cur.execute(
        """
        SELECT place_id::text AS id, source = 'osm' AS is_osm,
               row_number() OVER (ORDER BY survivor_rank, first_seen_at, place_id) AS rank
        FROM tmp_food_match_keys
        WHERE place_id IN (SELECT survivor_id FROM tmp_food_pairs WHERE auto_merge
                           UNION SELECT loser_id FROM tmp_food_pairs WHERE auto_merge)
        """
    )
    members = {row["id"]: (int(row["rank"]), bool(row["is_osm"])) for row in cur.fetchall()}
    parent = {place: place for place in members}
    has_osm = {place: osm for place, (_, osm) in members.items()}
    joined_at: dict[str, int] = {}

    def root(place: str) -> str:
        while parent[place] != place:
            parent[place] = parent[parent[place]]
            place = parent[place]
        return place

    for position, (a, b) in enumerate(edges, start=1):
        ra, rb = root(a), root(b)
        if ra == rb or (has_osm[ra] and has_osm[rb]):
            continue
        parent[rb] = ra
        has_osm[ra] = has_osm[ra] or has_osm[rb]
        joined_at.setdefault(a, position)
        joined_at.setdefault(b, position)

    groups: dict[str, list[str]] = {}
    for place in joined_at:
        groups.setdefault(root(place), []).append(place)
    merges: list[tuple[str, str, int]] = []
    for group in groups.values():
        survivor = min(group, key=lambda place: members[place][0])
        merges += [(survivor, p, joined_at[p]) for p in group if p != survivor]
    return sorted(merges, key=lambda merge: merge[2])


def backfill_merged_into(conn: psycopg.Connection[DictRow]) -> int:
    """Recomputes survivor -> loser pairs from merged_source_ids (Slice 0B.8)."""
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE places loser
            SET merged_into = pair.survivor_id, updated_at = now()
            FROM (
              SELECT DISTINCT ON (member.source_id) member.source_id, s.id AS survivor_id
              FROM places s
              CROSS JOIN LATERAL jsonb_array_elements_text(s.merged_source_ids)
                                 AS member (source_id)
              WHERE s.overlay_type = 'food' AND s.source = 'osm'
              ORDER BY member.source_id, s.is_active DESC, s.updated_at DESC, s.id
            ) pair
            WHERE loser.source = 'overture' AND loser.source_id = pair.source_id
              AND loser.merged_into IS NULL
            """
        )
        updated = cur.rowcount
        # Their records follow them to the survivor (ADR-F03).
        cur.execute(
            """
            UPDATE place_source_records r SET place_id = p.merged_into
            FROM places p
            WHERE r.place_id = p.id AND p.merged_into IS NOT NULL
            """
        )
    conn.commit()
    return updated
