"""CLI entrypoint for `travel-photo-sync`."""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence

from travel_photo_sync.commons import HttpCommonsClient
from travel_photo_sync.s3_store import GaragePhotoStore, load_s3_config
from travel_photo_sync.sync import sync_travel_photos
from travel_shared.config import load_travel_worker_config
from travel_shared.db import get_pg_connection


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Mirror free-license Wikimedia Commons photos for Travel POIs"
    )
    parser.add_argument("--max-places", type=int, default=100, help="Max places to scan per run")
    parser.add_argument(
        "--max-photos-per-place",
        type=int,
        default=5,
        help="Max free-license photos mirrored per place",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    cfg = load_travel_worker_config()
    s3_store = GaragePhotoStore(load_s3_config())
    with (
        get_pg_connection(cfg.database_url) as conn,
        HttpCommonsClient(min_interval=1.0) as commons,
    ):
        summary = sync_travel_photos(
            conn,
            s3_store,
            commons,
            max_places=args.max_places,
            max_photos_per_place=args.max_photos_per_place,
            valkey_url=cfg.valkey_url,
        )
    print(
        json.dumps(
            {
                "run_id": summary.run_id,
                "places_scanned": summary.places_scanned,
                "photos_inserted": summary.photos_inserted,
                "photos_uploaded_s3": summary.photos_uploaded_s3,
                "photos_rejected": summary.photos_rejected,
                "places_rebuilt": summary.places_rebuilt,
                "epoch": summary.epoch,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
