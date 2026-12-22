"""S11, sync_menus (v0.8, ADR-F15, spec §6): reads every approved source, each in isolation, and
writes what passes the gates in one transaction.

Network first (no transaction is open while a site is read), then one write. A source that fails
keeps its last good menu. Menu runs are recorded in menu_sync_runs, never in sync_runs, so
dataset_version never moves with them.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal

import httpx
import psycopg
from psycopg.rows import dict_row
from valkey import Valkey

from food_menu_sync.allowlist import (
    DEFAULT_ALLOWLIST,
    MenuSourceConfig,
    OutletConfig,
    load_allowlist,
)
from food_menu_sync.hosts import normalise_host, only_host
from food_menu_sync.model import MenuItem, MenuItemDraft, to_item
from food_menu_sync.readers import READERS, ApprovedClient
from food_poi_import.chain_scraper import FixtureTransport, PoliteClient
from food_shared import telemetry
from food_shared.bangla_norm import normalize_text
from food_shared.cache import bump_epoch
from food_shared.clock import Clock, SystemClock
from food_shared.config import DATA_DIR, load_env_files, require
from food_shared.db import get_pg_connection

log = logging.getLogger(__name__)

FEEDS_DIR = DATA_DIR / "feeds" / "menu_sync"
# Generous: the largest source needs a few requests, but Crawl-delay may space them 10 s or more.
SOURCE_BUDGET_S = 900.0
REQUEST_TIMEOUT_S = 30.0
# A menu not confirmed for this long is no longer served (the API applies the same cutoff).
SERVED_FOR = timedelta(days=60)
# Sanity gates (spec §6.3), per source and run.
MIN_ITEMS = 5
MIN_VALID_SHARE = 0.8
MIN_SHARE_OF_LAST_GOOD = 0.5
# Healthy runs in a row that must miss an item before it is no longer served (spec §6.4).
MISSES_TO_HIDE = 2
# Runs in a row that must fail a source before it raises an alert: three weekly runs.
FAILED_RUNS_TO_ALERT = 3


class MenuSyncAlert(RuntimeError):
    """A scheduled run that a person must look at: it fails, so that FoodWorkerRunFailed fires."""


@dataclass(frozen=True)
class MenuInput:
    sources: tuple[MenuSourceConfig, ...]
    # <feed>/<run id>.json is each source's last good snapshot.
    feeds_dir: Path = FEEDS_DIR
    # Makes each source's transport: None reads the live websites.
    transport: Callable[[], httpx.BaseTransport] | None = None
    sleep: Callable[[float], None] = time.sleep
    # Every menu source id of the whole allowlist, whatever FOOD_MENUS limits the run to. A
    # stored source outside it was removed from the allowlist and is retired. None retires nothing.
    approved: frozenset[str] | None = None


def locate_menus(
    env: Mapping[str, str], *, allowlist: Path = DEFAULT_ALLOWLIST, feeds_dir: Path = FEEDS_DIR
) -> MenuInput | None:
    """Recorded pages (`FOOD_MENUS_FIXTURES`, offline, no delay), else the live websites when
    `FOOD_MENUS_LIVE=1`, else nothing: the run changes nothing. `FOOD_MENUS` limits the run to some
    feeds (comma-separated)."""
    wanted = {f.strip() for f in env.get("FOOD_MENUS", "").split(",") if f.strip()}
    every = load_allowlist(allowlist)
    sources = tuple(s for s in every if not wanted or s.feed in wanted)
    approved = frozenset(menu_id for s in every for menu_id in _menu_ids(s).values())
    fixtures = env.get("FOOD_MENUS_FIXTURES")
    if fixtures:
        root = Path(fixtures)
        transport = lambda: FixtureTransport(root)  # noqa: E731
        return MenuInput(sources, feeds_dir, transport, lambda _s: None, approved)
    if env.get("FOOD_MENUS_LIVE") == "1":
        return MenuInput(sources, feeds_dir, approved=approved)
    return None


@dataclass(frozen=True)
class FeedOutcome:
    status: Literal["ok", "failed"]
    items: int
    dropped: int
    conflicts: int
    error: str | None


@dataclass(frozen=True)
class MenuReport:
    run_id: int
    feeds: dict[str, FeedOutcome]
    changed: bool
    # Sources that keep failing, for a person to look at.
    alerts: tuple[str, ...] = ()


@dataclass
class _Read:
    """One source's run: the valid items per menu source id, or why it failed."""

    items: dict[str, list[MenuItem]] = field(default_factory=dict)
    dropped: int = 0
    conflicts: int = 0
    error: str | None = None


def _menu_ids(source: MenuSourceConfig) -> dict[str | None, str]:
    """The menu_sources id of each outlet key; None is the brand's own menu."""
    if source.outlets:
        return {o.key: f"{source.feed}:{o.key}" for o in source.outlets}
    return {None: source.feed}


def _read(source: MenuSourceConfig, input_: MenuInput) -> _Read:
    client = PoliteClient(
        input_.transport() if input_.transport else None,
        sleep=input_.sleep,
        budget_s=SOURCE_BUDGET_S,
        request_timeout_s=REQUEST_TIMEOUT_S,
        on_request=only_host(source.host),
    )
    result = _Read()
    try:
        drafts: list[MenuItemDraft] = READERS[source.reader](
            ApprovedClient(client, source.host), source
        )
        client.check_deadline()
    except Exception as exc:
        log.warning("menu source %s failed: %s", source.feed, exc)
        result.error = f"{type(exc).__name__}: {exc}"
        return result
    finally:
        client.close()
    ids = _menu_ids(source)
    for draft in drafts:
        menu_id = ids.get(draft.outlet)
        item = to_item(draft)
        if menu_id is None or item is None:
            result.dropped += 1
            continue
        found = result.items.setdefault(menu_id, [])
        same = next((i for i in found if i.item_key == item.item_key), None)
        if same is None:
            found.append(item)
        elif same.price_bdt != item.price_bdt:
            result.conflicts += 1
    return result


_UPSERT_SOURCE = """
INSERT INTO menu_sources (id, feed, brand, brand_bn, outlet_label, scope, host, menu_url,
                          prices_may_vary, status, last_ok_at, last_ok_run_id, last_error)
VALUES (%(id)s, %(feed)s, %(brand)s, %(brand_bn)s, %(outlet_label)s, %(scope)s, %(host)s,
        %(menu_url)s, %(prices_may_vary)s, %(status)s, %(last_ok_at)s, %(run_id)s, %(error)s)
ON CONFLICT (id) DO UPDATE SET
  brand = excluded.brand, brand_bn = excluded.brand_bn, outlet_label = excluded.outlet_label,
  scope = excluded.scope, host = excluded.host, menu_url = excluded.menu_url,
  prices_may_vary = excluded.prices_may_vary, status = excluded.status,
  last_ok_at = COALESCE(excluded.last_ok_at, menu_sources.last_ok_at),
  last_ok_run_id = COALESCE(excluded.last_ok_run_id, menu_sources.last_ok_run_id),
  last_error = excluded.last_error, updated_at = now()
"""

_UPSERT_ITEM = """
INSERT INTO menu_items (menu_source_id, item_key, category, dish_name_en, dish_name_bn,
                        dish_name_norm, dish_name_roman, option, servings, price_bdt, position,
                        source_url, first_seen_at, observed_at)
VALUES (%(menu_source_id)s, %(item_key)s, %(category)s, %(dish_name_en)s, %(dish_name_bn)s,
        %(dish_name_norm)s, %(dish_name_roman)s, %(option)s, %(servings)s, %(price_bdt)s,
        %(position)s, %(source_url)s, %(at)s, %(at)s)
ON CONFLICT (menu_source_id, item_key) DO UPDATE SET
  category = excluded.category, dish_name_en = excluded.dish_name_en,
  dish_name_bn = excluded.dish_name_bn, dish_name_norm = excluded.dish_name_norm,
  dish_name_roman = excluded.dish_name_roman, option = excluded.option,
  servings = excluded.servings, price_bdt = excluded.price_bdt, position = excluded.position,
  source_url = excluded.source_url,
  observed_at = excluded.observed_at, missed_runs = 0, is_active = true
"""

_MISSED = """
UPDATE menu_items
SET missed_runs = missed_runs + 1,
    is_active = is_active AND missed_runs + 1 < %(hide)s
WHERE menu_source_id = %(menu_source_id)s AND NOT (item_key = ANY (%(seen)s))
"""


def _write_source(
    cur: psycopg.Cursor[Any],
    source: MenuSourceConfig,
    read: _Read,
    run_id: int,
    at: Any,
) -> None:
    labels = {o.key: o.label for o in source.outlets}
    for outlet, menu_id in _menu_ids(source).items():
        ok = read.error is None
        cur.execute(
            _UPSERT_SOURCE,
            {
                "id": menu_id,
                "feed": source.feed,
                "brand": source.brand,
                "brand_bn": source.brand_bn,
                "outlet_label": labels.get(outlet) if outlet else None,
                "scope": "outlet" if outlet else "brand",
                "host": source.host,
                "menu_url": source.menu_page,
                "prices_may_vary": source.prices_may_vary,
                "status": "ok" if ok else "failed",
                "last_ok_at": at if ok else None,
                "run_id": run_id if ok else None,
                "error": read.error,
            },
        )
        if not ok:
            continue
        seen = read.items.get(menu_id, [])
        # Only a healthy run counts what it no longer saw; two misses in a row hide an item.
        cur.execute(
            _MISSED,
            {"menu_source_id": menu_id, "seen": [i.item_key for i in seen], "hide": MISSES_TO_HIDE},
        )
        # One batch, which psycopg pipelines: a statement per item kept the transaction open for
        # over a thousand round trips, and a pooler over a slow link dropped it midway.
        cur.executemany(
            _UPSERT_ITEM,
            [
                {
                    "menu_source_id": menu_id,
                    "item_key": item.item_key,
                    "category": item.category,
                    "dish_name_en": item.dish_name_en,
                    "dish_name_bn": item.dish_name_bn,
                    "dish_name_norm": item.dish_name_norm,
                    "dish_name_roman": item.dish_name_roman,
                    "option": item.option,
                    "servings": item.servings,
                    "price_bdt": item.price_bdt,
                    "position": position,
                    "source_url": item.source_url,
                    "at": at,
                }
                for position, item in enumerate(seen)
            ],
        )


# The places a menu may be linked to: served food places, never merged ones.
_ELIGIBLE = """
  p.overlay_type = 'food' AND p.merged_into IS NULL AND p.is_active AND NOT p.is_hidden
"""

# A place's website host, normalised like food_menu_sync.hosts.normalise_host: no scheme, path,
# port or "www.", lowercase, no trailing dot.
_HOST = r"""regexp_replace(regexp_replace(lower(substring(
  regexp_replace(trim(p.tags->>'{tag}'), '^[a-z][a-z0-9+.-]*://', '', 'i') from '^[^/?#:]*')),
  '^www\.', ''), '\.$', '')"""

# Every eligible place one of the brand rules matches, with the strongest rule that does (spec §7).
_BRAND_MATCHES = f"""
SELECT * FROM (
  SELECT p.id::text AS place_id, p.district_id::text AS district_id,
         p.upazila_id::text AS upazila_id, coalesce(p.name_en, p.name_bn) AS name,
         concat_ws(' ', p.name_en, p.name_bn,
                   (SELECT string_agg(a.value, ' ' ORDER BY a.key)
                    FROM jsonb_each_text(p.tags) a WHERE left(a.key, 5) = 'addr:')) AS area_text,
         CASE
           WHEN %(chain_feed)s::text IS NOT NULL AND EXISTS (
             SELECT 1 FROM place_source_records r
             WHERE r.place_id = p.id AND r.source = 'chain_scraper'
               AND left(r.source_id, length(%(chain_feed)s) + 1) = %(chain_feed)s || ':')
             THEN 'chain_feed'
           WHEN p.tags->>'brand:wikidata' = ANY (%(wikidata)s::text[]) THEN 'brand_wikidata'
           WHEN {_HOST.format(tag="website")} = ANY (%(hosts)s::text[])
             OR {_HOST.format(tag="contact:website")} = ANY (%(hosts)s::text[])
             THEN 'website_hosts'
         END AS rule
  FROM places p
  WHERE {_ELIGIBLE}
) matched
WHERE rule IS NOT NULL
"""  # noqa: S608  (constant SQL fragments only)


def _in_area(outlet: OutletConfig, place: dict[str, Any]) -> bool:
    """Spec §7, outlet scope: the place lies in one of the outlet's units and, when the outlet
    lists area words, one of them is a whole word of its name or any addr:* tag. Punctuation
    splits words, so "Gulshan-1" holds the area word "gulshan"."""
    upazila, district = (place["upazila_id"] or "").strip(), (place["district_id"] or "").strip()
    if upazila not in outlet.upazila_ids and district not in outlet.district_ids:
        return False
    if not outlet.area_keys:
        return True
    words = set(re.findall(r"[0-9a-z]+", normalize_text(str(place["area_text"] or ""))))
    return any(key in words for key in outlet.area_keys)


def _brand_matches(conn: psycopg.Connection[Any], source: MenuSourceConfig) -> list[dict[str, Any]]:
    """Every eligible place one of the source's brand rules matches, before outlet scope."""
    with conn.cursor(row_factory=dict_row) as rows:
        rows.execute(
            _BRAND_MATCHES,
            {
                "chain_feed": source.link.chain_feed,
                "wikidata": list(source.link.brand_wikidata),
                "hosts": [normalise_host(h) for h in source.link.website_hosts],
            },
        )
        return rows.fetchall()


# Places whose name holds something very like a brand's: for a person to review, never linked (§7).
_NAMED_LIKE = f"""
SELECT p.id::text AS place_id, coalesce(p.name_en, p.name_bn) AS name
FROM places p
WHERE {_ELIGIBLE}
  AND (word_similarity(%(brand)s, p.name_norm) >= %(threshold)s
       OR word_similarity(%(brand_bn)s::text, p.name_norm) >= %(threshold)s)
ORDER BY 2, 1
"""  # noqa: S608  (constant SQL fragments only)
NAME_LIKENESS = 0.7


@dataclass(frozen=True)
class UnlinkedPlace:
    feed: str
    name: str
    place_id: str


def unlinked_places(
    conn: psycopg.Connection[Any], sources: tuple[MenuSourceConfig, ...]
) -> tuple[list[UnlinkedPlace], list[UnlinkedPlace]]:
    """Spec §7 and §13, read-only: the brand's places that match none of its outlets, and places
    named like a brand that none of its link rules matches."""
    no_outlet: list[UnlinkedPlace] = []
    named_like: list[UnlinkedPlace] = []
    for source in sources:
        matches = _brand_matches(conn, source)
        if source.outlets:
            no_outlet += sorted(
                (
                    UnlinkedPlace(source.feed, m["name"] or "", m["place_id"])
                    for m in matches
                    if not any(_in_area(o, m) for o in source.outlets)
                ),
                key=lambda place: (place.name, place.place_id),
            )
        matched = {m["place_id"] for m in matches}
        with conn.cursor(row_factory=dict_row) as rows:
            rows.execute(
                _NAMED_LIKE,
                {
                    "brand": normalize_text(source.brand),
                    "brand_bn": normalize_text(source.brand_bn) if source.brand_bn else None,
                    "threshold": NAME_LIKENESS,
                },
            )
            named_like += [
                UnlinkedPlace(source.feed, r["name"] or "", r["place_id"])
                for r in rows.fetchall()
                if r["place_id"] not in matched
            ]
    return no_outlet, named_like


def _wanted_links(cur: psycopg.Cursor[Any], source: MenuSourceConfig) -> set[tuple[str, str, str]]:
    """(place_id, menu_source_id, rule) for every place the source's link rules match (spec §7)."""
    matches = _brand_matches(cur.connection, source)
    wanted: set[tuple[str, str, str]] = set()
    for place in matches:
        if not source.outlets:
            wanted.add((place["place_id"], source.feed, place["rule"]))
            continue
        for outlet in source.outlets:
            if _in_area(outlet, place):
                wanted.add((place["place_id"], f"{source.feed}:{outlet.key}", place["rule"]))
    return wanted


def _value(row: Any, column: str) -> str:
    """A column of a row from a dict_row or a tuple_row cursor (one-column queries only)."""
    return str(row[column] if isinstance(row, dict) else row[0])


def _relink(cur: psycopg.Cursor[Any], sources: tuple[MenuSourceConfig, ...]) -> None:
    """Makes place_menu_links of these sources exactly what their rules match now."""
    for source in sources:
        wanted = _wanted_links(cur, source)
        ids = list(_menu_ids(source).values())
        cur.execute(
            "SELECT place_id::text, menu_source_id, linked_by FROM place_menu_links"
            " WHERE menu_source_id = ANY (%s)",
            (ids,),
        )
        rows = cur.fetchall()
        have = {
            tuple(r.values()) if isinstance(r, dict) else tuple(r)  # dict_row or tuple_row
            for r in rows
        }
        for place_id, menu_id, _rule in have - wanted:
            cur.execute(
                "DELETE FROM place_menu_links WHERE place_id = %s AND menu_source_id = %s",
                (place_id, menu_id),
            )
        for place_id, menu_id, rule in wanted - have:
            cur.execute(
                "INSERT INTO place_menu_links (place_id, menu_source_id, linked_by)"
                " VALUES (%s, %s, %s)"
                " ON CONFLICT (place_id, menu_source_id)"
                " DO UPDATE SET linked_by = excluded.linked_by",
                (place_id, menu_id, rule),
            )


def _retire(cur: psycopg.Cursor[Any], approved: frozenset[str]) -> None:
    """Retires every stored source the allowlist no longer names and unlinks its places, so that it
    stops being served now rather than at the 60-day cutoff. Its items stay: food_worker never
    deletes one."""
    ids = list(approved)
    cur.execute(
        "UPDATE menu_sources SET status = 'retired', updated_at = now()"
        " WHERE status <> 'retired' AND NOT (id = ANY (%s))",
        (ids,),
    )
    cur.execute("DELETE FROM place_menu_links WHERE NOT (menu_source_id = ANY (%s))", (ids,))


def _repeated_failures(cur: psycopg.Cursor[Any], reads: dict[str, _Read]) -> tuple[str, ...]:
    """An alert for each source whose last FAILED_RUNS_TO_ALERT runs, this one too, all failed."""
    alerts = []
    for feed, read in reads.items():
        if read.error is None:
            continue
        cur.execute(
            "SELECT notes->'feeds'->%(feed)s->>'status' AS status FROM menu_sync_runs"
            " WHERE status = 'succeeded' AND notes->'feeds' ? %(feed)s"
            " ORDER BY id DESC LIMIT %(n)s",
            {"feed": feed, "n": FAILED_RUNS_TO_ALERT},
        )
        statuses = [_value(row, "status") for row in cur.fetchall()]
        if statuses == ["failed"] * FAILED_RUNS_TO_ALERT:
            alerts.append(f"menu source {feed} failed in its last {FAILED_RUNS_TO_ALERT} runs")
    return tuple(alerts)


def _alert(message: str) -> None:
    log.error("menu_sync_alert: %s", message)


# What readers of the API can see of menus, as one hash: a change means a new food:epoch. Dates that
# move on every run (observed_at, last_ok_at) count only as "is it still served".
_FINGERPRINT = """
SELECT md5(coalesce(string_agg(part, '|' ORDER BY part), '')) AS fingerprint FROM (
  SELECT concat_ws(',', 's', id, status, brand, brand_bn, outlet_label, prices_may_vary, menu_url,
                   coalesce(last_ok_at >= %(cutoff)s, false)) AS part
  FROM menu_sources
  UNION ALL
  SELECT concat_ws(',', 'i', menu_source_id, item_key, category, dish_name_en, dish_name_bn,
                   option, servings, price_bdt, position, is_active)
  FROM menu_items
  UNION ALL
  SELECT concat_ws(',', 'l', place_id, menu_source_id) FROM place_menu_links
) parts
"""


def _fingerprint(cur: psycopg.Cursor[Any], at: datetime) -> str:
    cur.execute(_FINGERPRINT, {"cutoff": at - SERVED_FOR})
    return _value(cur.fetchone(), "fingerprint")


def _last_fingerprint(cur: psycopg.Cursor[Any], run_id: int) -> str | None:
    """The fingerprint the latest earlier succeeded run saw after its writes."""
    cur.execute(
        "SELECT notes->>'fingerprint' AS fingerprint FROM menu_sync_runs"
        " WHERE status = 'succeeded' AND id < %s ORDER BY id DESC LIMIT 1",
        (run_id,),
    )
    row = cur.fetchone()
    if row is None:
        return None
    value = row["fingerprint"] if isinstance(row, dict) else row[0]
    return str(value) if value is not None else None


def _gate(cur: psycopg.Cursor[Any], source: MenuSourceConfig, read: _Read) -> None:
    """Fails a read that does not look like the source's menu: too few items, too many invalid
    rows, or under half of what its last good run stored (spec §6.3). Its last good menu stays."""
    if read.error is not None:
        return
    valid = sum(len(items) for items in read.items.values())
    problem = None
    if valid + read.dropped and valid / (valid + read.dropped) < MIN_VALID_SHARE:
        problem = f"only {valid} of {valid + read.dropped} rows are valid (below 80 %)"
    for menu_id in _menu_ids(source).values():
        found = len(read.items.get(menu_id, []))
        cur.execute(
            "SELECT count(*) AS n FROM menu_items WHERE menu_source_id = %s AND is_active",
            (menu_id,),
        )
        known = int(_value(cur.fetchone(), "n"))
        if found < MIN_ITEMS:
            problem = problem or f"{menu_id}: {found} valid items (below {MIN_ITEMS})"
        elif found < known * MIN_SHARE_OF_LAST_GOOD:
            problem = (
                problem or f"{menu_id}: truncated, {found} items for {known} stored (below 50 %)"
            )
    if problem:
        log.warning("menu source %s failed its gates: %s", source.feed, problem)
        read.error = f"GateFailed: {problem}"
        read.items = {}


def _keep_snapshots(source: MenuInput, reads: dict[str, _Read], run_id: int) -> None:
    """Each healthy source's items as its last good snapshot. Called after the commit."""
    for feed, read in reads.items():
        if read.error is not None:
            continue
        path = source.feeds_dir / feed / f"{run_id:012d}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        menus = {
            menu_id: [item.__dict__ for item in items] for menu_id, items in read.items.items()
        }
        saved = {"run_id": run_id, "menus": menus}
        path.write_text(json.dumps(saved, ensure_ascii=False), encoding="utf-8")


def _outcome(read: _Read) -> FeedOutcome:
    return FeedOutcome(
        "ok" if read.error is None else "failed",
        sum(len(v) for v in read.items.values()),
        read.dropped,
        read.conflicts,
        read.error,
    )


@dataclass(frozen=True)
class MenuReads:
    """Every source's read, made before any database connection is open."""

    reads: dict[str, _Read]


def read_menus(source: MenuInput) -> MenuReads:
    """Reads every source's website. No connection is open meanwhile: a pooler closes one left
    idle while pages are fetched seconds apart."""
    return MenuReads({s.feed: _read(s, source) for s in source.sources})


def sync_menus(
    conn: psycopg.Connection[Any],
    source: MenuInput,
    clock: Clock,
    *,
    valkey: Valkey,
    fetched: MenuReads | None = None,
) -> MenuReport:
    """Writes one run. `fetched` is the websites read beforehand by `read_menus`; without it the
    sites are read here, between the run's two transactions."""
    at = clock.now()
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "INSERT INTO menu_sync_runs (status, started_at) VALUES ('running', %s) RETURNING id",
            (at,),
        )
        row = cur.fetchone()
    if row is None:
        raise RuntimeError("menu_sync_runs returned no id")
    run_id = int(row[0] if isinstance(row, tuple) else row["id"])
    reads = (fetched or read_menus(source)).reads
    with conn.transaction(), conn.cursor() as cur:
        for config in source.sources:
            _gate(cur, config, reads[config.feed])
        outcomes = {feed: _outcome(read) for feed, read in reads.items()}
        # Compared with what the last run left visible, so that a source crossing the 60-day
        # cutoff between two runs counts as a change even when this run writes nothing.
        before = _last_fingerprint(cur, run_id) or _fingerprint(cur, at)
        for config in source.sources:
            outcome = outcomes[config.feed]
            log.info("menu write %s: %s, %d items", config.feed, outcome.status, outcome.items)
            _write_source(cur, config, reads[config.feed], run_id, at)
        _relink(cur, source.sources)
        if source.approved is not None:
            _retire(cur, source.approved)
        after = _fingerprint(cur, at)
        changed = after != before
        notes = {
            "feeds": {feed: o.__dict__ for feed, o in outcomes.items()},
            "fingerprint": after,
        }
        cur.execute(
            "UPDATE menu_sync_runs SET status = 'succeeded', finished_at = %s, notes = %s"
            " WHERE id = %s",
            (at, json.dumps(notes, ensure_ascii=False), run_id),
        )
        alerts = _repeated_failures(cur, reads)
    _keep_snapshots(source, reads, run_id)
    if changed:
        bump_epoch(valkey, "menu_sync")
    for message in alerts:
        _alert(message)
    return MenuReport(run_id, outcomes, changed=changed, alerts=alerts)


def run_configured_sync(env: Mapping[str, str]) -> dict[str, Any]:
    """One menu run from the environment (spec §6.1 switches); without input it changes nothing."""
    source = locate_menus(env)
    if source is None:
        log.info("no menu input: set FOOD_MENUS_LIVE=1 or FOOD_MENUS_FIXTURES")
        return {"skipped": "no menu input"}
    database_url, valkey_url = require(env, "DATABASE_URL", "VALKEY_URL")
    # Every website is read before the connection opens: a pooler closes a connection left idle
    # through the crawl, and the write then fails with "server closed the connection".
    fetched = read_menus(source)
    with get_pg_connection(database_url) as conn, Valkey.from_url(valkey_url) as valkey:
        report = sync_menus(conn, source, SystemClock(), valkey=valkey, fetched=fetched)
    return {
        "run_id": report.run_id,
        "changed": report.changed,
        "alerts": list(report.alerts),
        "feeds": {feed: outcome.__dict__ for feed, outcome in report.feeds.items()},
    }


def run_scheduled_sync(env: Mapping[str, str]) -> dict[str, Any]:
    """The weekly run. Unlike the CLI it fails, after everything is committed, when it has no menu
    input or a source keeps failing: a scheduled run that silently changes nothing would go
    unnoticed."""
    result = run_configured_sync(env)
    if "skipped" in result:
        message = (
            "scheduled menu sync has no input: set FOOD_MENUS_LIVE=1 in the worker environment"
        )
        _alert(message)
        raise MenuSyncAlert(message)
    if result["alerts"]:
        raise MenuSyncAlert("; ".join(result["alerts"]))
    return result


def main() -> None:
    load_env_files()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    telemetry.configure_from_env(os.environ)
    print(json.dumps(run_configured_sync(os.environ), ensure_ascii=False))
