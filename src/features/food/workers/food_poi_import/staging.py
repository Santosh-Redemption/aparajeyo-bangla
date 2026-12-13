"""The staging table both sources share, and its SQL (Guide Appendix A.11).

geo_districts and geo_upazilas are keyed by `id` here, not by the appendix's district_id /
upazila_id. Every function runs inside the caller's transaction.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import DictRow

from food_shared.bangla_norm import match_keys
from food_shared.db import stable_uuid_v4

log = logging.getLogger(__name__)


class ImportSanityError(RuntimeError):
    """A source looks truncated, so the run must not change anything."""


@dataclass(frozen=True)
class Candidate:
    source: str
    source_id: str
    name_en: str | None
    name_bn: str | None
    # None only for a candidate rejected as unmapped_category.
    category: str | None
    cuisines: list[str]
    tags: dict[str, Any]
    source_license: str
    source_confidence: float | None
    lng: float
    lat: float
    # Set for a candidate that is logged to food_import_rejects instead of being staged.
    reject_reason: str | None = None
    # Why the Reality Gate holds it back (ADR-F06); empty for a place to publish.
    quarantine_reasons: tuple[str, ...] = ()


def create_candidates(cur: psycopg.Cursor[DictRow], candidates: list[Candidate]) -> None:
    cur.execute(
        """
        CREATE TEMP TABLE tmp_food_candidates (
          cand_id           bigserial PRIMARY KEY,
          id                uuid NOT NULL,
          source            text NOT NULL,
          source_id         text NOT NULL,
          name_en           text,
          name_bn           text,
          name_norm         text NOT NULL,
          name_roman        text,
          category          text,
          cuisines          text[] NOT NULL,
          tags              jsonb NOT NULL,
          source_license    text NOT NULL,
          source_confidence numeric(3,2),
          geom              geometry(Point, 4326) NOT NULL,
          district_id       text,
          upazila_id        text,
          reject_reason     text,
          quarantine_reasons text[] NOT NULL DEFAULT '{}',
          UNIQUE (source, source_id)
        ) ON COMMIT DROP
        """
    )
    append_candidates(cur, candidates)


def append_candidates(cur: psycopg.Cursor[DictRow], candidates: list[Candidate]) -> None:
    """Adds candidates to tmp_food_candidates: chain branches, once they are placed (v0.6 B-6)."""
    with cur.copy(
        "COPY tmp_food_candidates (id, source, source_id, name_en, name_bn, name_norm, name_roman,"
        " category, cuisines, tags, source_license, source_confidence, geom, reject_reason,"
        " quarantine_reasons)"
        " FROM STDIN"
    ) as copy:
        for c in candidates:
            copy.write_row(
                (
                    stable_uuid_v4(c.source, c.source_id),
                    c.source,
                    c.source_id,
                    c.name_en,
                    c.name_bn,
                    *match_keys(c.name_bn or c.name_en),  # name_norm, name_roman
                    c.category,
                    c.cuisines,
                    json.dumps(c.tags, ensure_ascii=False, default=str),
                    c.source_license,
                    c.source_confidence,
                    f"SRID=4326;POINT({c.lng!r} {c.lat!r})",
                    c.reject_reason,
                    list(c.quarantine_reasons),
                )
            )


# Districts on the Bay of Bengal (HDX COD-AB v03 pcodes). Only these may claim a point just
# outside their polygon: the coarse coastline cuts off real beachfront places. Every other edge
# is a land border, where a point outside the polygon is in India or Myanmar.
COASTAL_DISTRICT_IDS = (
    "BD1004",  # Barguna
    "BD1006",  # Barishal
    "BD1009",  # Bhola
    "BD1078",  # Patuakhali
    "BD1079",  # Pirojpur
    "BD2015",  # Chattogram
    "BD2022",  # Cox's Bazar
    "BD2030",  # Feni
    "BD2051",  # Lakshmipur
    "BD2075",  # Noakhali
    "BD4001",  # Bagerhat
    "BD4047",  # Khulna
    "BD4087",  # Satkhira
)
# Beachfront places sit at most about 100 m outside the coastline; border leaks start near 200 m.
COASTAL_TOLERANCE_M = 150

# An addr:country tag that names another country.
_FOREIGN_COUNTRY_SQL = "upper(NULLIF(btrim(c.tags->>'addr:country'), '')) <> 'BD'"
# An Indian phone number. A typo can put one on a real place inside Bangladesh, so this marker
# only counts for points outside every district.
_INDIAN_PHONE_SQL = (
    "(COALESCE(c.tags->>'phone', '') ~ '(\\+|(^|\\D)00)\\s*91'"
    " OR COALESCE(c.tags->>'contact:phone', '') ~ '(\\+|(^|\\D)00)\\s*91')"
)


def assign_admin_areas(cur: psycopg.Cursor[DictRow]) -> None:
    cur.execute(
        """
        UPDATE tmp_food_candidates c SET district_id = (
          SELECT gd.id FROM geo_districts gd
          WHERE ST_Covers(gd.geom, c.geom)
          ORDER BY gd.id LIMIT 1)
        """
    )
    # The && prefilter (0.0025 degrees is at least 250 m here) lets the GiST index skip
    # distant polygons: the Overture bbox holds many points outside Bangladesh.
    cur.execute(
        f"""
        UPDATE tmp_food_candidates c SET district_id = (
          SELECT gd.id FROM geo_districts gd
          WHERE gd.id = ANY(%(coastal)s::bpchar[])
            AND gd.geom && ST_Expand(c.geom, 0.0025)
            AND ST_DWithin(gd.geom::geography, c.geom::geography, %(tolerance)s)
          ORDER BY ST_Distance(gd.geom::geography, c.geom::geography), gd.id LIMIT 1)
        WHERE c.district_id IS NULL
          AND NOT {_INDIAN_PHONE_SQL}
          AND NOT COALESCE({_FOREIGN_COUNTRY_SQL}, false)
        """,  # noqa: S608  (constant SQL fragments only)
        {"coastal": list(COASTAL_DISTRICT_IDS), "tolerance": COASTAL_TOLERANCE_M},
    )
    cur.execute(
        """
        UPDATE tmp_food_candidates c SET upazila_id = (
          SELECT gu.id FROM geo_upazilas gu
          WHERE gu.district_id = c.district_id AND ST_Covers(gu.geom, c.geom)
          ORDER BY gu.id LIMIT 1)
        WHERE c.district_id IS NOT NULL
        """
    )
    # The upazila polygons leave gaps inside their district. This fallback only picks an upazila of
    # the district already chosen, so it cannot move a point across the border and keeps 2 km.
    # The && prefilter (0.025 degrees is at least 2.5 km here) lets the GiST index skip
    # distant polygons.
    cur.execute(
        """
        UPDATE tmp_food_candidates c SET upazila_id = (
          SELECT gu.id FROM geo_upazilas gu
          WHERE gu.district_id = c.district_id
            AND gu.geom && ST_Expand(c.geom, 0.025)
            AND ST_DWithin(gu.geom::geography, c.geom::geography, 2000)
          ORDER BY ST_Distance(gu.geom::geography, c.geom::geography), gu.id LIMIT 1)
        WHERE c.district_id IS NOT NULL AND c.upazila_id IS NULL
        """
    )


def reject_unassigned(cur: psycopg.Cursor[DictRow], run_id: int) -> int:
    """Records, then drops, the candidates a source already rejected (closed, nameless, unmapped or
    low-confidence), those with a foreign marker and those no district claimed."""
    cur.execute(
        f"""
        UPDATE tmp_food_candidates c SET reject_reason = 'foreign_country'
        WHERE c.reject_reason IS NULL
          AND (COALESCE({_FOREIGN_COUNTRY_SQL}, false)
               OR (c.district_id IS NULL AND {_INDIAN_PHONE_SQL}));
        UPDATE tmp_food_candidates SET reject_reason = 'outside_admin_polygons'
        WHERE reject_reason IS NULL AND district_id IS NULL
        """  # noqa: S608  (constant SQL fragments only)
    )
    cur.execute(
        """
        INSERT INTO food_import_rejects (run_id, source, source_id, reason, geom)
        SELECT %s, source, source_id, reject_reason, geom
        FROM tmp_food_candidates WHERE reject_reason IS NOT NULL
        """,
        (run_id,),
    )
    rejected = cur.rowcount
    cur.execute("DELETE FROM tmp_food_candidates WHERE reject_reason IS NOT NULL")
    if rejected:
        log.warning(
            "dropped %d rejected, foreign or out-of-polygon candidates (run %d)", rejected, run_id
        )
    return rejected


def present_per_feed(cur: psycopg.Cursor[DictRow], source: str) -> dict[str, int]:
    """The present rows of each feed of a source whose source_id is '<feed>:<id>' (ADR-F08)."""
    cur.execute(
        """
        SELECT split_part(source_id, ':', 1) AS feed, COUNT(*) AS present
        FROM places
        WHERE overlay_type = 'food' AND source = %s
          AND merged_into IS NULL AND missed_imports < 2
        GROUP BY 1
        """,
        (source,),
    )
    return {row["feed"]: int(row["present"]) for row in cur.fetchall()}


def require_complete_source(cur: psycopg.Cursor[DictRow], source: str) -> dict[str, int]:
    """Raises unless the source has candidates for at least 80 % of its present rows: not merged and
    not missed twice, published or quarantined (ADR-F06), so that a gate rule never trips it.
    Returns both counts, for the run notes."""
    cur.execute(
        """
        SELECT
          (SELECT COUNT(*) FROM tmp_food_candidates WHERE source = %(source)s) AS candidates,
          (SELECT COUNT(*) FROM places
           WHERE overlay_type = 'food' AND source = %(source)s
             AND merged_into IS NULL AND missed_imports < 2) AS present
        """,
        {"source": source},
    )
    (row,) = cur.fetchall()
    if row["candidates"] * 5 < row["present"] * 4:
        raise ImportSanityError(
            f"{source}: {row['candidates']} candidates for {row['present']} present rows"
            " (below 80 %)"
        )
    return {"staged": int(row["candidates"]), "present": int(row["present"])}


def require_no_orphaned_merges(cur: psycopg.Cursor[DictRow]) -> None:
    """Raises while an inactive row that another row lists in merged_source_ids has no merged_into
    (ADR-F01): upsert_places would reactivate it. `food-poi-import --backfill-merged-into` repairs
    them. A place_source_records row on a merged place counts too (ADR-F03)."""
    cur.execute(
        """
        SELECT
          (SELECT COUNT(DISTINCT m.id)
           FROM places s
           CROSS JOIN LATERAL jsonb_array_elements_text(s.merged_source_ids) AS member (source_id)
           JOIN places m ON m.source_id = member.source_id AND m.id <> s.id
           WHERE s.overlay_type = 'food' AND m.overlay_type = 'food'
             AND NOT m.is_active AND m.merged_into IS NULL)
          -- ADR-F03: a record must sit on the place it belongs to now, never on a merged one.
          + (SELECT COUNT(*) FROM place_source_records r
             JOIN places p ON p.id = r.place_id
             WHERE p.merged_into IS NOT NULL) AS orphans
        """
    )
    (row,) = cur.fetchall()
    if row["orphans"]:
        raise ImportSanityError(
            f"orphaned_merge: {row['orphans']} rows are listed in merged_source_ids without"
            " merged_into; run food-poi-import --backfill-merged-into first"
        )


def upsert_places(cur: psycopg.Cursor[DictRow]) -> None:
    cur.execute(
        """
        INSERT INTO places AS p (id, overlay_type, source, source_id, district_id, upazila_id, geom,
                                 name_en, name_bn, name_norm, name_roman, category, cuisines, tags,
                                 source_license, source_confidence, missed_imports, last_seen_at)
        SELECT c.id, 'food', c.source, c.source_id, c.district_id, c.upazila_id, c.geom,
               c.name_en, c.name_bn, c.name_norm, c.name_roman, c.category, c.cuisines, c.tags,
               c.source_license, c.source_confidence, 0, now()
        FROM tmp_food_candidates c
        ON CONFLICT (source, source_id) DO UPDATE SET
          district_id       = EXCLUDED.district_id,
          upazila_id        = EXCLUDED.upazila_id,
          geom              = EXCLUDED.geom,
          name_en           = EXCLUDED.name_en,
          name_bn           = EXCLUDED.name_bn,
          name_norm         = EXCLUDED.name_norm,
          name_roman        = EXCLUDED.name_roman,
          category          = EXCLUDED.category,
          cuisines          = EXCLUDED.cuisines,
          tags              = EXCLUDED.tags,
          source_license    = EXCLUDED.source_license,
          source_confidence = EXCLUDED.source_confidence,
          missed_imports    = 0,
          last_seen_at      = EXCLUDED.last_seen_at,
          -- is_active is derived (ADR-F06); a row that comes back after missing imports changes.
          updated_at        = CASE
            WHEN (p.district_id, p.upazila_id, p.geom, p.name_en, p.name_bn, p.category, p.cuisines,
                  p.tags, p.source_license, p.missed_imports >= 2)
                 IS DISTINCT FROM
                 (EXCLUDED.district_id, EXCLUDED.upazila_id, EXCLUDED.geom, EXCLUDED.name_en,
                  EXCLUDED.name_bn, EXCLUDED.category, EXCLUDED.cuisines, EXCLUDED.tags,
                  EXCLUDED.source_license, false)
            THEN now() ELSE p.updated_at END
        """
    )
    # Each staged row's own record (ADR-F03). A merged row's record stays on its survivor.
    cur.execute(
        """
        INSERT INTO place_source_records AS r (place_id, source, source_id, license, last_seen_at)
        SELECT COALESCE(p.merged_into, p.id), c.source, c.source_id, c.source_license, now()
        FROM tmp_food_candidates c
        JOIN places p ON p.source = c.source AND p.source_id = c.source_id
        ON CONFLICT (source, source_id) DO UPDATE
          SET license = EXCLUDED.license, last_seen_at = EXCLUDED.last_seen_at
        """
    )


# Reasons that confirmation lifts: by a merge with an independent source, or a confident video.
CONFIRMABLE_REASONS = ("low_confidence_unconfirmed", "home_kitchen", "fsq_stale")
INDEPENDENT_SOURCES = ("osm", "foursquare", "alltheplaces", "chain_scraper")
# An approved video match confirms, and so does a machine match at or above this (Guide §13 item 5).
CONFIRMING_MATCH = 0.85


def apply_reality_gate(cur: psycopg.Cursor[DictRow]) -> None:
    """Publishes or quarantines every staged place that is not merged (ADR-F06): publish_state and
    quarantine_reasons, which only this step writes. An editor's publish_state_override still
    wins. A place whose state does not change is not touched, so a re-import changes nothing.

    Confirmation lifts the CONFIRMABLE_REASONS: a record of an independent source on the place (it
    merged into it), or a video match that is approved or at least CONFIRMING_MATCH. A brand-name
    text match is never confirmation."""
    cur.execute(
        """
        WITH decided AS (
          SELECT p.id,
                 CASE WHEN EXISTS (
                        SELECT 1 FROM place_source_records r
                        WHERE r.place_id = p.id AND r.source = ANY (%(independent)s)
                          AND r.source <> p.source)
                      OR EXISTS (
                        SELECT 1 FROM video_place_matches m
                        WHERE m.place_id = p.id
                          AND (m.status = 'approved'
                               OR (m.status IN ('auto_approved', 'pending')
                                   AND m.confidence >= %(confirming)s)))
                   THEN ARRAY(SELECT reason FROM unnest(c.quarantine_reasons) AS reason
                              WHERE reason <> ALL (%(confirmable)s))
                   ELSE c.quarantine_reasons
                 END AS reasons
          FROM tmp_food_candidates c
          JOIN places p ON p.source = c.source AND p.source_id = c.source_id
          WHERE p.merged_into IS NULL
        ),
        stated AS (
          SELECT id, reasons,
                 CASE WHEN cardinality(reasons) = 0 THEN 'published' ELSE 'quarantined' END AS state
          FROM decided
        )
        UPDATE places p
        SET quarantine_reasons = s.reasons, publish_state = s.state, updated_at = now()
        FROM stated s
        WHERE p.id = s.id
          AND (p.quarantine_reasons, p.publish_state) IS DISTINCT FROM (s.reasons, s.state)
        """,
        {
            "independent": list(INDEPENDENT_SOURCES),
            "confirming": CONFIRMING_MATCH,
            "confirmable": list(CONFIRMABLE_REASONS),
        },
    )


def deactivate_missing(
    cur: psycopg.Cursor[DictRow], source: str, feeds: list[str] | None = None
) -> None:
    """Counts a missed import for each of the source's rows absent from staging; the second miss
    deactivates the row. With `feeds`, only the rows of those feeds ('<feed>:<id>', ADR-F08)."""
    cur.execute(
        """
        UPDATE places p
        SET missed_imports = p.missed_imports + 1,
            -- The second miss deactivates it: is_active is derived from missed_imports (ADR-F06).
            updated_at     = CASE WHEN p.missed_imports + 1 >= 2 AND p.is_active THEN now()
                                  ELSE p.updated_at END
        WHERE p.overlay_type = 'food'
          AND p.source = %(source)s
          AND p.merged_into IS NULL
          AND (%(feeds)s::text[] IS NULL OR split_part(p.source_id, ':', 1) = ANY (%(feeds)s))
          AND NOT EXISTS (SELECT 1 FROM tmp_food_candidates c
                          WHERE c.source = p.source AND c.source_id = p.source_id)
        """,
        {"source": source, "feeds": feeds},
    )


def count_changed_places(cur: psycopg.Cursor[DictRow]) -> int:
    """Places this transaction inserted or visibly changed: every such write sets updated_at to the
    transaction's now()."""
    cur.execute(
        "SELECT COUNT(*) AS changed FROM places WHERE overlay_type = 'food' AND updated_at = now()"
    )
    (row,) = cur.fetchall()
    return int(row["changed"])
