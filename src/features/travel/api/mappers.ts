import type {
  TravelPinFeature,
  TravelPinsFeatureCollection,
} from "../types";
import type { ImgproxySigner } from "./imgproxy";
import type { TravelPinRow, TravelPinsRepoResult } from "./repository";
import type { ParsedTravelPinsQuery } from "./validation";

const ATTRIBUTION_TEXT = "© OpenStreetMap contributors, Overture Maps Foundation";

function mapPinToFeature(
  row: TravelPinRow,
  signer: ImgproxySigner,
): TravelPinFeature {
  return {
    type: "Feature",
    id: row.id,
    geometry: {
      type: "Point",
      coordinates: [row.lng, row.lat],
    },
    properties: {
      id: row.id,
      pin_type: "travel_poi",
      district_id: row.district_id,
      upazila_id: row.upazila_id,
      name_en: row.name_en,
      name_bn: row.name_bn,
      category: row.category,
      has_video: row.has_video,
      thumbnail_url:
        row.thumbnail_s3_key === null ? null : signer.sign(row.thumbnail_s3_key, 320),
      source: row.source,
      view_count: row.view_count,
      rating: row.rating,
    },
  };
}

/** Maps persisted/repository Travel pin rows into the strict v0.1 GeoJSON contract payload. */
export function mapPinsToFeatureCollection(
  result: TravelPinsRepoResult,
  query: ParsedTravelPinsQuery,
  signer: ImgproxySigner,
): TravelPinsFeatureCollection {
  const features = result.rows.map((row) => mapPinToFeature(row, signer));
  return {
    type: "FeatureCollection",
    metadata: {
      overlay: "travel",
      district_id:
        query.scope.kind === "district" ? query.scope.districtId : null,
      total_count: features.length,
      truncated: result.truncated,
      dataset_version: result.dataset_version,
      attribution_text: ATTRIBUTION_TEXT,
    },
    features,
  };
}
