"""Foursquare OS Places source (v0.6 B-4): the Bangladesh food rows of release dt=2026-11-17.

The release is read from a local parquet file or directory (`FOOD_FSQ_PARQUET`) or downloaded from
the gated Hugging Face dataset with `HF_TOKEN`, which only ever comes from the environment.
"""

from __future__ import annotations

import logging
import re
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import httpx
import pyarrow as pa
import pyarrow.parquet as pq

from food_poi_import.classify import FOURSQUARE_FOOD_ROOT, classify_foursquare_row
from food_poi_import.match_keys import phone_e164
from food_poi_import.reality_gate import HOME_KITCHEN, is_home_kitchen
from food_poi_import.staging import Candidate
from food_shared.bangla_norm import resolve_bilingual_names
from food_shared.config import DATA_DIR

log = logging.getLogger(__name__)

FSQ_RELEASE = "2026-11-17"
FSQ_LICENSE = "Apache-2.0"
HF_DATASET = "https://huggingface.co/datasets/foursquare/fsq-os-places"
HF_TREE_API = "https://huggingface.co/api/datasets/foursquare/fsq-os-places/tree/main"
FSQ_CACHE_PATH = DATA_DIR / "bd_fsq_food.parquet"
FSQ_NOTICE_PATH = DATA_DIR / "fsq_NOTICE.txt"
# The Apache-2.0 NOTICE file the dataset ships at its root.
NOTICE_NAME = "NOTICE.txt"
# A row whose date_refreshed is older than this is quarantined until confirmed (ADR-F06).
STALE_AFTER_YEARS = 3
FSQ_STALE = "fsq_stale"
# unresolved_flags that keep a row out (spec B-2): 'closed' is logged as closed, others as flagged.
CLOSED_FLAG = "closed"
FLAGS = frozenset({"doesnt_exist", "privatevenue", "duplicate", "delete", "inappropriate"})
UNMAPPED_REPORT_SIZE = 50
COLUMNS = (
    "fsq_place_id",
    "name",
    "latitude",
    "longitude",
    "address",
    "locality",
    "country",
    "date_refreshed",
    "date_closed",
    "tel",
    "website",
    "facebook_id",
    "instagram",
    "fsq_category_labels",
    "unresolved_flags",
)
_RELEASE_IN_PATH = re.compile(r"dt=(\d{4}-\d{2}-\d{2})")


@dataclass(frozen=True)
class FoursquareInput:
    path: Path
    # The dt= release, for the run notes.
    release: str | None
    # The release's NOTICE text, served by GET /api/v1/food/licenses; None when it was not read.
    notice: str | None = None


@dataclass(frozen=True)
class FoursquareRead:
    candidates: list[Candidate]
    # "Dining and Drinking" labels that foursquare_category_map does not cover, most frequent first.
    unmapped: list[dict[str, Any]]


def locate_foursquare(env: Mapping[str, str]) -> FoursquareInput | None:
    """Where this run reads Foursquare from: `FOOD_FSQ_PARQUET` (with a NOTICE.txt beside it, if
    any), else a download with `HF_TOKEN`, else nowhere (the run leaves Foursquare rows alone)."""
    local = env.get("FOOD_FSQ_PARQUET")
    if local:
        path = Path(local)
        found = _RELEASE_IN_PATH.findall(path.as_posix())
        release = env.get("FOOD_FSQ_RELEASE") or (found[-1] if found else FSQ_RELEASE)
        folder = path if path.is_dir() else path.parent
        notice = next(
            (
                p.read_text(encoding="utf-8")
                for p in (folder / NOTICE_NAME, folder.parent / NOTICE_NAME)
                if p.is_file()
            ),
            None,
        )
        return FoursquareInput(path, release, notice)
    token = env.get("HF_TOKEN")
    if token:
        return download_foursquare(token, env.get("FOOD_FSQ_RELEASE") or FSQ_RELEASE)
    return None


def download_foursquare(token: str, release: str, *, use_cache: bool = True) -> FoursquareInput:
    """Streams each places parquet file of the release, keeps the Bangladesh rows, and caches them
    with the dataset's NOTICE.txt."""
    headers = {"Authorization": f"Bearer {token}"}
    with httpx.Client(headers=headers, timeout=120, follow_redirects=True) as client:
        notice_response = client.get(f"{HF_DATASET}/resolve/main/{NOTICE_NAME}")
        notice_response.raise_for_status()
        FSQ_NOTICE_PATH.parent.mkdir(parents=True, exist_ok=True)
        FSQ_NOTICE_PATH.write_text(notice_response.text, encoding="utf-8")
        if not (use_cache and FSQ_CACHE_PATH.exists()):
            folder = f"release/dt={release}/places/parquet"
            listing = client.get(f"{HF_TREE_API}/{folder}")
            listing.raise_for_status()
            files = sorted(e["path"] for e in listing.json() if e["path"].endswith(".parquet"))
            if not files:
                raise RuntimeError(f"Foursquare release {release} has no places files")
            tables: list[pa.Table] = []
            raw = FSQ_CACHE_PATH.with_suffix(".part")
            for name in files:
                with client.stream("GET", f"{HF_DATASET}/resolve/main/{name}") as response:
                    response.raise_for_status()
                    with raw.open("wb") as out:
                        for chunk in response.iter_bytes():
                            out.write(chunk)
                tables.append(_bangladesh(raw))
                log.info("foursquare: read %s", name)
            raw.unlink(missing_ok=True)
            pq.write_table(pa.concat_tables(tables), FSQ_CACHE_PATH)
    return FoursquareInput(FSQ_CACHE_PATH, release, FSQ_NOTICE_PATH.read_text(encoding="utf-8"))


def _bangladesh(path: Path) -> pa.Table:
    schema = pq.read_schema(path)
    columns = [c for c in (*COLUMNS, "geom") if c in schema.names]
    return pq.read_table(path, columns=columns, filters=[("country", "=", "BD")])


def _as_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def _years_before(day: date, years: int) -> date:
    try:
        return day.replace(year=day.year - years)
    except ValueError:  # 29 February
        return day.replace(year=day.year - years, day=28)


def _links(row: dict[str, Any]) -> list[str]:
    links = [row["website"]] if row.get("website") else []
    if row.get("facebook_id"):
        links.append(f"https://www.facebook.com/{row['facebook_id']}")
    if row.get("instagram"):
        links.append(f"https://www.instagram.com/{row['instagram']}")
    return links


def read_candidates(path: Path, cmap: dict[str, Any], today: date) -> FoursquareRead:
    """The Bangladesh food rows: closed and flagged rows are rejects, stale rows (date_refreshed
    more than 3 years before `today`) and home kitchens are quarantined (ADR-F06)."""
    stale_before = _years_before(today, STALE_AFTER_YEARS)
    candidates: list[Candidate] = []
    unmapped: Counter[str] = Counter()
    for row in _bangladesh(path).to_pylist():
        labels = list(row.get("fsq_category_labels") or [])
        category, cuisines = classify_foursquare_row(labels, row.get("name"), cmap)
        if not category:
            for label in labels:
                if label.startswith(FOURSQUARE_FOOD_ROOT):
                    unmapped[label] += 1
            continue
        if row.get("latitude") is None or row.get("longitude") is None:
            continue
        name_en, name_bn = resolve_bilingual_names(row.get("name"), None, None)
        flags = set(row.get("unresolved_flags") or [])
        refreshed = _as_date(row.get("date_refreshed"))
        reject_reason: str | None = None
        quarantine: list[str] = []
        if not name_en and not name_bn:
            reject_reason = "no_name"
        elif _as_date(row.get("date_closed")) is not None or CLOSED_FLAG in flags:
            reject_reason = "closed"
        elif flags & FLAGS:
            reject_reason = "flagged"
        else:
            if refreshed is None or refreshed < stale_before:
                quarantine.append(FSQ_STALE)
            if is_home_kitchen([name_en, name_bn], _links(row), row.get("address"), cmap):
                quarantine.append(HOME_KITCHEN)
        phone = phone_e164(row.get("tel"))
        tags = {
            "addr:full": ", ".join(filter(None, [row.get("address"), row.get("locality")])) or None,
            "addr:country": row.get("country"),
            "phone": phone.e164 if phone else row.get("tel"),
            "website": row.get("website"),
            "contact:facebook": row.get("facebook_id"),
            "contact:instagram": row.get("instagram"),
            "fsq_category_labels": labels,
            "fsq_date_refreshed": refreshed.isoformat() if refreshed else None,
        }
        candidates.append(
            Candidate(
                source="foursquare",
                source_id=str(row["fsq_place_id"]),
                name_en=name_en,
                name_bn=name_bn,
                category=category,
                cuisines=cuisines,
                tags={k: v for k, v in tags.items() if v not in (None, "", [])},
                source_license=FSQ_LICENSE,
                source_confidence=None,
                lng=round(float(row["longitude"]), 6),
                lat=round(float(row["latitude"]), 6),
                reject_reason=reject_reason,
                quarantine_reasons=tuple(quarantine),
            )
        )
    report = [
        {"label": label, "count": count}
        for label, count in sorted(unmapped.items(), key=lambda item: (-item[1], item[0]))
    ]
    return FoursquareRead(candidates, report[:UNMAPPED_REPORT_SIZE])
