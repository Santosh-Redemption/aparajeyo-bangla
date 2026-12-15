"""Purge non-free or uncredited Travel photos from Garage S3 and `public.place_photos`."""

from __future__ import annotations

import argparse
import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass

import psycopg
from psycopg.rows import DictRow

from travel_photo_sync.license import verify_free_license
from travel_photo_sync.s3_store import GaragePhotoStore, S3Store, load_s3_config
from travel_shared.cache import bump_travel_epoch
from travel_shared.config import load_travel_worker_config
from travel_shared.db import get_pg_connection


@dataclass(frozen=True)
class PhotoPurgeSummary:
    scanned_count: int
    purged_count: int
    places_rebuilt: int
    epoch: int | None


def purge_nonfree_photos(
    conn: psycopg.Connection[DictRow],
    s3_store: S3Store,
    *,
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
) -> PhotoPurgeSummary:
    """Delete any Travel photo failing strict free-license or author checks."""
    purged_count = 0
    affected_place_ids: list[str] = []
    seen_places: set[str] = set()

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT ph.id::text AS id,
                   ph.place_id::text AS place_id,
                   ph.s3_key,
                   ph.license,
                   ph.author
            FROM public.place_photos ph
            JOIN public.places p ON p.id = ph.place_id
            WHERE p.overlay_type = 'travel'
            ORDER BY ph.id ASC
            """
        )
        rows = list(cur.fetchall())

        for row in rows:
            decision = verify_free_license(str(row["license"] or ""), str(row["author"] or ""))
            if decision.allowed:
                continue

            s3_key = str(row["s3_key"])
            place_id = str(row["place_id"])
            # Delete object from Garage before DB row deletion so re-runs stay recoverable.
            s3_store.delete_object(s3_key)
            cur.execute("DELETE FROM public.place_photos WHERE id = %s::uuid", (str(row["id"]),))
            purged_count += 1
            if place_id not in seen_places:
                seen_places.add(place_id)
                affected_place_ids.append(place_id)

        places_rebuilt = 0
        if affected_place_ids:
            cur.execute(
                "SELECT public.food_rebuild_place_media(%s::uuid[]) AS rebuilt",
                (affected_place_ids,),
            )
            rebuilt_row = cur.fetchone()
            if rebuilt_row is not None and rebuilt_row["rebuilt"] is not None:
                places_rebuilt = int(rebuilt_row["rebuilt"])

    epoch: int | None = None
    if purged_count > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return PhotoPurgeSummary(
        scanned_count=len(rows),
        purged_count=purged_count,
        places_rebuilt=places_rebuilt,
        epoch=epoch,
    )


def main(argv: Sequence[str] | None = None) -> int:
    argparse.ArgumentParser(
        description="Purge non-free Travel photos from Garage S3 and Postgres"
    ).parse_args(argv)
    cfg = load_travel_worker_config()
    s3_store = GaragePhotoStore(load_s3_config())
    with get_pg_connection(cfg.database_url) as conn:
        summary = purge_nonfree_photos(conn, s3_store, valkey_url=cfg.valkey_url)
    print(
        json.dumps(
            {
                "scanned_count": summary.scanned_count,
                "purged_count": summary.purged_count,
                "places_rebuilt": summary.places_rebuilt,
                "epoch": summary.epoch,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
