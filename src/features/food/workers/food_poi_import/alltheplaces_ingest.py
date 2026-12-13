"""AllThePlaces source (v0.6 B-5): a run's GeoJSON output, one file and one feed per spider.

Each spider is its own feed (ADR-F08): `source_id = '<spider>:<ref>'`. A spider that fails, is
missing or looks truncated never aborts the import: its last good snapshot is staged instead and
its places are not counted as missed. Coordinates are unverified unless the spider is on the
audited allowlist (ADR-F07).
"""

from __future__ import annotations

import json
import logging
import zipfile
from collections.abc import Mapping
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Any

import httpx
import yaml

from food_poi_import.classify import classify_osm_tags
from food_poi_import.match_keys import phone_e164
from food_poi_import.staging import Candidate
from food_shared.bangla_norm import resolve_bilingual_names
from food_shared.config import DATA_DIR

log = logging.getLogger(__name__)

ALLOWLIST_PATH = (
    Path(__file__).resolve().parents[1] / "food_shared" / "alltheplaces_spider_allowlist.yaml"
)
ATP_LICENSE = "CC0-1.0"
COORDS_UNVERIFIED = "coords_unverified"
BANGLADESH_BBOX = (88.0, 20.5, 92.7, 26.7)
_AUDIT_FIELDS = ("spider", "audited_by", "audited_on", "evidence")
LATEST_RUN_URL = "https://data.alltheplaces.xyz/runs/latest.json"
USER_AGENT = "AparajeyoFoodSync/0.6 (+https://aparajeyo.com)"
FEEDS_DIR = DATA_DIR / "feeds"
ATP_DIR = DATA_DIR / "alltheplaces"


class AllowlistError(ValueError):
    """An allowlist entry lacks its audit record."""


def load_allowlist(path: Path = ALLOWLIST_PATH) -> frozenset[str]:
    """The audited spiders. Each entry must say who audited it, when, and on what evidence."""
    entries = (yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("spiders") or []
    for entry in entries:
        missing = [f for f in _AUDIT_FIELDS if not str((entry or {}).get(f) or "").strip()]
        if missing:
            raise AllowlistError(f"allowlist entry {entry!r} lacks {', '.join(missing)}")
    return frozenset(str(entry["spider"]) for entry in entries)


@dataclass(frozen=True)
class AllThePlacesInput:
    # A folder of <spider>.geojson files.
    path: Path
    # The AllThePlaces run ID, for the run notes.
    release: str | None
    # DATA_DIR/feeds: <feed>/<sync run id>.json is each spider's last good snapshot.
    feeds_dir: Path
    allowlist: frozenset[str]


def locate_alltheplaces(
    env: Mapping[str, str], *, feeds_dir: Path = FEEDS_DIR
) -> AllThePlacesInput | None:
    """Where this run reads AllThePlaces from: a run's output folder (`FOOD_ATP_DIR`, with
    `FOOD_ATP_RUN_ID`), else the latest run when `FOOD_ATP_DOWNLOAD=1`, else nowhere (the run leaves
    AllThePlaces rows alone)."""
    local = env.get("FOOD_ATP_DIR")
    if local:
        return AllThePlacesInput(
            Path(local), env.get("FOOD_ATP_RUN_ID"), feeds_dir, load_allowlist()
        )
    if env.get("FOOD_ATP_DOWNLOAD") == "1":
        folder, run_id = download_alltheplaces()
        return AllThePlacesInput(folder, run_id, feeds_dir, load_allowlist())
    return None


def download_alltheplaces() -> tuple[Path, str]:
    """Downloads the latest run's output and keeps its GeoJSON files, one per spider."""
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(headers=headers, timeout=300, follow_redirects=True) as client:
        latest = client.get(LATEST_RUN_URL)
        latest.raise_for_status()
        run = latest.json()
        run_id = str(run["run_id"])
        folder = ATP_DIR / run_id
        if not folder.exists():
            archive = ATP_DIR / f"{run_id}.zip"
            archive.parent.mkdir(parents=True, exist_ok=True)
            with client.stream("GET", str(run["output_url"])) as response:
                response.raise_for_status()
                with archive.open("wb") as out:
                    for chunk in response.iter_bytes():
                        out.write(chunk)
            folder.mkdir(parents=True)
            with zipfile.ZipFile(archive) as zipped:
                for member in zipped.infolist():
                    name = Path(member.filename).name
                    if name.endswith(".geojson") and not member.is_dir():
                        (folder / name).write_bytes(zipped.read(member))
            archive.unlink()
    return folder, run_id


def _in_bangladesh(lng: float, lat: float, country: str | None) -> bool:
    if country:
        return country.strip().upper() == "BD"
    west, south, east, north = BANGLADESH_BBOX
    return west <= lng <= east and south <= lat <= north


def _address(props: dict[str, str]) -> str | None:
    if props.get("addr:full"):
        return props["addr:full"]
    parts = [
        " ".join(filter(None, [props.get("addr:housenumber"), props.get("addr:street")])),
        props.get("addr:city"),
    ]
    return ", ".join(p for p in parts if p) or None


def read_feed(path: Path, feed: str, cmap: dict[str, Any], verified: bool) -> list[Candidate]:
    """The Bangladesh food rows of one spider's GeoJSON. Raises on a file it cannot read."""
    collection = json.loads(path.read_text(encoding="utf-8"))
    candidates: list[Candidate] = []
    for feature in collection["features"]:
        geometry = feature.get("geometry") or {}
        raw = feature.get("properties") or {}
        props = {k: str(v) for k, v in raw.items() if v is not None}
        if geometry.get("type") != "Point" or not props.get("ref"):
            continue
        lng, lat = (float(c) for c in geometry["coordinates"][:2])
        if not _in_bangladesh(lng, lat, props.get("addr:country")):
            continue
        name = props.get("name") or props.get("brand")
        category, cuisines = classify_osm_tags({**props, "name": name or ""}, cmap)
        if not category:
            continue
        name_en, name_bn = resolve_bilingual_names(name, props.get("name:en"), props.get("name:bn"))
        phone = phone_e164(props.get("phone"))
        tags = {
            "brand": props.get("brand"),
            "brand:wikidata": props.get("brand:wikidata"),
            "addr:full": _address(props),
            "addr:country": props.get("addr:country"),
            "phone": phone.e164 if phone else props.get("phone"),
            "website": props.get("website"),
            "opening_hours": props.get("opening_hours"),
        }
        candidates.append(
            Candidate(
                source="alltheplaces",
                source_id=f"{feed}:{props['ref']}",
                name_en=name_en,
                name_bn=name_bn,
                category=category,
                cuisines=cuisines,
                tags={k: v for k, v in tags.items() if v},
                source_license=ATP_LICENSE,
                source_confidence=None,
                lng=round(lng, 6),
                lat=round(lat, 6),
                reject_reason=None if name_en or name_bn else "no_name",
                quarantine_reasons=() if verified else (COORDS_UNVERIFIED,),
            )
        )
    return candidates


@dataclass(frozen=True)
class FeedReport:
    """sync_runs.notes.feeds[<feed>] (ADR-F08)."""

    status: str  # "ok" or "failed"
    staged: int
    present: int
    error: str | None
    # The sync run whose snapshot was staged; this run's own for a feed that succeeded.
    snapshot_run_id: int | None


@dataclass
class AllThePlacesRead:
    candidates: list[Candidate] = field(default_factory=list)
    # Keyed "alltheplaces:<spider>".
    feeds: dict[str, FeedReport] = field(default_factory=dict)
    # The spiders that succeeded: only their rows count missed imports.
    healthy: list[str] = field(default_factory=list)
    # The snapshots to keep as last good once the run has committed.
    snapshots: dict[str, list[Candidate]] = field(default_factory=dict)


def feed_key(spider: str) -> str:
    return f"alltheplaces:{spider}"


def _snapshot_path(feeds_dir: Path, spider: str, run_id: int) -> Path:
    # Zero-padded, so that the name orders the snapshots.
    return feeds_dir / spider / f"{run_id:012d}.json"


def _last_good(source: AllThePlacesInput, spider: str) -> tuple[int, list[Candidate]] | None:
    """The newest snapshot of the spider, its rows gated by today's allowlist."""
    found = sorted((source.feeds_dir / spider).glob("*.json"))
    if not found:
        return None
    saved = json.loads(found[-1].read_text(encoding="utf-8"))
    verified = spider in source.allowlist
    rows = [
        Candidate(**{**row, "quarantine_reasons": () if verified else (COORDS_UNVERIFIED,)})
        for row in saved["candidates"]
    ]
    return int(saved["run_id"]), rows


def read_feeds(
    source: AllThePlacesInput, cmap: dict[str, Any], present: dict[str, int], run_id: int
) -> AllThePlacesRead:
    """Every spider's rows, each spider in isolation (ADR-F08): a spider whose file is missing or
    unreadable, or which has rows for under 80 % of its present places, stages its last good
    snapshot instead and is left out of deactivation. `present` counts each spider's present
    places."""
    read = AllThePlacesRead()
    files = {path.stem: path for path in source.path.glob("*.geojson")}
    for spider in sorted(set(files) | set(present)):
        known = present.get(spider, 0)
        error: str | None = None
        rows: list[Candidate] = []
        try:
            if spider not in files:
                error = "missing"
            else:
                rows = read_feed(files[spider], spider, cmap, spider in source.allowlist)
                staged = sum(1 for row in rows if row.reject_reason is None)
                if staged * 5 < known * 4:
                    error = f"truncated: {staged} rows for {known} present (below 80 %)"
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
        if error is None:
            read.candidates += rows
            read.healthy.append(spider)
            read.snapshots[spider] = rows
            report = FeedReport("ok", len(rows), known, None, run_id)
        else:
            log.warning(
                "alltheplaces %s failed (%s): staging its last good snapshot", spider, error
            )
            fallback = _last_good(source, spider)
            snapshot_rows = fallback[1] if fallback else []
            read.candidates += snapshot_rows
            report = FeedReport(
                "failed", len(snapshot_rows), known, error, fallback[0] if fallback else None
            )
        read.feeds[feed_key(spider)] = report
    return read


def keep_snapshots(source: AllThePlacesInput, read: AllThePlacesRead, run_id: int) -> None:
    """Writes each healthy spider's rows as its last good snapshot. Called after the commit."""
    for spider, rows in read.snapshots.items():
        path = _snapshot_path(source.feeds_dir, spider, run_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        saved = {
            "run_id": run_id,
            "release": source.release,
            "candidates": [asdict(replace(row, quarantine_reasons=())) for row in rows],
        }
        path.write_text(json.dumps(saved, ensure_ascii=False, default=str), encoding="utf-8")


def report_json(report: FeedReport) -> dict[str, Any]:
    return asdict(report)
