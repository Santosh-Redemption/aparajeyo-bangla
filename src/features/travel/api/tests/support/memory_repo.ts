import { matchCategorySynonyms } from "../../category_synonyms";
import {
  resolvePinCap,
  sortTravelPinRows,
  sortTravelSearchRows,
  type RecordViewInput,
  type TravelPinDetailRow,
  type TravelPinRow,
  type TravelPinsRepoResult,
  type TravelRepository,
  type TravelSearchRepoResult,
  type TravelSearchRow,
} from "../../repository";
import { normalizeSearchText, wordSimilarity } from "../../search_text";
import type {
  ParsedTravelPinsQuery,
  ParsedTravelSearchQuery,
} from "../../validation";

const DEFAULT_WORD_SIMILARITY_THRESHOLD = 0.3;

export interface MemoryTravelRepositoryOptions {
  readonly wordSimilarityThreshold?: number;
}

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
  options: MemoryTravelRepositoryOptions = {},
): TravelRepository {
  const storedRows: StoredRow[] = rows.map(toStoredRow);
  const recordedViews = new Set<string>();
  const similarityThreshold =
    options.wordSimilarityThreshold ?? DEFAULT_WORD_SIMILARITY_THRESHOLD;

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
          // National scope serves all active non-hidden travel POIs, ordered by featured/video first.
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

        if (
          query.hasVideo !== undefined &&
          row.has_video !== query.hasVideo
        ) {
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

    async searchPlaces(
      query: ParsedTravelSearchQuery,
    ): Promise<TravelSearchRepoResult> {
      const matchedSynonyms =
        query.q !== null ? matchCategorySynonyms(query.q) : [];
      const matched: TravelSearchRow[] = [];

      for (const row of storedRows) {
        if (!isVisibleTravelRow(row)) continue;
        if (query.districtId !== null && row.district_id !== query.districtId) {
          continue;
        }
        if (query.upazilaId !== null && row.upazila_id !== query.upazilaId) {
          continue;
        }
        if (
          query.categories.length > 0 &&
          !query.categories.includes(row.category)
        ) {
          continue;
        }
        if (
          query.seasons.length > 0 &&
          !query.seasons.some((season) => row.best_seasons.includes(season))
        ) {
          continue;
        }

        if (query.q === null) {
          matched.push({ ...row, score: null });
          continue;
        }

        const categoryHit = matchedSynonyms.includes(row.category);
        const normTarget =
          row.name_norm !== undefined ? (row.name_norm ?? "") : (row.name_bn ?? "");
        const romanTarget =
          row.name_roman !== undefined ? (row.name_roman ?? "") : (row.name_en ?? "");

        const normSim =
          normTarget !== ""
            ? wordSimilarity(query.q, normalizeSearchText(normTarget))
            : 0;
        const romanSim =
          romanTarget !== ""
            ? wordSimilarity(query.q, normalizeSearchText(romanTarget))
            : 0;
        const maxSim = Math.max(normSim, romanSim);

        if (!categoryHit && maxSim < similarityThreshold) {
          continue;
        }

        const score = categoryHit ? 1 : Math.min(1, Math.max(0, maxSim));
        matched.push({ ...row, score });
      }

      const sorted = sortTravelSearchRows(matched, query.sort);
      const truncated = sorted.length > query.limit;

      return {
        rows: sorted.slice(0, query.limit),
        truncated,
        dataset_version: datasetVersion,
      };
    },
  };
}
