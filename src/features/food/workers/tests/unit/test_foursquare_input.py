"""v0.6 B-4: where the importer reads Foursquare OS Places from. The token only ever comes from the
environment, and nothing is read when neither input is set."""

from pathlib import Path

from food_poi_import.foursquare_ingest import FSQ_RELEASE, FoursquareInput, locate_foursquare


def test_a_local_release_is_read_with_the_notice_shipped_beside_it(tmp_path: Path):
    release = tmp_path / "release" / "dt=2026-11-17"
    places = release / "places" / "parquet"
    places.mkdir(parents=True)
    (release / "places" / "NOTICE.txt").write_text("Foursquare notice\n", encoding="utf-8")

    found = locate_foursquare({"FOOD_FSQ_PARQUET": str(places)})

    assert found == FoursquareInput(places, "2026-11-17", "Foursquare notice\n")


def test_a_local_file_without_a_notice_has_none_and_the_pinned_release(tmp_path: Path):
    path = tmp_path / "bd.parquet"

    assert locate_foursquare({"FOOD_FSQ_PARQUET": str(path)}) == FoursquareInput(
        path, FSQ_RELEASE, None
    )
    assert FSQ_RELEASE == "2026-11-17"


def test_without_a_path_or_a_token_foursquare_is_skipped():
    assert locate_foursquare({}) is None
