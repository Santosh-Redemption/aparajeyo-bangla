"""Wikimedia Commons -> Garage S3 photo synchronization pipeline for Travel POIs."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import DictRow

from travel_photo_sync.commons import (
    CommonsClient,
    extract_commons_titles,
    fetch_verified_commons_photo,
)
from travel_photo_sync.license import PhotoRejected
from travel_photo_sync.s3_store import S3Store, build_travel_photo_s3_key
from travel_shared.cache import bump_travel_epoch
from travel_shared.db import (
    finish_sync_run,
    log_travel_reject,
    now_bst,
    now_bst_ymd,
    start_sync_run,
)

SYNC_SOURCE = "travel_photo_sync"


@dataclass(frozen=True)
class PhotoSyncSummary:
    run_id: int
    places_scanned: int
    photos_inserted: int
    photos_uploaded_s3: int
    photos_rejected: int
    places_rebuilt: int
    epoch: int | None


def sync_travel_photos(
    conn: psycopg.Connection[DictRow],
    s3_store: S3Store,
    commons_client: CommonsClient,
    *,
    max_places: int = 100,
    max_photos_per_place: int = 5,
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
    dataset_version: str | None = None,
) -> PhotoSyncSummary:
    """Sync verified free-license Wikimedia photos into Garage S3 and `public.place_photos`."""
    version = dataset_version or now_bst_ymd()
    started_at = now_bst()

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT id::text AS id, tags
            FROM public.places
            WHERE overlay_type = 'travel'
              AND is_active
              AND NOT is_hidden
            ORDER BY photos_synced_at NULLS FIRST, id ASC
            LIMIT %s
            """,
            (max_places,),
        )
        due_places = list(cur.fetchall())

    photos_inserted = 0
    photos_uploaded_s3 = 0
    photos_rejected = 0
    touched_place_ids: list[str] = []

    with conn.transaction(), conn.cursor() as cur:
        run_id = start_sync_run(
            cur, source=SYNC_SOURCE, dataset_version=version, started_at=started_at
        )

        for place in due_places:
            place_id = str(place["id"])
            raw_tags = place.get("tags")
            tags: Mapping[str, Any] = raw_tags if isinstance(raw_tags, Mapping) else {}
            titles = extract_commons_titles(
                tags, commons_client, max_titles=max(max_photos_per_place * 2, 5)
            )

            stored_for_place = 0
            place_changed = False

            for sort_order, title in enumerate(titles):
                if stored_for_place >= max_photos_per_place:
                    break
                try:
                    photo = fetch_verified_commons_photo(title, commons_client)
                except PhotoRejected as rej:
                    photos_rejected += 1
                    log_travel_reject(
                        cur,
                        run_id=run_id,
                        source="wikimedia",
                        source_id=f"{place_id}:{title}",
                        reason=rej.reason,
                        payload={"place_id": place_id, "commons_title": title},
                    )
                    continue

                s3_key = build_travel_photo_s3_key(place_id, photo.sha256, photo.ext)
                uploaded = s3_store.put_if_absent(s3_key, photo.body, photo.mime)
                if uploaded:
                    photos_uploaded_s3 += 1

                cur.execute(
                    """
                    INSERT INTO public.place_photos (
                      place_id, s3_key, sha256, source, commons_title,
                      author, license, license_url, source_page_url,
                      width, height, sort_order
                    )
                    VALUES (%s::uuid, %s, %s, 'wikimedia', %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (place_id, sha256) DO NOTHING
                    """,
                    (
                        place_id,
                        s3_key,
                        photo.sha256,
                        photo.title,
                        photo.credit.author,
                        photo.credit.license,
                        photo.credit.license_url,
                        photo.credit.source_page_url,
                        photo.width,
                        photo.height,
                        sort_order,
                    ),
                )
                if cur.rowcount > 0:
                    photos_inserted += 1
                    place_changed = True
                stored_for_place += 1

            cur.execute(
                """
                UPDATE public.places
                SET photos_synced_at = now()
                WHERE id = %s::uuid
                  AND overlay_type = 'travel'
                """,
                (place_id,),
            )
            if place_changed:
                touched_place_ids.append(place_id)

        places_rebuilt = 0
        if touched_place_ids:
            cur.execute(
                "SELECT public.food_rebuild_place_media(%s::uuid[]) AS rebuilt",
                (touched_place_ids,),
            )
            rebuilt_row = cur.fetchone()
            if rebuilt_row is not None and rebuilt_row["rebuilt"] is not None:
                places_rebuilt = int(rebuilt_row["rebuilt"])

        finish_sync_run(
            cur,
            run_id=run_id,
            imported_count=photos_inserted,
            status="succeeded",
            dataset_version=version,
            notes={
                "places_scanned": len(due_places),
                "photos_inserted": photos_inserted,
                "photos_uploaded_s3": photos_uploaded_s3,
                "photos_rejected": photos_rejected,
                "places_rebuilt": places_rebuilt,
            },
        )

    epoch: int | None = None
    if photos_inserted > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return PhotoSyncSummary(
        run_id=run_id,
        places_scanned=len(due_places),
        photos_inserted=photos_inserted,
        photos_uploaded_s3=photos_uploaded_s3,
        photos_rejected=photos_rejected,
        places_rebuilt=places_rebuilt,
        epoch=epoch,
    )
