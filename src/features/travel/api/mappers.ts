import type {
  OsmAttribution,
  PlaceSource,
  TravelPhoto,
  TravelPinDetail,
  TravelPinFeature,
  TravelPinsFeatureCollection,
  TravelVideo,
} from "../types";
import { formatDhakaIso } from "./clock";
import type { GeoDirectory } from "./geo";
import type { ImgproxySigner } from "./imgproxy";
import type {
  TravelPhotoRecord,
  TravelPinDetailRow,
  TravelPinRow,
  TravelPinsRepoResult,
  TravelVideoRecord,
} from "./repository";
import type { ParsedTravelPinsQuery } from "./validation";

const ATTRIBUTION_TEXT = "© OpenStreetMap contributors, Overture Maps Foundation";

function toDhakaIso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return formatDhakaIso(date);
}

function buildOsmAttribution(source: PlaceSource): OsmAttribution {
  if (source === "osm") {
    return {
      text: "© OpenStreetMap contributors",
      url: "https://www.openstreetmap.org/copyright",
      license: "ODbL-1.0",
    };
  }
  return {
    text: "© Overture Maps Foundation",
    url: "https://overturemaps.org/",
    license: "CDLA-Permissive-2.0",
  };
}

function mapPhotoToDto(
  photo: TravelPhotoRecord,
  signer: ImgproxySigner,
): TravelPhoto {
  const pair = signer.signPhotoPair(photo.s3_key);
  return {
    thumb_url: pair.thumb_url,
    url: pair.url,
    width: photo.width,
    height: photo.height,
    source: photo.source,
    credit: {
      author: photo.author,
      license: photo.license,
      license_url: photo.license_url,
      source_page_url: photo.source_page_url,
    },
  };
}

function mapVideoToDto(video: TravelVideoRecord): TravelVideo {
  return {
    video_id: video.video_id,
    title: video.title,
    channel_id: video.channel_id,
    channel_title: video.channel_title,
    published_at: toDhakaIso(video.published_at),
    duration_seconds: video.duration_seconds,
    start_seconds: video.start_seconds,
  };
}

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
      rating: row.review_count <= 0 ? null : row.rating,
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

/** Maps a hydrated TravelPinDetailRow into the strict v0.1 `TravelPinDetail` contract DTO. */
export function mapDetailRowToDto(
  row: TravelPinDetailRow,
  geo: GeoDirectory,
  signer: ImgproxySigner,
): TravelPinDetail {
  const district = geo.getDistrict(row.district_id);
  if (district === undefined) {
    throw new Error(`Unknown district_id ${row.district_id} for travel place ${row.id}`);
  }
  const upazila =
    row.upazila_id === null ? undefined : geo.getUpazila(row.upazila_id);
  if (row.upazila_id !== null && upazila === undefined) {
    throw new Error(`Unknown upazila_id ${row.upazila_id} for travel place ${row.id}`);
  }

  const photos = row.photos.map((photo) => mapPhotoToDto(photo, signer));
  const videos = row.videos.map(mapVideoToDto);
  const youtubeVideoIds = videos.map((video) => video.video_id);

  const hasApprovedReviews = row.review_count > 0 && row.rating !== null;
  const roundedRating = hasApprovedReviews
    ? Math.round((row.rating ?? 0) * 10) / 10
    : null;

  return {
    id: row.id,
    pin_type: "travel_poi",
    district_id: row.district_id,
    district_name_en: district.name_en,
    district_name_bn: district.name_bn,
    upazila_id: row.upazila_id,
    upazila_name_en: upazila?.name_en ?? null,
    upazila_name_bn: upazila?.name_bn ?? null,
    coordinates: [row.lng, row.lat],
    name_en: row.name_en,
    name_bn: row.name_bn,
    category: row.category,
    best_seasons: [...row.best_seasons],
    description_en: row.description_en,
    description_bn: row.description_bn,
    address_en: row.address_en,
    address_bn: row.address_bn,
    opening_hours: row.opening_hours,
    entry_fee_note: row.entry_fee_note,
    phone: row.phone,
    website: row.website,
    photos,
    youtube_video_ids: youtubeVideoIds,
    videos,
    source: row.source,
    source_id: row.source_id,
    osm_attribution: buildOsmAttribution(row.source),
    rating: roundedRating,
    review_count: hasApprovedReviews ? row.review_count : null,
    view_count: row.view_count,
    updated_at: toDhakaIso(row.updated_at),
  };
}
