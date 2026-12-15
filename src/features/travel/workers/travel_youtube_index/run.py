"""CLI entrypoint for `travel-youtube-index`."""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from typing import Any

from travel_shared.config import load_travel_worker_config
from travel_shared.db import get_pg_connection
from travel_youtube_index.client import HttpxYouTubeClient, load_youtube_api_key
from travel_youtube_index.index import index_travel_channels
from travel_youtube_index.quota import DEFAULT_DAILY_BUDGET, DEFAULT_TRAVEL_CAP
from travel_youtube_index.revalidate import DEFAULT_STALE_DAYS, revalidate_travel_videos


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Offline 1-unit YouTube channel indexer and 25-day availability revalidator"
    )
    parser.add_argument(
        "--mode",
        choices=("index", "revalidate", "both"),
        default="both",
        help="Execution mode",
    )
    parser.add_argument("--max-pages-per-channel", type=int, default=3)
    parser.add_argument("--stale-days", type=int, default=DEFAULT_STALE_DAYS)
    parser.add_argument("--max-batches", type=int, default=10)
    parser.add_argument("--daily-budget", type=int, default=DEFAULT_DAILY_BUDGET)
    parser.add_argument("--travel-unit-cap", type=int, default=DEFAULT_TRAVEL_CAP)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    cfg = load_travel_worker_config()
    api_key = load_youtube_api_key()
    output: dict[str, Any] = {}

    with (
        get_pg_connection(cfg.database_url) as conn,
        HttpxYouTubeClient(api_key) as yt_client,
    ):
        if args.mode in {"index", "both"}:
            idx_summary = index_travel_channels(
                conn,
                yt_client,
                max_pages_per_channel=args.max_pages_per_channel,
                daily_budget=args.daily_budget,
                travel_unit_cap=args.travel_unit_cap,
                valkey_url=cfg.valkey_url,
            )
            output["index"] = {
                "run_id": idx_summary.run_id,
                "channels_scanned": idx_summary.channels_scanned,
                "channels_deferred": idx_summary.channels_deferred,
                "channels_failed": idx_summary.channels_failed,
                "pages_fetched": idx_summary.pages_fetched,
                "videos_new": idx_summary.videos_new,
                "units_used": idx_summary.units_used,
                "epoch": idx_summary.epoch,
            }

        if args.mode in {"revalidate", "both"}:
            rev_summary = revalidate_travel_videos(
                conn,
                yt_client,
                stale_days=args.stale_days,
                max_batches=args.max_batches,
                daily_budget=args.daily_budget,
                travel_unit_cap=args.travel_unit_cap,
                valkey_url=cfg.valkey_url,
            )
            output["revalidate"] = {
                "status": rev_summary.status,
                "videos_checked": rev_summary.videos_checked,
                "videos_removed": rev_summary.videos_removed,
                "units_used": rev_summary.units_used,
                "places_rebuilt": rev_summary.places_rebuilt,
                "epoch": rev_summary.epoch,
            }

    print(json.dumps(output))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
