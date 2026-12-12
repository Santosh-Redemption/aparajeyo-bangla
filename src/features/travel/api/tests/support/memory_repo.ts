import {
  resolvePinCap,
  sortTravelPinRows,
  type TravelPinRow,
  type TravelPinsRepoResult,
  type TravelRepository,
} from "../../repository";
import type { ParsedTravelPinsQuery } from "../../validation";

/**
 * In-memory TravelRepository for Phase 1 unit/HTTP tests.
 * Never imported by production API wiring.
 */
export function createInMemoryTravelRepository(
  rows: readonly TravelPinRow[],
  datasetVersion: string = "2026-12-01",
): TravelRepository {
  return {
    async getDatasetVersion(): Promise<string> {
      return datasetVersion;
    },

    async listPins(query: ParsedTravelPinsQuery): Promise<TravelPinsRepoResult> {
      const filtered = rows.filter((row) => {
        if (!row.is_active || row.is_hidden) return false;

        if (query.scope.kind === "national") {
          if (!row.is_featured && !row.has_video) return false;
        } else if (query.scope.kind === "district") {
          if (row.district_id !== query.scope.districtId) return false;
        } else {
          const { snapped } = query.scope;
          if (
            row.lng < snapped.minLng ||
            row.lng > snapped.maxLng ||
            row.lat < snapped.minLat ||
            row.lat > snapped.maxLat
          ) {
            return false;
          }
        }

        if (
          query.categories.length > 0 &&
          !query.categories.includes(row.category)
        ) {
          return false;
        }

        if (
          query.seasons.length > 0 &&
          !query.seasons.some((season) => row.best_seasons.includes(season))
        ) {
          return false;
        }

        if (query.hasVideo === true && !row.has_video) {
          return false;
        }

        return true;
      });

      const sorted = sortTravelPinRows(filtered, query.sort, query.scope.kind);
      const cap = resolvePinCap(query);
      const truncated = sorted.length > cap;

      return {
        rows: sorted.slice(0, cap),
        truncated,
        dataset_version: datasetVersion,
      };
    },
  };
}
