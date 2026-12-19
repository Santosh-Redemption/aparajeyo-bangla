"""OpenStreetMap Overpass parser and HTTP client for Travel POIs."""

from __future__ import annotations

import os
import sys
from collections.abc import Iterable, Mapping, Sequence
from typing import Any
from urllib.parse import urlparse

import httpx
import phonenumbers

from travel_poi_import.classify import (
    classify_osm_tags,
    extract_best_seasons,
    extract_entry_fee_note,
    is_in_bangladesh_bbox,
)
from travel_poi_import.models import (
    BANGLADESH_BBOX,
    RejectedPoiCandidate,
    TravelPoiCandidate,
)
from travel_shared.bangla_norm import resolve_bilingual_names

DEFAULT_OVERPASS_MIRRORS: tuple[str, ...] = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)
DEFAULT_OVERPASS_URL = DEFAULT_OVERPASS_MIRRORS[0]
USER_AGENT = "AparajeyoTravelSync/0.1 (+https://aparajeyo.com)"


def _extract_coordinates(element: Mapping[str, Any]) -> tuple[float, float] | None:
    lat = element.get("lat")
    lon = element.get("lon")
    if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
        return float(lon), float(lat)

    center = element.get("center")
    if isinstance(center, Mapping):
        clat = center.get("lat")
        clon = center.get("lon")
        if isinstance(clat, (int, float)) and isinstance(clon, (int, float)):
            return float(clon), float(clat)

    return None


def _normalize_bd_phone(raw_phone: Any) -> str | None:
    if not isinstance(raw_phone, str) or not raw_phone.strip():
        return None
    first = raw_phone.split(";")[0].split(",")[0].strip()
    try:
        parsed = phonenumbers.parse(first, "BD")
        if phonenumbers.is_possible_number(parsed):
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        return first
    return first


def _extract_travel_tags(tags: Mapping[str, Any]) -> dict[str, Any]:
    normalized: dict[str, Any] = {}
    seasons = extract_best_seasons(tags)
    if seasons:
        normalized["best_seasons"] = list(seasons)

    fee_note = extract_entry_fee_note(tags)
    if fee_note is not None:
        normalized["entry_fee_note"] = fee_note

    desc_en = tags.get("description:en") or tags.get("description")
    if isinstance(desc_en, str) and desc_en.strip():
        normalized["description:en"] = desc_en.strip()

    desc_bn = tags.get("description:bn")
    if isinstance(desc_bn, str) and desc_bn.strip():
        normalized["description:bn"] = desc_bn.strip()

    addr_en = tags.get("addr:full") or tags.get("addr:street")
    if isinstance(addr_en, str) and addr_en.strip():
        normalized["addr:full"] = addr_en.strip()

    addr_bn = tags.get("addr:full:bn")
    if isinstance(addr_bn, str) and addr_bn.strip():
        normalized["addr:full:bn"] = addr_bn.strip()

    for key in ("opening_hours", "website", "wikidata", "wikipedia", "wikimedia_commons"):
        raw = tags.get(key)
        if isinstance(raw, str) and raw.strip():
            normalized[key] = raw.strip()

    if "website" not in normalized and isinstance(tags.get("contact:website"), str):
        cw = str(tags["contact:website"]).strip()
        if cw:
            normalized["website"] = cw

    phone = _normalize_bd_phone(tags.get("phone") or tags.get("contact:phone"))
    if phone:
        normalized["phone"] = phone

    return normalized


def parse_overpass_elements(
    elements: Iterable[Mapping[str, Any]],
) -> tuple[list[TravelPoiCandidate], list[RejectedPoiCandidate]]:
    """Parse Overpass API elements into validated Travel candidates and structured rejects."""
    candidates: list[TravelPoiCandidate] = []
    rejects: list[RejectedPoiCandidate] = []

    for element in elements:
        el_type = str(element.get("type") or "").strip().lower()
        el_id = element.get("id")
        if el_type not in {"node", "way", "relation"} or el_id is None:
            continue
        source_id = f"{el_type}/{el_id}"

        coords = _extract_coordinates(element)
        if coords is None:
            rejects.append(
                RejectedPoiCandidate(
                    source="osm",
                    source_id=source_id,
                    reason="outside_bangladesh",
                    payload={"detail": "missing_coordinates"},
                )
            )
            continue

        lng, lat = coords
        if not is_in_bangladesh_bbox(lng, lat):
            rejects.append(
                RejectedPoiCandidate(
                    source="osm",
                    source_id=source_id,
                    reason="outside_bangladesh",
                    payload={"lng": lng, "lat": lat},
                )
            )
            continue

        raw_tags = element.get("tags")
        tags: Mapping[str, Any] = raw_tags if isinstance(raw_tags, Mapping) else {}
        outcome = classify_osm_tags(tags)
        if outcome.category is None:
            rejects.append(
                RejectedPoiCandidate(
                    source="osm",
                    source_id=source_id,
                    reason=outcome.reject_reason or "non_travel_category",
                    payload={"tags": dict(tags)},
                )
            )
            continue

        raw_name = tags.get("name") or tags.get("official_name") or tags.get("alt_name")
        name_en, name_bn = resolve_bilingual_names(
            str(raw_name) if raw_name is not None else None,
            str(tags["name:en"]) if tags.get("name:en") is not None else None,
            str(tags["name:bn"]) if tags.get("name:bn") is not None else None,
        )
        if not name_en and not name_bn:
            rejects.append(
                RejectedPoiCandidate(
                    source="osm",
                    source_id=source_id,
                    reason="missing_name",
                    payload={"category": outcome.category, "lng": lng, "lat": lat},
                )
            )
            continue

        candidates.append(
            TravelPoiCandidate(
                source="osm",
                source_id=source_id,
                name_en=name_en,
                name_bn=name_bn,
                category=outcome.category,
                lng=lng,
                lat=lat,
                tags=_extract_travel_tags(tags),
                source_license="ODbL-1.0",
                source_confidence=None,
            )
        )

    return candidates, rejects


def build_overpass_query(bbox: tuple[float, float, float, float] = BANGLADESH_BBOX) -> str:
    """Build Overpass QL query requesting Bangladesh travel POIs with center geometry."""
    min_lng, min_lat, max_lng, max_lat = bbox
    south_west_north_east = f"{min_lat},{min_lng},{max_lat},{max_lng}"
    tourism_re = (
        "attraction|museum|gallery|viewpoint|theme_park|resort|zoo|camp_site|"
        "picnic_site|beach_resort"
    )
    historic_re = (
        "fort|castle|palace|archaeological_site|ruins|monument|memorial|mosque|"
        "temple|church|shrine|pagoda"
    )
    return (
        f"[out:json][timeout:180][bbox:{south_west_north_east}];\n"
        "(\n"
        f'  nwr["tourism"~"^({tourism_re})$"];\n'
        f'  nwr["historic"~"^({historic_re})$"];\n'
        '  nwr["natural"~"^(beach|peak|waterfall|cave_entrance|spring)$"];\n'
        '  nwr["leisure"~"^(nature_reserve|botanical_garden|water_park|park|resort)$"];\n'
        '  nwr["place"~"^(island|islet)$"];\n'
        ");\n"
        "out center tags;"
    )


def resolve_overpass_endpoints(
    endpoint: str | None = None,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[str, ...]:
    """Resolve primary Overpass URL (--overpass-url / OVERPASS_URL) followed by fallback mirrors."""
    env_map = os.environ if env is None else env
    raw_primary = (endpoint if endpoint is not None else env_map.get("OVERPASS_URL") or "").strip()
    if not raw_primary:
        return DEFAULT_OVERPASS_MIRRORS
    parsed = urlparse(raw_primary)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("OVERPASS_URL / --overpass-url must be a valid http:// or https:// URL")
    return (raw_primary, *(mirror for mirror in DEFAULT_OVERPASS_MIRRORS if mirror != raw_primary))


def _is_retryable_status(status_code: int) -> bool:
    return status_code == 429 or 500 <= status_code <= 599


def fetch_overpass_pois(
    *,
    endpoint: str | None = None,
    endpoints: Sequence[str] | None = None,
    bbox: tuple[float, float, float, float] = BANGLADESH_BBOX,
    timeout: float = 120.0,
    env: Mapping[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Fetch Overpass JSON elements for Bangladesh travel POIs with mirror fallback."""
    targets = (
        tuple(endpoints) if endpoints is not None else resolve_overpass_endpoints(endpoint, env=env)
    )
    if not targets:
        raise ValueError("At least one Overpass endpoint is required")

    query = build_overpass_query(bbox)
    last_error: Exception | None = None

    with httpx.Client(timeout=timeout, headers={"User-Agent": USER_AGENT}) as client:
        for index, target in enumerate(targets, start=1):
            has_fallback = index < len(targets)
            try:
                response = client.post(target, data={"data": query})
            except httpx.RequestError as exc:
                last_error = exc
                suffix = "falling back to next mirror" if has_fallback else "no mirrors left"
                print(
                    f"[travel-poi-import] Overpass request error on {target}: {exc} ({suffix})",
                    file=sys.stderr,
                )
                continue

            if _is_retryable_status(response.status_code):
                last_error = httpx.HTTPStatusError(
                    f"Overpass HTTP {response.status_code}",
                    request=response.request,
                    response=response,
                )
                suffix = "falling back to next mirror" if has_fallback else "no mirrors left"
                print(
                    f"[travel-poi-import] Overpass HTTP {response.status_code} on {target} "
                    f"({suffix})",
                    file=sys.stderr,
                )
                continue

            response.raise_for_status()

            try:
                payload = response.json()
                elements = payload.get("elements") if isinstance(payload, Mapping) else None
                if not isinstance(elements, list):
                    raise ValueError("Overpass response missing 'elements' list")
            except ValueError as exc:
                last_error = exc
                suffix = "falling back to next mirror" if has_fallback else "no mirrors left"
                print(
                    f"[travel-poi-import] Invalid Overpass payload from {target}: {exc} ({suffix})",
                    file=sys.stderr,
                )
                continue

            return [dict(el) for el in elements if isinstance(el, Mapping)]

    if last_error is not None:
        raise last_error
    raise RuntimeError("Failed to fetch Overpass POIs from all mirrors")
