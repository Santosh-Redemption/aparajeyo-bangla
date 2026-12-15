"""OpenStreetMap Overpass parser and HTTP client for Travel POIs."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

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

DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter"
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


def fetch_overpass_pois(
    *,
    endpoint: str = DEFAULT_OVERPASS_URL,
    bbox: tuple[float, float, float, float] = BANGLADESH_BBOX,
    timeout: float = 120.0,
) -> list[dict[str, Any]]:
    """Fetch Overpass JSON elements for Bangladesh travel POIs over HTTPS."""
    query = build_overpass_query(bbox)
    with httpx.Client(timeout=timeout, headers={"User-Agent": USER_AGENT}) as client:
        response = client.post(endpoint, data={"data": query})
        response.raise_for_status()
        payload = response.json()
    elements = payload.get("elements")
    if not isinstance(elements, list):
        raise ValueError("Overpass response missing 'elements' list")
    return [dict(el) for el in elements if isinstance(el, Mapping)]
