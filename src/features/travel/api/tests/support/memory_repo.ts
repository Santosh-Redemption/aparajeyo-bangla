import {
  resolvePinCap,
  sortTravelPinRows,
  type RecordViewInput,
  type TravelPinDetailRow,
  type TravelPinRow,
  type TravelPinsRepoResult,
  type TravelRepository,
} from "../../repository";
import type { ParsedTravelPinsQuery } from "../../validation";

type StoredRow = Omit<TravelPinDetailRow, "view_count"> & { view_count: number };

const DEFAULT_UPDATED_AT = "2026-12-01T14:30:00+06:00";

function isVisibleTravelRow(row: StoredRow): boolean {
  const isTravel = row.overlay_type === undefined || row.overlay_type === "travel";
  const isNotMerged = row.merged_into_id === undefined || row.merged_into_id === null;
  return isTravel && row.is_active && !row.is_hidden && isNotMerged;
}

function toStoredRow(row: TravelPinRow | TravelPinDetailRow): StoredRow {
  const detailDefaults: Omit<TravelPinDetailRow, keyof TravelPinRow> = {
    source_id: `node/${row.id.slice(-12)}`,
    description_en: null,
    description_bn: null,
    address_en: null,
    address_bn: null,
    opening_hours: null,
    entry_fee_note: null,
    phone: null,
    website: null,
    photos: [],
    videos: [],
    updated_at: DEFAULT_UPDATED_AT,
  };
  return {
    ...detailDefaults,
    ...row,
    id: row.id.toLowerCase(),
    best_seasons: [...row.best_seasons],
  };
}

/**
 * In-memory TravelRepository for Phase 1 unit/HTTP tests.
 * Never imported by production API wiring.
 */
export function createInMemoryTravelRepository(
  rows: readonly (TravelPinRow | TravelPinDetailRow)[],
  datasetVersion: string = "2026-12-01",
): TravelRepository {
  const storedRows: StoredRow[] = rows.map(toStoredRow);
  const recordedViews = new Set<string>();

  return {
    async getDatasetVersion(): Promise<string> {
      return datasetVersion;
    },

    async getPinDetail(id: string): Promise<TravelPinDetailRow | null> {
      const normalizedId = id.toLowerCase();
      const found = storedRows.find((row) => row.id === normalizedId);
      if (found === undefined || !isVisibleTravelRow(found)) {
        return null;
      }
      return {
        ...found,
        best_seasons: [...found.best_seasons],
        photos: [...found.photos],
        videos: [...found.videos],
      };
    },

    async recordView(input: RecordViewInput): Promise<void> {
      const normalizedId = input.placeId.toLowerCase();
      const found = storedRows.find((row) => row.id === normalizedId);
      if (found === undefined || !isVisibleTravelRow(found)) {
        return;
      }
      const dedupeKey = `${normalizedId}:${input.visitorHash}:${input.hourBucket}`;
      if (recordedViews.has(dedupeKey)) {
        return;
      }
      recordedViews.add(dedupeKey);
      found.view_count += 1;
    },

    async listPins(query: ParsedTravelPinsQuery): Promise<TravelPinsRepoResult> {
      const filtered = storedRows.filter((row) => {
        if (!isVisibleTravelRow(row)) return false;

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
