"""Destination YouTube video-to-POI matcher runner for Travel places."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import psycopg
from psycopg.rows import DictRow

from travel_shared.cache import bump_travel_epoch
from travel_shared.db import finish_sync_run, now_bst, now_bst_ymd, start_sync_run
from travel_video_match.chapters import parse_video_chapters
from travel_video_match.scoring import (
    PENDING_THRESHOLD,
    MatchCandidateScore,
    TravelPlaceInput,
    TravelVideoInput,
    score_video_against_place,
)

SYNC_SOURCE = "travel_video_match"


@dataclass(frozen=True)
class VideoMatchSummary:
    run_id: int
    videos_scanned: int
    auto_approved_count: int
    pending_count: int
    rejected_count: int
    places_rebuilt: int
    epoch: int | None


def match_travel_videos(
    conn: psycopg.Connection[DictRow],
    *,
    max_videos: int = 200,
    max_matches_per_video: int = 10,
    rematch_all: bool = False,
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
    dataset_version: str | None = None,
) -> VideoMatchSummary:
    """Match available Travel YouTube videos to active Travel POIs and rebuild media arrays."""
    started_at = now_bst()
    version = dataset_version or now_bst_ymd()

    with conn.transaction(), conn.cursor() as cur:
        run_id = start_sync_run(
            cur, source=SYNC_SOURCE, dataset_version=version, started_at=started_at
        )
        cur.execute(
            """
            SELECT p.id::text AS id,
                   p.district_id,
                   p.eff_name_en AS name_en,
                   p.eff_name_bn AS name_bn,
                   gd.name_en AS district_name_en,
                   gd.name_bn AS district_name_bn
            FROM public.places p
            JOIN public.geo_districts gd ON gd.id = p.district_id
            WHERE p.overlay_type = 'travel'
              AND p.is_active
              AND NOT p.is_hidden
            ORDER BY p.id ASC
            """
        )
        place_rows = list(cur.fetchall())

        cur.execute(
            """
            SELECT DISTINCT gd.id, gd.name_en, gd.name_bn
            FROM public.geo_districts gd
            ORDER BY gd.id ASC
            """
        )
        all_districts = {
            str(r["id"]): (str(r["name_en"]), str(r["name_bn"]))
            for r in cur.fetchall()
        }

        cur.execute(
            """
            SELECT v.video_id,
                   v.title,
                   coalesce(v.description, '') AS description
            FROM public.youtube_videos v
            JOIN public.youtube_channels c ON c.channel_id = v.channel_id
            WHERE c.overlay_type = 'travel'
              AND v.is_available
              AND (%s OR v.matched_at IS NULL OR v.matched_at < v.content_changed_at)
            ORDER BY v.video_id ASC
            LIMIT %s
            """,
            (rematch_all, max_videos),
        )
        videos = list(cur.fetchall())

    places: list[tuple[TravelPlaceInput, str, str]] = [
        (
            TravelPlaceInput(
                place_id=str(row["id"]),
                district_id=str(row["district_id"]),
                name_en=str(row["name_en"]) if row["name_en"] is not None else None,
                name_bn=str(row["name_bn"]) if row["name_bn"] is not None else None,
            ),
            str(row["district_name_en"]),
            str(row["district_name_bn"]),
        )
        for row in place_rows
    ]

    auto_approved_count = 0
    pending_count = 0
    rejected_count = 0
    touched_place_ids: set[str] = set()

    with conn.transaction(), conn.cursor() as cur:
        for vrow in videos:
            video_id = str(vrow["video_id"])
            title = str(vrow["title"])
            description = str(vrow["description"] or "")
            chapters = tuple(parse_video_chapters(description))
            video_input = TravelVideoInput(
                video_id=video_id,
                title=title,
                description=description,
                chapters=chapters,
            )

            all_scores: list[MatchCandidateScore] = [
                score_video_against_place(
                    video_input,
                    place,
                    d_en,
                    d_bn,
                    all_districts=all_districts,
                )
                for place, d_en, d_bn in places
            ]
            kept = sorted(
                (s for s in all_scores if s.confidence >= PENDING_THRESHOLD),
                key=lambda s: (-s.confidence, s.place_id),
            )[:max_matches_per_video]

            kept_ids = [s.place_id for s in kept]
            if kept:
                cur.execute(
                    """
                    INSERT INTO public.video_place_matches AS m (
                      video_id, place_id, confidence, method, start_seconds, status, matched_at
                    )
                    SELECT %s,
                           t.place_id,
                           t.confidence,
                           t.method,
                           t.start_seconds,
                           t.status,
                           now()
                    FROM unnest(
                      %s::uuid[],
                      %s::numeric[],
                      %s::text[],
                      %s::int[],
                      %s::text[]
                    ) AS t (place_id, confidence, method, start_seconds, status)
                    ON CONFLICT (video_id, place_id) DO UPDATE
                    SET confidence    = EXCLUDED.confidence,
                        method        = EXCLUDED.method,
                        start_seconds = EXCLUDED.start_seconds,
                        status        = EXCLUDED.status,
                        matched_at    = EXCLUDED.matched_at
                    WHERE m.status IN ('auto_approved', 'pending')
                    """,
                    (
                        video_id,
                        [s.place_id for s in kept],
                        [s.confidence for s in kept],
                        [s.method for s in kept],
                        [s.start_seconds for s in kept],
                        [s.status for s in kept],
                    ),
                )
                for s in kept:
                    if s.status == "auto_approved":
                        auto_approved_count += 1
                        touched_place_ids.add(s.place_id)
                    else:
                        pending_count += 1
                    cur.execute(
                        """
                        INSERT INTO public.video_match_log (
                          video_id, place_id, confidence, method, reason, logged_at
                        )
                        VALUES (%s, %s::uuid, %s, %s, %s, now())
                        """,
                        (video_id, s.place_id, s.confidence, s.method, f"{s.status}:{s.reason}"),
                    )
            else:
                rejected_count += 1
                best_sub = max(all_scores, key=lambda s: s.confidence, default=None)
                sub_conf = best_sub.confidence if best_sub is not None else 0.0
                sub_method = best_sub.method if best_sub is not None else "title_fuzzy"
                sub_reason = (
                    f"below_threshold:{best_sub.reason}" if best_sub is not None else "no_places"
                )
                cur.execute(
                    """
                    INSERT INTO public.video_match_log (
                      video_id, place_id, confidence, method, reason, logged_at
                    )
                    VALUES (%s, NULL, %s, %s, %s, now())
                    """,
                    (video_id, sub_conf, sub_method, sub_reason),
                )

            cur.execute(
                """
                DELETE FROM public.video_place_matches
                WHERE video_id = %s
                  AND status IN ('auto_approved', 'pending')
                  AND NOT (place_id = ANY(%s::uuid[]))
                RETURNING place_id::text AS place_id
                """,
                (video_id, kept_ids),
            )
            for deleted_row in cur.fetchall():
                touched_place_ids.add(str(deleted_row["place_id"]))

            cur.execute(
                "UPDATE public.youtube_videos SET matched_at = now() WHERE video_id = %s",
                (video_id,),
            )

        places_rebuilt = 0
        if touched_place_ids:
            sorted_places = sorted(touched_place_ids)
            cur.execute(
                "SELECT public.food_rebuild_place_media(%s::uuid[]) AS rebuilt",
                (sorted_places,),
            )
            rebuilt_row = cur.fetchone()
            if rebuilt_row is not None and rebuilt_row["rebuilt"] is not None:
                places_rebuilt = int(rebuilt_row["rebuilt"])

        cur.execute("SELECT ugc.refresh_travel_youtube_view_counts()")
        finish_sync_run(
            cur,
            run_id=run_id,
            imported_count=auto_approved_count,
            status="succeeded",
            dataset_version=version,
            notes={
                "videos_scanned": len(videos),
                "auto_approved_count": auto_approved_count,
                "pending_count": pending_count,
                "rejected_count": rejected_count,
                "places_rebuilt": places_rebuilt,
            },
        )

    epoch: int | None = None
    if auto_approved_count > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return VideoMatchSummary(
        run_id=run_id,
        videos_scanned=len(videos),
        auto_approved_count=auto_approved_count,
        pending_count=pending_count,
        rejected_count=rejected_count,
        places_rebuilt=places_rebuilt,
        epoch=epoch,
    )
