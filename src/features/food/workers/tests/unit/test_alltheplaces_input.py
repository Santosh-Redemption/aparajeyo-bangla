"""v0.6 B-5: the AllThePlaces input and the audited spider allowlist (ADR-F07, ADR-F08)."""

from pathlib import Path

import pytest

from food_poi_import.alltheplaces_ingest import (
    ALLOWLIST_PATH,
    AllowlistError,
    AllThePlacesInput,
    load_allowlist,
    locate_alltheplaces,
)


def test_the_committed_allowlist_is_empty_until_a_spider_is_audited():
    assert load_allowlist(ALLOWLIST_PATH) == frozenset()


def test_an_allowlist_entry_needs_who_when_and_the_evidence(tmp_path: Path):
    audited = tmp_path / "audited.yaml"
    audited.write_text(
        "spiders:\n  - spider: well_food_bd\n    audited_by: food team\n"
        "    audited_on: 2026-12-13\n    evidence: https://example.test/api/stores\n",
        encoding="utf-8",
    )
    unaudited = tmp_path / "unaudited.yaml"
    unaudited.write_text(
        "spiders:\n  - spider: kfc_bd\n    audited_by: someone\n", encoding="utf-8"
    )

    assert load_allowlist(audited) == frozenset({"well_food_bd"})
    with pytest.raises(AllowlistError, match="audited_on, evidence"):
        load_allowlist(unaudited)


def test_a_local_run_output_is_read_with_its_run_id(tmp_path: Path):
    output = tmp_path / "output"
    output.mkdir()

    found = locate_alltheplaces(
        {"FOOD_ATP_DIR": str(output), "FOOD_ATP_RUN_ID": "2026-11-29-13-32-27"},
        feeds_dir=tmp_path / "feeds",
    )

    assert found == AllThePlacesInput(
        output, "2026-11-29-13-32-27", tmp_path / "feeds", frozenset()
    )


def test_without_a_folder_or_an_opt_in_download_alltheplaces_is_skipped(tmp_path: Path):
    assert locate_alltheplaces({}, feeds_dir=tmp_path) is None
