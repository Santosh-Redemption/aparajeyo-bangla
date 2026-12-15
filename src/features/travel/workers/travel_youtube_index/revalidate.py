"""25-day YouTube video availability revalidator and media/view-count refresher."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date

import psycopg
from psycopg.rows import DictRow

from travel_shared.cache import bump_travel_epoch
from travel_shared.db import now_bst
from travel_youtube_index.client import YouTubeDataClient
from travel_youtube_index.index import compute_video_content_hash
from travel_youtube_index.quota import DEFAULT_DAILY_BUDGET, DEFAULT_TRAVEL_CAP, try_reserve_quota

DEFAULT_STALE_DAYS = 25


@dataclass(frozen=True)
class YouTubeRevalidateSummary:
    bst_date: date
    status: str
    videos_checked: int
    videos_removed: int
    units_used: int
    places_rebuilt: int
    epoch: int | None


def revalidate_travel_videos(
    conn: psycopg.Connection[DictRow],
    yt_client: YouTubeDataClient,
    *,
    stale_days: int = DEFAULT_STALE_DAYS,
    batch_size: int = 50,
    max_batches: int = 10,
    daily_budget: int = DEFAULT_DAILY_BUDGET,
    travel_unit_cap: int = DEFAULT_TRAVEL_CAP,
    bst_date_override: date | None = None,
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
) -> YouTubeRevalidateSummary:
    """Re-verify stale Travel videos in batches of <=50 and drop removed videos immediately."""
    run_date = bst_date_override or now_bst().date()
    limit = max(1, batch_size) * max(1, max_batches)

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT v.video_id
            FROM public.youtube_videos v
            JOIN public.youtube_channels c ON c.channel_id = v.channel_id
            WHERE c.overlay_type = 'travel'
              AND v.is_available
              AND v.last_verified_at < now() - make_interval(days => %s)
            ORDER BY v.last_verified_at ASC, v.video_id ASC
            LIMIT %s
            """,
            (stale_days, limit),
        )
        stale_ids = [str(row["video_id"]) for row in cur.fetchall()]

    videos_checked = 0
    videos_removed = 0
    units_used = 0
    removed_ids: list[str] = []
    deferred = False

    for offset in range(0, len(stale_ids), batch_size):
        batch = stale_ids[offset : offset + batch_size]
        with conn.transaction(), conn.cursor() as cur:
            reserved = try_reserve_quota(
                cur,
                run_date,
                units=1,
                daily_budget=daily_budget,
                travel_cap=travel_unit_cap,
            )
        if not reserved:
            deferred = True
            break

        units_used += 1
        returned = {video.video_id: video for video in yt_client.list_videos(batch)}
        available_videos = [v for v in returned.values() if v.is_available]
        batch_removed = [
            vid for vid in batch if vid not in returned or not returned[vid].is_available
        ]

        with conn.transaction(), conn.cursor() as cur:
            for video in available_videos:
                content_hash = compute_video_content_hash(video.title, video.description)
                cur.execute(
                    """
                    UPDATE public.youtube_videos
                    SET title              = %s,
                        description        = %s,
                        duration_seconds   = %s,
                        view_count         = COALESCE(%s, view_count),
                        is_available       = true,
                        last_verified_at   = now(),
                        content_hash       = %s,
                        content_changed_at = CASE
                          WHEN content_hash IS DISTINCT FROM %s THEN now()
                          ELSE content_changed_at
                        END
                    WHERE video_id = %s
                    """,
                    (
                        video.title,
                        video.description,
                        max(0, video.duration_seconds),
                        video.view_count,
                        content_hash,
                        content_hash,
                        video.video_id,
                    ),
                )

            if batch_removed:
                cur.execute(
                    """
                    UPDATE public.youtube_videos
                    SET is_available     = false,
                        last_verified_at = now()
                    WHERE video_id = ANY(%s)
                      AND is_available
                    RETURNING video_id
                    """,
                    (batch_removed,),
                )
                newly_removed = [str(r["video_id"]) for r in cur.fetchall()]
                removed_ids.extend(newly_removed)
                videos_removed += len(newly_removed)
                # Ensure already-flagged or missing IDs still advance last_verified_at.
                cur.execute(
                    "UPDATE public.youtube_videos SET last_verified_at = now() "
                    "WHERE video_id = ANY(%s)",
                    (batch_removed,),
                )

        videos_checked += len(batch)

    places_rebuilt = 0
    final_status = "deferred" if deferred else "succeeded"

    with conn.transaction(), conn.cursor() as cur:
        if removed_ids:
            cur.execute(
                """
                SELECT DISTINCT m.place_id::text AS place_id
                FROM public.video_place_matches m
                JOIN public.places p ON p.id = m.place_id
                WHERE p.overlay_type = 'travel'
                  AND m.video_id = ANY(%s)
                ORDER BY place_id ASC
                """,
                (removed_ids,),
            )
            linked_place_ids = [str(r["place_id"]) for r in cur.fetchall()]
            if linked_place_ids:
                cur.execute(
                    "SELECT public.food_rebuild_place_media(%s::uuid[]) AS rebuilt",
                    (linked_place_ids,),
                )
                rebuilt_row = cur.fetchone()
                if rebuilt_row is not None and rebuilt_row["rebuilt"] is not None:
                    places_rebuilt = int(rebuilt_row["rebuilt"])

        cur.execute("SELECT ugc.refresh_travel_youtube_view_counts()")
        cur.execute(
            """
            INSERT INTO public.youtube_revalidate_runs AS r (
              bst_date, status, batch_size, videos_checked, videos_removed,
              units_used, started_at, finished_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, now(), now())
            ON CONFLICT (bst_date) DO UPDATE
            SET status         = EXCLUDED.status,
                batch_size     = EXCLUDED.batch_size,
                videos_checked = r.videos_checked + EXCLUDED.videos_checked,
                videos_removed = r.videos_removed + EXCLUDED.videos_removed,
                units_used     = r.units_used + EXCLUDED.units_used,
                finished_at    = now()
            """,
            (run_date, final_status, batch_size, videos_checked, videos_removed, units_used),
        )

    epoch: int | None = None
    if videos_removed > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return YouTubeRevalidateSummary(
        bst_date=run_date,
        status=final_status,
        videos_checked=videos_checked,
        videos_removed=videos_removed,
        units_used=units_used,
        places_rebuilt=places_rebuilt,
        epoch=epoch,
    )
