"""Replays the dead letters of `food_youtube_daily` (Guide §10.4 runbook).

`food-youtube-index --replay-dead-letters [--since YYYY-MM-DD]` redoes the work of the open dead
letters and resolves those that now succeed. `food-youtube-index --backfill-stats` reads the view
counts that stored videos still lack (backfill.py). Without either flag (or with `--run`) the
command indexes every active channel, as the first step of `food_youtube_daily` does.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
from dataclasses import asdict, dataclass
from datetime import date, datetime, time
from typing import Any, LiteralString

import psycopg
import sentry_sdk
from psycopg.rows import class_row
from valkey import Valkey

from food_shared import telemetry
from food_shared.clock import BST, Clock, SystemClock, bst_date
from food_shared.config import YouTubeConfig, district_ids, load_env_files, load_youtube_config
from food_shared.db import get_pg_connection
from food_video_match.areas import load_gazetteer
from food_video_match.match import match_incremental
from food_youtube_index import daily
from food_youtube_index.backfill import backfill_stats
from food_youtube_index.client import HttpxYouTubeClient, YouTubeClient
from food_youtube_index.daily import DAILY
from food_youtube_index.dead_letters import count_open, on_failure
from food_youtube_index.index import index_channel
from food_youtube_index.revalidate import revalidate_videos

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class _Letter:
    id: int
    step: str
    idempotency_key: str
    payload: dict[str, Any]


@dataclass
class ReplayOutcome:
    resolved: int = 0
    left_open: int = 0  # the work was put off, for example because today's quota is spent
    failed: int = 0


@dataclass
class IndexOutcome:
    channels: int = 0
    succeeded: int = 0  # channels recorded as done for today; a put-off channel is not
    failed: int = 0


@dataclass(frozen=True)
class Replay:
    conn: psycopg.Connection[Any]  # in autocommit: every step opens its own transactions
    valkey: Valkey
    youtube: YouTubeClient
    clock: Clock
    config: YouTubeConfig

    def _channel(self, channel_id: str) -> bool:
        """Whether the channel is indexed as of today, which is when its quota is spent."""
        day = bst_date(self.clock)
        index_channel(
            self.conn,
            self.youtube,
            self.clock,
            channel_id,
            daily_budget=self.config.daily_budget,
            day=day,
        )
        return self._succeeded(
            "SELECT 1 FROM youtube_index_runs"
            " WHERE channel_id = %s AND bst_date = %s AND status = 'succeeded'",
            (channel_id, day),
        )

    def _channels(self) -> bool:
        planned = daily.plan_run(self.conn, self.clock, daily_budget=self.config.daily_budget)
        done = [self._channel(channel_id) for channel_id in planned.channel_ids]
        return all(done)

    def index_all(self) -> IndexOutcome:
        """Indexes every active channel. A channel that fails does not stop the others."""
        planned = daily.plan_run(self.conn, self.clock, daily_budget=self.config.daily_budget)
        outcome = IndexOutcome(channels=len(planned.channel_ids))
        for channel_id in planned.channel_ids:
            try:
                done = self._channel(channel_id)
            except Exception as error:
                log.exception("indexing of %s failed", channel_id)
                sentry_sdk.capture_exception(error)
                outcome.failed += 1
                continue
            outcome.succeeded += done
        return outcome

    def _revalidation(self) -> bool:
        day = bst_date(self.clock)
        revalidate_videos(
            self.conn,
            self.valkey,
            self.youtube,
            self.clock,
            daily_budget=self.config.daily_budget,
            day=day,
        )
        return self._succeeded(
            "SELECT 1 FROM youtube_revalidate_runs WHERE bst_date = %s AND status = 'succeeded'",
            (day,),
        )

    def _succeeded(self, query: LiteralString, params: tuple[object, ...]) -> bool:
        """Whether the day's run is recorded as done. A step that is put off returns normally."""
        with self.conn.transaction():
            return self.conn.execute(query, params).fetchone() is not None

    def _step(self, letter: _Letter) -> bool:
        """Does the letter's work again. Whether it is done now."""
        match letter.step:
            case "index_channel":
                return self._channel(letter.payload["channel_id"])
            # Planning has no work of its own to redo: what it held back is the channels.
            case "plan_run" | "index_channels":
                return self._channels()
            case "revalidate_videos":
                return self._revalidation()
            case "match_incremental":
                gazetteer = load_gazetteer(self.config.geo_codes)
                match_incremental(self.conn, self.valkey, self.clock, gazetteer)
            case "bump_and_warm":
                daily.publish_changes(
                    self.conn,
                    self.valkey,
                    self.config.api_base_url,
                    district_ids(self.config.geo_codes),
                    changed=True,
                )
            case _:
                raise LookupError(f"no replay for step {letter.step}")
        return True

    def _open_letters(self, since: date | None) -> list[_Letter]:
        floor = datetime.combine(since, time(), BST) if since else None
        with self.conn.transaction(), self.conn.cursor(row_factory=class_row(_Letter)) as cur:
            cur.execute(
                "SELECT id, step, idempotency_key, payload FROM youtube_dead_letters"
                " WHERE workflow = %(workflow)s AND resolved_at IS NULL"
                " AND (%(since)s::timestamptz IS NULL OR last_failed_at >= %(since)s)"
                " ORDER BY first_failed_at, id",
                {"workflow": DAILY, "since": floor},
            )
            return cur.fetchall()

    def run(self, since: date | None = None) -> ReplayOutcome:
        """Replays the open letters that last failed on or after `since`, a BST date. A letter whose
        work is done is resolved."""
        outcome = ReplayOutcome()
        for letter in self._open_letters(since):
            try:
                done = self._step(letter)
            except Exception as error:
                log.exception("replay of %s %s failed", letter.step, letter.idempotency_key)
                sentry_sdk.capture_exception(error)
                self._record_failure(letter, error)
                outcome.failed += 1
                continue
            if done:
                self._resolve(letter)
                outcome.resolved += 1
            else:
                outcome.left_open += 1
        telemetry.dead_letters_open(count_open(self.conn))
        return outcome

    def _resolve(self, letter: _Letter) -> None:
        with self.conn.transaction():
            self.conn.execute(
                "UPDATE youtube_dead_letters SET resolved_at = %s WHERE id = %s",
                (self.clock.now(), letter.id),
            )

    def _record_failure(self, letter: _Letter, error: Exception) -> None:
        """The letter keeps its key, counts the attempt and shows the new error."""
        on_failure(
            self.conn,
            self.clock,
            workflow=DAILY,
            step=letter.step,
            idempotency_key=letter.idempotency_key,
            payload=letter.payload,
            error=error,
        )


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(prog="food-youtube-index", description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--run", action="store_true", help="index every active channel (default)")
    mode.add_argument("--replay-dead-letters", action="store_true")
    mode.add_argument(
        "--backfill-stats",
        action="store_true",
        help="read the missing view counts of available videos, then share them out and publish",
    )
    parser.add_argument(
        "--since",
        type=date.fromisoformat,
        help="only letters that last failed on or after this BST date",
    )
    args = parser.parse_args()
    if args.since and not args.replay_dead_letters:
        parser.error("--since needs --replay-dead-letters")
    load_env_files()
    telemetry.configure_from_env(os.environ)
    config = load_youtube_config(os.environ)

    with (
        get_pg_connection(config.database_url, autocommit=True) as conn,
        Valkey.from_url(config.valkey_url) as valkey,
        HttpxYouTubeClient(config.api_key) as youtube,
    ):
        if args.backfill_stats:
            filled = backfill_stats(
                conn, valkey, youtube, SystemClock(), daily_budget=config.daily_budget
            )
            print(json.dumps(asdict(filled)))
            # Videos left without a count: a rerun, after the quota resets, reads them.
            raise SystemExit(1 if filled.deferred else 0)
        replay = Replay(conn, valkey, youtube, SystemClock(), config)
        outcome = replay.run(args.since) if args.replay_dead_letters else replay.index_all()
    print(json.dumps(asdict(outcome)))
    if outcome.failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
