"""Offline channel uploads indexer for Travel YouTube channels."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date

import psycopg
from psycopg.rows import DictRow

from travel_shared.cache import bump_travel_epoch
from travel_shared.db import finish_sync_run, now_bst, now_bst_ymd, start_sync_run
from travel_youtube_index.client import PAGE_SIZE, YouTubeDataClient, YouTubeVideoMetadata
from travel_youtube_index.quota import DEFAULT_DAILY_BUDGET, DEFAULT_TRAVEL_CAP, try_reserve_quota

SYNC_SOURCE = "travel_youtube_index"
WORKFLOW_NAME = "travel_youtube_index"


@dataclass(frozen=True)
class YouTubeIndexSummary:
    run_id: int
    bst_date: date
    channels_scanned: int
    channels_deferred: int
    channels_failed: int
    pages_fetched: int
    videos_new: int
    units_used: int
    epoch: int | None


def compute_video_content_hash(title: str, description: str) -> str:
    """Compute SHA-256 content hash matching text fields read by video matcher."""
    return hashlib.sha256(f"{title}\x00{description}".encode()).hexdigest()


def _upsert_youtube_video(
    cur: psycopg.Cursor[DictRow],
    *,
    channel_id: str,
    video: YouTubeVideoMetadata,
) -> bool:
    vid_channel = video.channel_id or channel_id
    content_hash = compute_video_content_hash(video.title, video.description)
    cur.execute(
        """
        INSERT INTO public.youtube_videos (
          video_id, channel_id, title, description,
          published_at, duration_seconds, view_count,
          is_available, last_verified_at, content_hash, content_changed_at
        )
        VALUES (
          %s, %s, %s, %s,
          %s::timestamptz, %s, %s,
          %s, now(), %s, now()
        )
        ON CONFLICT (video_id) DO UPDATE
        SET title              = EXCLUDED.title,
            description        = EXCLUDED.description,
            published_at       = EXCLUDED.published_at,
            duration_seconds   = EXCLUDED.duration_seconds,
            view_count         = COALESCE(EXCLUDED.view_count, public.youtube_videos.view_count),
            is_available       = EXCLUDED.is_available,
            last_verified_at   = now(),
            content_hash       = EXCLUDED.content_hash,
            content_changed_at = CASE
              WHEN public.youtube_videos.content_hash IS DISTINCT FROM EXCLUDED.content_hash
                THEN now()
              ELSE public.youtube_videos.content_changed_at
            END
        RETURNING (xmax = 0) AS inserted
        """,
        (
            video.video_id,
            vid_channel,
            video.title,
            video.description,
            video.published_at,
            max(0, video.duration_seconds),
            video.view_count,
            video.is_available,
            content_hash,
        ),
    )
    row = cur.fetchone()
    return bool(row and row["inserted"])


def _upsert_channel_run(
    cur: psycopg.Cursor[DictRow],
    *,
    channel_id: str,
    bst_date: date,
    status: str,
    pages_fetched: int,
    videos_new: int,
    units_used: int,
    error: str | None = None,
) -> None:
    cur.execute(
        """
        INSERT INTO public.youtube_index_runs AS r (
          channel_id, bst_date, status, attempts,
          pages_fetched, videos_new, units_used, started_at, finished_at, error
        )
        VALUES (
          %s, %s, %s, 1,
          %s, %s, %s, now(), now(), %s
        )
        ON CONFLICT (channel_id, bst_date) DO UPDATE
        SET status        = EXCLUDED.status,
            attempts      = r.attempts + 1,
            pages_fetched = r.pages_fetched + EXCLUDED.pages_fetched,
            videos_new    = r.videos_new + EXCLUDED.videos_new,
            units_used    = r.units_used + EXCLUDED.units_used,
            finished_at   = now(),
            error         = EXCLUDED.error
        """,
        (channel_id, bst_date, status, pages_fetched, videos_new, units_used, error),
    )


def _record_dead_letter(
    cur: psycopg.Cursor[DictRow],
    *,
    channel_id: str,
    bst_date: date,
    exc: BaseException,
) -> None:
    cur.execute(
        """
        INSERT INTO public.youtube_dead_letters AS d (
          workflow, step, idempotency_key, payload, error_class, error_message,
          first_failed_at, last_failed_at
        )
        VALUES (%s, 'index_channel', %s, %s::jsonb, %s, %s, now(), now())
        ON CONFLICT (workflow, step, idempotency_key) DO UPDATE
        SET payload        = EXCLUDED.payload,
            error_class    = EXCLUDED.error_class,
            error_message  = EXCLUDED.error_message,
            attempts       = d.attempts + 1,
            last_failed_at = now(),
            resolved_at    = NULL
        """,
        (
            WORKFLOW_NAME,
            f"{channel_id}:{bst_date.isoformat()}",
            json.dumps({"channel_id": channel_id, "bst_date": bst_date.isoformat()}),
            type(exc).__name__,
            str(exc)[:500],
        ),
    )


def index_travel_channels(
    conn: psycopg.Connection[DictRow],
    yt_client: YouTubeDataClient,
    *,
    max_pages_per_channel: int = 3,
    daily_budget: int = DEFAULT_DAILY_BUDGET,
    travel_unit_cap: int = DEFAULT_TRAVEL_CAP,
    bst_date_override: date | None = None,
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
    dataset_version: str | None = None,
) -> YouTubeIndexSummary:
    """Index active Travel YouTube channels using strictly 1-unit list calls."""
    started_at = now_bst()
    run_date = bst_date_override or started_at.date()
    version = dataset_version or now_bst_ymd()

    with conn.transaction(), conn.cursor() as cur:
        run_id = start_sync_run(
            cur, source=SYNC_SOURCE, dataset_version=version, started_at=started_at
        )
        cur.execute(
            """
            SELECT channel_id, uploads_playlist_id, backfill_page_token, backfill_complete
            FROM public.youtube_channels
            WHERE overlay_type = 'travel'
              AND is_active
            ORDER BY channel_id ASC
            """
        )
        channels = list(cur.fetchall())

    total_pages = 0
    total_videos_new = 0
    total_units = 0
    channels_deferred = 0
    channels_failed = 0
    quota_exhausted = False

    for channel in channels:
        channel_id = str(channel["channel_id"])
        playlist_id = str(channel["uploads_playlist_id"])
        page_token: str | None = (
            str(channel["backfill_page_token"])
            if channel["backfill_page_token"] is not None
            else None
        )
        backfill_complete = bool(channel["backfill_complete"])

        if quota_exhausted:
            with conn.transaction(), conn.cursor() as cur:
                _upsert_channel_run(
                    cur,
                    channel_id=channel_id,
                    bst_date=run_date,
                    status="deferred",
                    pages_fetched=0,
                    videos_new=0,
                    units_used=0,
                )
            channels_deferred += 1
            continue

        ch_pages = 0
        ch_videos_new = 0
        ch_units = 0
        ch_deferred = False

        try:
            candidate_ids: list[str] = []
            current_token = page_token

            for _ in range(max_pages_per_channel):
                with conn.transaction(), conn.cursor() as cur:
                    reserved = try_reserve_quota(
                        cur,
                        run_date,
                        units=1,
                        daily_budget=daily_budget,
                        travel_cap=travel_unit_cap,
                    )
                if not reserved:
                    quota_exhausted = True
                    ch_deferred = True
                    break

                ch_units += 1
                total_units += 1
                page = yt_client.list_playlist_items(playlist_id, page_token=current_token)
                ch_pages += 1
                total_pages += 1

                for vid in page.video_ids:
                    if vid not in candidate_ids:
                        candidate_ids.append(vid)

                current_token = page.next_page_token
                if current_token is None:
                    backfill_complete = True
                    break

            unseen_ids: list[str] = []
            if candidate_ids:
                with conn.transaction(), conn.cursor() as cur:
                    cur.execute(
                        "SELECT video_id FROM public.youtube_videos WHERE video_id = ANY(%s)",
                        (candidate_ids,),
                    )
                    existing = {str(r["video_id"]) for r in cur.fetchall()}
                unseen_ids = [vid for vid in candidate_ids if vid not in existing]

            for offset in range(0, len(unseen_ids), PAGE_SIZE):
                batch = unseen_ids[offset : offset + PAGE_SIZE]
                with conn.transaction(), conn.cursor() as cur:
                    reserved = try_reserve_quota(
                        cur,
                        run_date,
                        units=1,
                        daily_budget=daily_budget,
                        travel_cap=travel_unit_cap,
                    )
                if not reserved:
                    quota_exhausted = True
                    ch_deferred = True
                    break

                ch_units += 1
                total_units += 1
                videos = yt_client.list_videos(batch)
                with conn.transaction(), conn.cursor() as cur:
                    for video in videos:
                        if _upsert_youtube_video(cur, channel_id=channel_id, video=video):
                            ch_videos_new += 1
                            total_videos_new += 1

            with conn.transaction(), conn.cursor() as cur:
                if not ch_deferred:
                    cur.execute(
                        """
                        UPDATE public.youtube_channels
                        SET backfill_page_token = %s,
                            backfill_complete   = %s,
                            last_polled_at      = now(),
                            last_seen_video_id  = COALESCE(%s, last_seen_video_id)
                        WHERE channel_id = %s
                        """,
                        (
                            current_token,
                            backfill_complete,
                            candidate_ids[0] if candidate_ids else None,
                            channel_id,
                        ),
                    )
                _upsert_channel_run(
                    cur,
                    channel_id=channel_id,
                    bst_date=run_date,
                    status="deferred" if ch_deferred else "succeeded",
                    pages_fetched=ch_pages,
                    videos_new=ch_videos_new,
                    units_used=ch_units,
                )
            if ch_deferred:
                channels_deferred += 1

        except Exception as exc:
            channels_failed += 1
            with conn.transaction(), conn.cursor() as cur:
                _record_dead_letter(cur, channel_id=channel_id, bst_date=run_date, exc=exc)
                _upsert_channel_run(
                    cur,
                    channel_id=channel_id,
                    bst_date=run_date,
                    status="failed",
                    pages_fetched=ch_pages,
                    videos_new=ch_videos_new,
                    units_used=ch_units,
                    error=str(exc)[:500],
                )

    with conn.transaction(), conn.cursor() as cur:
        cur.execute("SELECT ugc.refresh_travel_youtube_view_counts()")
        finish_sync_run(
            cur,
            run_id=run_id,
            imported_count=total_videos_new,
            status="succeeded",
            dataset_version=version,
            notes={
                "channels_scanned": len(channels),
                "channels_deferred": channels_deferred,
                "channels_failed": channels_failed,
                "pages_fetched": total_pages,
                "videos_new": total_videos_new,
                "units_used": total_units,
            },
        )

    epoch: int | None = None
    if total_videos_new > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return YouTubeIndexSummary(
        run_id=run_id,
        bst_date=run_date,
        channels_scanned=len(channels),
        channels_deferred=channels_deferred,
        channels_failed=channels_failed,
        pages_fetched=total_pages,
        videos_new=total_videos_new,
        units_used=total_units,
        epoch=epoch,
    )
