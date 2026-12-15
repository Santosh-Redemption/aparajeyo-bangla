"""CLI entrypoint for `travel-video-match`."""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence

from travel_shared.config import load_travel_worker_config
from travel_shared.db import get_pg_connection
from travel_video_match.match import match_travel_videos


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Match indexed Travel YouTube videos against active Travel POIs"
    )
    parser.add_argument("--max-videos", type=int, default=200)
    parser.add_argument("--rematch-all", action="store_true")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    cfg = load_travel_worker_config()
    with get_pg_connection(cfg.database_url) as conn:
        summary = match_travel_videos(
            conn,
            max_videos=args.max_videos,
            rematch_all=args.rematch_all,
            valkey_url=cfg.valkey_url,
        )
    print(
        json.dumps(
            {
                "run_id": summary.run_id,
                "videos_scanned": summary.videos_scanned,
                "auto_approved_count": summary.auto_approved_count,
                "pending_count": summary.pending_count,
                "rejected_count": summary.rejected_count,
                "places_rebuilt": summary.places_rebuilt,
                "epoch": summary.epoch,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
