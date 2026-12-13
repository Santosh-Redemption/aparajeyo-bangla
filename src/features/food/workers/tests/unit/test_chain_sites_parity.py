"""v0.6 B-6: the API credits each chain the importer reads by name and official website
(api/attribution.ts CHAIN_SITES, "Branch data: <Chain> website"). A new adapter needs its credit."""

import re
from pathlib import Path

from food_poi_import.chains import ADAPTERS

ATTRIBUTION_TS = Path(__file__).resolve().parents[3] / "api" / "attribution.ts"
_BLOCK = re.compile(r"const CHAIN_SITES[^=]*=\s*\{(.*?)\n\};", re.S)
_ENTRY = re.compile(r'(\w+): \{ name: "([^"]+)", url: "([^"]+)" \}')


def test_every_chain_adapter_is_credited_by_the_api_with_its_name_and_website():
    block = _BLOCK.findall(ATTRIBUTION_TS.read_text(encoding="utf-8"))
    assert len(block) == 1
    credited = {feed: (name, url) for feed, name, url in _ENTRY.findall(block[0])}

    assert credited == {a.feed: (a.chain_name, a.website) for a in ADAPTERS}
