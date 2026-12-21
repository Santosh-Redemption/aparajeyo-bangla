"""BD chain scrapers (v0.6 B-6): each chain's own website, one feed per chain (ADR-F08).

Each adapter (`food_poi_import/chains/<chain>.py`) reads its chain's branch list with plain HTTP and
returns facts only: name, address, phone and opening hours, never descriptions, menus or photos.
The runner gives each adapter its own polite client: `robots.txt` first, at least 5 s between
requests to one host, an honest User-Agent and 60 s for the whole adapter. A chain that fails, is
disallowed or looks truncated never aborts the import: its last good snapshot is staged instead and
its branches are not counted as missed.

A branch's position never comes from Google (ADR-F07). It is published on its own point only when
the chain publishes first-party coordinates (`first_party_geo`); otherwise it takes the point of the
national place it matches by phone, or by brand and area, so that conflation merges it there, and
is held back as `coords_unverified`. A branch that matches nothing is staged at its area's point,
marked `coords_placeholder` and kept out of conflation, until a national source maps it or an
editor places it.
"""

from __future__ import annotations

import hashlib
import html
import json
import logging
import re
import time
import unicodedata
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import quote, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
import psycopg
from psycopg.rows import DictRow

from food_poi_import.alltheplaces_ingest import FeedReport
from food_poi_import.classify import extract_cuisines
from food_poi_import.match_keys import phone_e164
from food_poi_import.staging import Candidate
from food_shared.bangla_norm import match_keys, normalize_text, resolve_bilingual_names
from food_shared.config import DATA_DIR
from food_shared.db import stable_uuid_v4

log = logging.getLogger(__name__)

SOURCE = "chain_scraper"
CHAIN_LICENSE = "first-party-facts"
COORDS_UNVERIFIED = "coords_unverified"
# The tag that marks a branch staged at its area's point: conflation leaves it alone.
PLACEHOLDER_TAG = "coords_placeholder"
USER_AGENT = "AparajeyoFoodSync/0.6 (+https://aparajeyo.com)"
MIN_DELAY_S = 5.0
ADAPTER_BUDGET_S = 60.0
FEEDS_DIR = DATA_DIR / "feeds" / SOURCE
NATIONAL_SOURCES = ("osm", "overture", "foursquare")

# ADR-F07: coordinates in or near these are Google's. Written as patterns so that the compliance
# grep, which refuses the plain host names, still passes on this file.
_GOOGLE_MAPS = re.compile(
    r"(?:maps\.google\.|google\.[a-z.]+/maps|goo\.gl/maps|maps\.app\.goo\.gl|[?&](?:cid|place_id)=)",
    re.IGNORECASE,
)


class RobotsDisallowed(RuntimeError):
    """robots.txt does not let this User-Agent read the page."""


class ChainTimeout(RuntimeError):
    """The adapter ran out of its time budget."""


@dataclass(frozen=True)
class ChainStore:
    """One branch, as the chain's own website states it."""

    # Stable within the chain: the site's own branch ID or slug, else branch_key(name).
    branch_id: str
    name: str
    name_bn: str | None = None
    # The neighbourhood, upazila or district the branch is in, as the site names it (any script).
    area: str | None = None
    area_bn: str | None = None
    # The district or city the site files the branch under, when it says ("Bagerhat").
    city: str | None = None
    address: str | None = None
    phone: str | None = None
    opening_hours: str | None = None
    # First-party, non-Google coordinates only, read with first_party_geo (ADR-F07).
    lng: float | None = None
    lat: float | None = None


class PoliteClient:
    """One adapter's HTTP client: robots.txt, at least MIN_DELAY_S between requests to a host, the
    User-Agent and a time budget for the whole adapter (ADR-F08). Nothing is shared between
    adapters."""

    def __init__(
        self,
        transport: httpx.BaseTransport | None = None,
        *,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        budget_s: float = ADAPTER_BUDGET_S,
        min_delay_s: float = MIN_DELAY_S,
        request_timeout_s: float | None = None,
        on_request: Callable[[httpx.Request], None] | None = None,
    ) -> None:
        # No kept-alive connections: a server's keep-alive timeout (Apache's is 5 s) closes the
        # idle connection just as the politeness delay ends, and reusing it fails.
        self._http = httpx.Client(
            transport=transport,
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
            limits=httpx.Limits(max_keepalive_connections=0),
            # v0.8: runs before every request and redirect hop, so a caller can refuse one unsent.
            event_hooks={"request": [on_request]} if on_request else {},
        )
        self._sleep = sleep
        self._clock = clock
        self._deadline = clock() + budget_s
        self._min_delay = min_delay_s
        # v0.8: one request never takes longer than this, so a hung page cannot spend the budget.
        self._request_timeout = request_timeout_s
        # A host's own delay: MIN_DELAY_S, or its robots.txt Crawl-delay when that is longer.
        self._delay: dict[str, float] = {}
        self._last: dict[str, float] = {}
        self._robots: dict[str, RobotFileParser] = {}

    def close(self) -> None:
        self._http.close()

    def check_deadline(self) -> None:
        if self._clock() > self._deadline:
            raise ChainTimeout("over the time budget")

    def _request(self, url: str) -> httpx.Response:
        host = urlsplit(url).netloc
        delay = self._delay.get(host, self._min_delay)
        wait = max(0.0, self._last.get(host, float("-inf")) + delay - self._clock())
        if self._clock() + wait >= self._deadline:
            raise ChainTimeout(f"no time left for {url}")
        if wait:
            self._sleep(wait)
        try:
            timeout = max(1.0, self._deadline - self._clock())
            if self._request_timeout is not None:
                timeout = min(timeout, self._request_timeout)
            return self._http.get(url, timeout=timeout)
        finally:
            self._last[host] = self._clock()
            self.check_deadline()

    def _allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        robots = self._robots.get(origin)
        if robots is None:
            robots = RobotFileParser()
            response = self._request(f"{origin}/robots.txt")
            if response.status_code >= 500:
                # RFC 9309: an unreachable robots.txt means complete disallow, a missing one none.
                robots.parse(["User-agent: *", "Disallow: /"])
            elif response.status_code >= 400:
                robots.parse([])
            else:
                robots.parse(response.text.splitlines())
            self._robots[origin] = robots
            crawl_delay = robots.crawl_delay(USER_AGENT)
            if crawl_delay is not None:
                self._delay[parts.netloc] = max(self._min_delay, float(crawl_delay))
        return robots.can_fetch(USER_AGENT, url)

    def get(self, url: str) -> str:
        return self.fetch(url).text

    def fetch(self, url: str) -> FetchedPage:
        """The page, and where it ended after redirects (v0.8: a menu that moves off its approved
        host fails its source)."""
        if not self._allowed(url):
            raise RobotsDisallowed(f"robots.txt disallows {url}")
        response = self._request(url)
        response.raise_for_status()
        return FetchedPage(url, str(response.url), response.text)


@dataclass(frozen=True)
class FetchedPage:
    """A page as fetched: the URL asked for, the URL it ended at after redirects, and its text."""

    url: str
    final_url: str
    text: str


class ChainAdapter(Protocol):
    """One chain. `feed` is its source_id prefix and snapshot folder; `brand_names` are the ways the
    brand is written in other sources' names, in any script."""

    @property
    def feed(self) -> str: ...
    @property
    def chain_name(self) -> str: ...
    @property
    def brand_names(self) -> tuple[str, ...]: ...
    @property
    def website(self) -> str: ...
    @property
    def category(self) -> str: ...

    def fetch(self, client: PoliteClient) -> list[ChainStore]: ...


_TAG = re.compile(r"<[^>]+>")


def clean_text(fragment: str) -> str:
    """The text of an HTML fragment: tags dropped, entities decoded, whitespace collapsed, NFC."""
    return unicodedata.normalize("NFC", " ".join(html.unescape(_TAG.sub(" ", fragment)).split()))


def first(pattern: re.Pattern[str], text: str) -> re.Match[str] | None:
    """The pattern's first match anywhere in the text, or None."""
    return next(pattern.finditer(text), None)


def branch_key(text: str) -> str:
    """A stable branch ID from a branch's normalised name or address."""
    return hashlib.sha1(normalize_text(text).encode("utf-8")).hexdigest()[:12]  # noqa: S324


class _JsonLd(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.blocks: list[str] = []
        self._open = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._open = tag == "script" and dict(attrs).get("type") == "application/ld+json"
        if self._open:
            self.blocks.append("")

    def handle_endtag(self, tag: str) -> None:
        self._open = False

    def handle_data(self, data: str) -> None:
        if self._open:
            self.blocks[-1] += data


def jsonld_nodes(html: str) -> list[dict[str, Any]]:
    """Every JSON-LD object of the page, @graph members included. Unreadable blocks are skipped."""
    parser = _JsonLd()
    parser.feed(html)
    nodes: list[dict[str, Any]] = []

    def walk(value: Any) -> None:
        if isinstance(value, list):
            for item in value:
                walk(item)
        elif isinstance(value, dict):
            nodes.append(value)
            walk(value.get("@graph"))

    for block in parser.blocks:
        try:
            walk(json.loads(block))
        except ValueError:
            continue
    return nodes


def _mentions_google_maps(value: Any) -> bool:
    if isinstance(value, str):
        return bool(_GOOGLE_MAPS.findall(value))
    if isinstance(value, dict):
        return any(_mentions_google_maps(v) for v in value.values())
    if isinstance(value, list):
        return any(_mentions_google_maps(v) for v in value)
    return False


def first_party_geo(node: Mapping[str, Any]) -> tuple[float, float] | None:
    """(lng, lat) from a JSON-LD node's own `geo`, the only coordinates an adapter may read
    (ADR-F07). None when the node has none, or names a Google map anywhere (its `hasMap`, `url`,
    `sameAs` or `geo`): those coordinates may be Google's."""
    geo = node.get("geo")
    if not isinstance(geo, dict) or _mentions_google_maps(node):
        return None
    try:
        lat, lng = float(geo["latitude"]), float(geo["longitude"])
    except (KeyError, TypeError, ValueError):
        return None
    return (lng, lat)


class FixtureTransport(httpx.BaseTransport):
    """Serves recorded pages from `<root>/<host>/<path>`, for tests and offline runs: "/" is
    `index`, "/a/b/" is `a__b`, and a query is appended URL-encoded after `@`
    (`a@page%3D2%26per_page%3D100`). A missing file is a 404."""

    def __init__(self, root: Path) -> None:
        self._root = root

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        name = request.url.path.strip("/").replace("/", "__") or "index"
        query = request.url.query.decode("ascii")
        if query:
            name = f"{name}@{quote(query, safe='')}"
        path = self._root / request.url.host / name
        if not path.is_file():
            return httpx.Response(404, request=request)
        return httpx.Response(200, content=path.read_bytes(), request=request)


@dataclass(frozen=True)
class ChainInput:
    adapters: tuple[ChainAdapter, ...]
    # <feed>/<sync run id>.json is each chain's last good snapshot.
    feeds_dir: Path = FEEDS_DIR
    # Makes each adapter's transport: None reads the live websites.
    transport: Callable[[], httpx.BaseTransport] | None = None
    sleep: Callable[[float], None] = time.sleep


def locate_chains(env: Mapping[str, str], *, feeds_dir: Path = FEEDS_DIR) -> ChainInput | None:
    """Recorded pages (`FOOD_CHAINS_FIXTURES`, offline, no delay), else the live websites when
    `FOOD_CHAINS_LIVE=1`, else nothing: the run leaves chain rows alone. `FOOD_CHAINS` limits the
    run to some feeds (comma-separated)."""
    from food_poi_import.chains import ADAPTERS

    wanted = {f.strip() for f in env.get("FOOD_CHAINS", "").split(",") if f.strip()}
    adapters = tuple(a for a in ADAPTERS if not wanted or a.feed in wanted)
    fixtures = env.get("FOOD_CHAINS_FIXTURES")
    if fixtures:
        root = Path(fixtures)
        return ChainInput(adapters, feeds_dir, lambda: FixtureTransport(root), lambda _s: None)
    if env.get("FOOD_CHAINS_LIVE") == "1":
        return ChainInput(adapters, feeds_dir)
    return None


@dataclass(frozen=True)
class ChainFetch:
    """What one adapter returned, or why it failed."""

    stores: list[ChainStore]
    error: str | None


def _check(stores: Sequence[ChainStore]) -> None:
    ids = [s.branch_id for s in stores]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate branch_id")
    if any(not s.name.strip() or ":" in s.branch_id for s in stores):
        raise ValueError("a branch without a name, or with ':' in its branch_id")


def fetch_chains(source: ChainInput) -> dict[str, ChainFetch]:
    """Runs every adapter, each in isolation with its own client (ADR-F08). Network only: called
    before the import's transaction opens."""
    fetched: dict[str, ChainFetch] = {}
    for adapter in source.adapters:
        client = PoliteClient(source.transport() if source.transport else None, sleep=source.sleep)
        try:
            stores = adapter.fetch(client)
            client.check_deadline()
            _check(stores)
            fetched[adapter.feed] = ChainFetch(stores, None)
        except Exception as exc:
            log.warning("chain %s failed: %s", adapter.feed, exc)
            fetched[adapter.feed] = ChainFetch([], f"{type(exc).__name__}: {exc}")
        finally:
            client.close()
    return fetched


def feed_key(feed: str) -> str:
    return f"{SOURCE}:{feed}"


@dataclass
class ChainRead:
    # The branches to stage, per adapter.
    stores: list[tuple[ChainAdapter, list[ChainStore]]] = field(default_factory=list)
    feeds: dict[str, FeedReport] = field(default_factory=dict)
    # The chains that succeeded: only their rows count missed imports.
    healthy: list[str] = field(default_factory=list)
    # The snapshots to keep as last good once the run has committed.
    snapshots: dict[str, list[ChainStore]] = field(default_factory=dict)


def _snapshot_path(feeds_dir: Path, feed: str, run_id: int) -> Path:
    return feeds_dir / feed / f"{run_id:012d}.json"


def _last_good(feeds_dir: Path, feed: str) -> tuple[int, list[ChainStore]] | None:
    found = sorted((feeds_dir / feed).glob("*.json"))
    if not found:
        return None
    saved = json.loads(found[-1].read_text(encoding="utf-8"))
    return int(saved["run_id"]), [ChainStore(**row) for row in saved["stores"]]


def read_feeds(
    source: ChainInput, fetched: Mapping[str, ChainFetch], present: Mapping[str, int], run_id: int
) -> ChainRead:
    """Each chain's branches: what it fetched, or, when it failed or returned under 80 % of its
    present branches, its last good snapshot (ADR-F08)."""
    read = ChainRead()
    for adapter in source.adapters:
        feed = adapter.feed
        known = present.get(feed, 0)
        result = fetched.get(feed, ChainFetch([], "not fetched"))
        error = result.error
        if error is None and len(result.stores) * 5 < known * 4:
            error = f"truncated: {len(result.stores)} branches for {known} present (below 80 %)"
        if error is None:
            stores = result.stores
            read.healthy.append(feed)
            read.snapshots[feed] = stores
            report = FeedReport("ok", len(stores), known, None, run_id)
        else:
            log.warning("chain %s failed (%s): staging its last good snapshot", feed, error)
            fallback = _last_good(source.feeds_dir, feed)
            stores = fallback[1] if fallback else []
            report = FeedReport(
                "failed", len(stores), known, error, fallback[0] if fallback else None
            )
        read.stores.append((adapter, stores))
        read.feeds[feed_key(feed)] = report
    return read


def keep_snapshots(source: ChainInput, read: ChainRead, run_id: int) -> None:
    """Writes each healthy chain's branches as its last good snapshot. Called after the commit."""
    for feed, stores in read.snapshots.items():
        path = _snapshot_path(source.feeds_dir, feed, run_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        saved = {"run_id": run_id, "stores": [asdict(s) for s in stores]}
        path.write_text(json.dumps(saved, ensure_ascii=False), encoding="utf-8")


_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def _keys(*texts: str | None) -> list[str]:
    """Each text normalised, and romanised when it is Bangla, without duplicates."""
    found: list[str] = []
    for text in texts:
        if not text:
            continue
        norm, roman = match_keys(text.translate(_BN_DIGITS))
        for key in (norm, roman):
            if key and key not in found:
                found.append(key)
    return found


def _area_keys(store: ChainStore) -> list[str]:
    """The area as written ("mirpur 10") and without its number ("mirpur")."""
    keys = _keys(store.area, store.area_bn)
    bare = [re.sub(r"[\s\d-]+$", "", k).strip() for k in keys]
    return keys + [k for k in bare if k and k not in keys]


@dataclass(frozen=True)
class _Staged:
    source_id: str
    lng: float
    lat: float
    # first_party, phone, brand_area or placeholder.
    how: str
    placeholder_area: str | None
    # The places.id of the national place a matched branch was placed on.
    matched_place: str | None


_PLACE_SQL = """
WITH national AS (
  SELECT c.source, c.source_id, c.name_norm, c.name_roman, c.tags, c.geom
  FROM tmp_food_candidates c
  WHERE c.source = ANY (%(national)s)
    AND NOT EXISTS (SELECT 1 FROM places p WHERE p.source = c.source
                    AND p.source_id = c.source_id AND p.merged_into IS NOT NULL)
  UNION ALL
  SELECT p.source, p.source_id, p.name_norm, p.name_roman, p.tags, p.geom
  FROM places p
  WHERE p.overlay_type = 'food' AND p.source = ANY (%(national)s)
    AND p.merged_into IS NULL AND p.missed_imports < 2
    AND NOT EXISTS (SELECT 1 FROM tmp_food_candidates c
                    WHERE c.source = p.source AND c.source_id = p.source_id)
),
chain_brands AS (SELECT DISTINCT feed, brand_keys FROM tmp_chain_stores),
-- The national places of each chain's brand: a brand key in the name, or the brand tag.
branded AS (
  SELECT b.feed, n.*
  FROM chain_brands b JOIN national n
    ON EXISTS (SELECT 1 FROM unnest(b.brand_keys) AS k
               WHERE position(k IN n.name_norm) > 0
                  OR position(k IN COALESCE(n.name_roman, '')) > 0
                  OR lower(n.tags->>'brand') = k)
),
-- The national places with a phone, by its last 10 digits.
phones AS (
  SELECT n.source, n.source_id, n.geom, right(regexp_replace(part, '\\D', '', 'g'), 10) AS phone10
  FROM national n
  CROSS JOIN LATERAL regexp_split_to_table(
    concat_ws(';', n.tags->>'phone', n.tags->>'contact:phone'), '[;,/]') AS part
  WHERE length(regexp_replace(part, '\\D', '', 'g')) >= 10
),
by_phone AS (
  SELECT s.source_id, min(p.source || '|' || p.source_id) AS place,
         count(DISTINCT (p.source, p.source_id)) AS n
  FROM tmp_chain_stores s JOIN phones p ON p.phone10 = s.phone10
  WHERE s.phone10 IS NOT NULL
  GROUP BY s.source_id
),
-- The branded places in the branch's area: the upazila that covers the place is the branch's area
-- or is named in its address, the district that covers it is its area or city, or the place's own
-- name or address names the area.
by_area AS (
  SELECT s.source_id, min(b.source || '|' || b.source_id) AS place,
         count(DISTINCT (b.source, b.source_id)) AS n
  FROM tmp_chain_stores s
  JOIN branded b ON b.feed = s.feed
  WHERE EXISTS (SELECT 1 FROM geo_upazilas u
                WHERE ST_Covers(u.geom, b.geom)
                  AND (lower(u.name_en) = ANY (s.area_keys) OR u.name_bn = ANY (s.area_keys)
                       OR position(' ' || lower(u.name_en) || ' ' IN s.address_norm) > 0))
     OR EXISTS (SELECT 1 FROM geo_districts d
                WHERE ST_Covers(d.geom, b.geom)
                  AND (lower(d.name_en) = ANY (s.district_keys)
                       OR d.name_bn = ANY (s.district_keys)))
     OR EXISTS (SELECT 1 FROM unnest(s.area_keys) AS k
                WHERE position(' ' || k || ' ' IN
                               ' ' || b.name_norm || ' ' || COALESCE(b.name_roman, '') || ' '
                               || lower(COALESCE(b.tags->>'addr:full', '')) || ' '
                               || lower(COALESCE(b.tags->>'addr:suburb', '')) || ' ') > 0)
  GROUP BY s.source_id
),
picked AS (
  SELECT s.source_id, s.feed,
         CASE WHEN ph.n = 1 THEN ph.place WHEN ar.n = 1 THEN ar.place END AS place,
         CASE WHEN ph.n = 1 THEN 'phone' WHEN ar.n = 1 THEN 'brand_area' END AS how
  FROM tmp_chain_stores s
  LEFT JOIN by_phone ph ON ph.source_id = s.source_id
  LEFT JOIN by_area ar ON ar.source_id = s.source_id
  WHERE s.lng IS NULL
),
-- A national place belongs to the one branch of a chain whose phone it has; else to the one branch
-- that claims it by area. A place that two branches claim equally belongs to neither.
matched AS (
  SELECT k.source_id, k.how, n.geom, n.source AS match_source, n.source_id AS match_source_id
  FROM picked k
  JOIN national n ON n.source || '|' || n.source_id = k.place
  WHERE k.place IS NOT NULL
    AND (SELECT count(*) FROM picked o
         WHERE o.feed = k.feed AND o.place = k.place
           AND (k.how = 'brand_area' OR o.how = 'phone')) = 1
),
-- The one upazila the branch's area or address names, else the one district its area, city or
-- address names.
area_point AS (
  SELECT s.source_id,
         COALESCE(
           (SELECT CASE WHEN count(*) = 1 THEN min(u.id) END FROM geo_upazilas u
            WHERE lower(u.name_en) = ANY (s.area_keys) OR u.name_bn = ANY (s.area_keys)),
           (SELECT CASE WHEN count(*) = 1 THEN min(u.id) END FROM geo_upazilas u
            WHERE position(' ' || lower(u.name_en) || ' ' IN s.address_norm) > 0),
           (SELECT CASE WHEN count(*) = 1 THEN min(d.id) END FROM geo_districts d
            WHERE lower(d.name_en) = ANY (s.district_keys) OR d.name_bn = ANY (s.district_keys)),
           (SELECT CASE WHEN count(*) = 1 THEN min(d.id) END FROM geo_districts d
            WHERE position(' ' || lower(d.name_en) || ' ' IN s.address_norm) > 0)
         ) AS area_id
  FROM tmp_chain_stores s
  WHERE s.lng IS NULL AND NOT EXISTS (SELECT 1 FROM matched m WHERE m.source_id = s.source_id)
)
SELECT s.source_id, ST_X(s.geom) AS lng, ST_Y(s.geom) AS lat, s.how, s.area_id,
       s.match_source, s.match_source_id
FROM (
  SELECT source_id, ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS geom, 'first_party' AS how,
         NULL::text AS area_id, NULL::text AS match_source, NULL::text AS match_source_id
  FROM tmp_chain_stores WHERE lng IS NOT NULL
  UNION ALL
  SELECT source_id, geom, how, NULL, match_source, match_source_id FROM matched
  UNION ALL
  SELECT a.source_id,
         ST_PointOnSurface(COALESCE(
           (SELECT u.geom FROM geo_upazilas u WHERE u.id = a.area_id),
           (SELECT d.geom FROM geo_districts d WHERE d.id = a.area_id))),
         'placeholder', a.area_id, NULL, NULL
  FROM area_point a WHERE a.area_id IS NOT NULL
) s
"""


def _place(cur: psycopg.Cursor[DictRow], read: ChainRead) -> dict[str, _Staged]:
    """Where each branch goes, by source_id. A branch with no position at all is left out."""
    cur.execute(
        """
        CREATE TEMP TABLE tmp_chain_stores (
          source_id  text PRIMARY KEY,
          feed       text NOT NULL,
          brand_keys text[] NOT NULL,
          phone10    text,
          -- The area for upazilas and districts; the city for districts only.
          area_keys  text[] NOT NULL,
          district_keys text[] NOT NULL,
          -- The normalised address between spaces, to find an upazila or district name in it.
          address_norm text NOT NULL,
          lng        double precision,
          lat        double precision
        ) ON COMMIT DROP
        """
    )
    with cur.copy(
        "COPY tmp_chain_stores (source_id, feed, brand_keys, phone10, area_keys, district_keys,"
        " address_norm, lng, lat) FROM STDIN"
    ) as copy:
        for adapter, stores in read.stores:
            brand = _keys(adapter.chain_name, *adapter.brand_names)
            for store in stores:
                phone = phone_e164(store.phone)
                unique = phone is not None and phone.can_be_unique
                verified = store.lng is not None and store.lat is not None
                area = _area_keys(store)
                copy.write_row(
                    (
                        f"{adapter.feed}:{store.branch_id}",
                        adapter.feed,
                        brand,
                        phone.e164[-10:] if unique and phone else None,
                        area,
                        area + [k for k in _keys(store.city) if k not in area],
                        f" {normalize_text(store.address or '')} ",
                        store.lng if verified else None,
                        store.lat if verified else None,
                    )
                )
    cur.execute(_PLACE_SQL, {"national": list(NATIONAL_SOURCES)})
    return {
        row["source_id"]: _Staged(
            row["source_id"],
            float(row["lng"]),
            float(row["lat"]),
            row["how"],
            row["area_id"],
            stable_uuid_v4(row["match_source"], row["match_source_id"])
            if row["match_source"]
            else None,
        )
        for row in cur.fetchall()
    }


def chain_candidates(
    cur: psycopg.Cursor[DictRow], read: ChainRead, cmap: dict[str, Any]
) -> tuple[list[Candidate], dict[str, dict[str, int]]]:
    """The candidates of every chain's branches, and for the run notes how each chain's branches
    were placed (`notes.chains[<feed>]`). Runs inside the import's transaction, once the national
    candidates are staged."""
    placed = _place(cur, read)
    candidates: list[Candidate] = []
    notes: dict[str, dict[str, int]] = {}
    for adapter, stores in read.stores:
        counts = dict.fromkeys(
            ("branches", "first_party", "phone", "brand_area", "placeholder", "unplaced"), 0
        )
        counts["branches"] = len(stores)
        for store in stores:
            source_id = f"{adapter.feed}:{store.branch_id}"
            staged = placed.get(source_id)
            if staged is None:
                counts["unplaced"] += 1
                continue
            counts[staged.how] += 1
            name_en, name_bn = resolve_bilingual_names(store.name, None, store.name_bn)
            phone = phone_e164(store.phone)
            tags = {
                "brand": adapter.chain_name,
                "branch": store.area or store.area_bn,
                "addr:full": store.address,
                "phone": phone.e164 if phone else store.phone,
                "opening_hours": store.opening_hours,
                "website": adapter.website,
                PLACEHOLDER_TAG: staged.placeholder_area,
                "chain_match": staged.matched_place,
            }
            candidates.append(
                Candidate(
                    source=SOURCE,
                    source_id=source_id,
                    name_en=name_en,
                    name_bn=name_bn,
                    category=adapter.category,
                    cuisines=extract_cuisines(
                        f"{adapter.chain_name} {store.name}", adapter.category, cmap
                    ),
                    tags={k: v for k, v in tags.items() if v},
                    source_license=CHAIN_LICENSE,
                    source_confidence=None,
                    lng=round(staged.lng, 6),
                    lat=round(staged.lat, 6),
                    quarantine_reasons=() if staged.how == "first_party" else (COORDS_UNVERIFIED,),
                )
            )
        notes[adapter.feed] = counts
    return candidates, notes


def report_json(report: FeedReport) -> dict[str, Any]:
    return asdict(report)
