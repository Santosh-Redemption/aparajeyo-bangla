import type { TravelCategory, TravelSeason } from "./types";

export const TRAVEL_OVERLAY_SPEC = {
  id: "travel",
  pinType: "travel_poi",
  timeBinding: "none",
  defaultDevPort: 8004,
  accentLight: "#7c3aed",
  accentDark: "#a78bfa",
  icon: "compass",
} as const;

export interface TravelLocalizedLabel {
  readonly en: string;
  readonly bn: string;
}

/** Bilingual EN/BN labels for all 10 closed `TravelCategory` values. */
export const TRAVEL_CATEGORY_LABELS: Readonly<
  Record<TravelCategory, TravelLocalizedLabel>
> = {
  beach_coast: { en: "Beach & Coast", bn: "সৈকত ও উপকূল" },
  hill_nature: { en: "Hills & Nature", bn: "পাহাড় ও প্রকৃতি" },
  heritage_historical: {
    en: "Heritage & Historical",
    bn: "ঐতিহ্য ও ইতিহাস",
  },
  forest_wildlife: { en: "Forest & Wildlife", bn: "বন ও বন্যপ্রাণী" },
  river_haor: { en: "Rivers & Haor", bn: "নদী ও হাওর" },
  island: { en: "Islands", bn: "দ্বীপ" },
  religious_cultural: {
    en: "Religious & Cultural",
    bn: "ধর্মীয় ও সাংস্কৃতিক",
  },
  park_resort: { en: "Parks & Resorts", bn: "পার্ক ও রিসোর্ট" },
  museum_landmark: {
    en: "Museums & Landmarks",
    bn: "জাদুঘর ও স্মৃতিস্তম্ভ",
  },
  other: { en: "Other", bn: "অন্যান্য" },
};

/** Bilingual EN/BN labels for all 4 closed `TravelSeason` values. */
export const TRAVEL_SEASON_LABELS: Readonly<
  Record<TravelSeason, TravelLocalizedLabel>
> = {
  winter: { en: "Winter", bn: "শীতকাল" },
  monsoon: { en: "Monsoon", bn: "বর্ষাকাল" },
  summer: { en: "Summer", bn: "গ্রীষ্মকাল" },
  year_round: { en: "Year-Round", bn: "সারা বছর" },
};

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Resolves the Travel API base URL without a trailing slash.
 * Production requires `NEXT_PUBLIC_TRAVEL_API_BASE_URL` (fail-fast on call);
 * non-production falls back to `http://localhost:8004`.
 */
export function getTravelApiBaseUrl(
  env?: Readonly<Record<string, string | undefined>>,
): string {
  const configured = (
    env !== undefined
      ? env.NEXT_PUBLIC_TRAVEL_API_BASE_URL
      : typeof process !== "undefined"
        ? process.env.NEXT_PUBLIC_TRAVEL_API_BASE_URL
        : undefined
  )?.trim();

  const nodeEnv =
    env !== undefined
      ? env.NODE_ENV
      : typeof process !== "undefined"
        ? process.env.NODE_ENV
        : undefined;

  if (!configured && nodeEnv === "production") {
    throw new Error(
      "NEXT_PUBLIC_TRAVEL_API_BASE_URL is required in production.",
    );
  }

  const base =
    configured || `http://localhost:${TRAVEL_OVERLAY_SPEC.defaultDevPort}`;
  return base.replace(/\/+$/, "");
}

/** Picks the requested language display name, falling back to the other non-null language. */
export function getTravelDisplayName(
  place: { readonly name_en: string | null; readonly name_bn: string | null },
  lang: "en" | "bn",
): string {
  if (lang === "bn") {
    return place.name_bn ?? place.name_en ?? "";
  }
  return place.name_en ?? place.name_bn ?? "";
}

/** Builds a Map deep-link URL (`/?overlay=travel` with optional `district` and `pin`). */
export function getTravelDeepLink(params?: {
  readonly districtId?: string | null;
  readonly pinId?: string | null;
}): string {
  const query = new URLSearchParams({ overlay: "travel" });
  if (params?.districtId) {
    query.set("district", params.districtId);
  }
  if (params?.pinId) {
    query.set("pin", params.pinId);
  }
  return `/?${query.toString()}`;
}

/**
 * Builds a privacy-enhanced `youtube-nocookie.com` embed URL after strictly validating
 * the 11-character YouTube video ID and optional positive `startSeconds` offset.
 */
export function getTravelYouTubeEmbedUrl(
  videoId: string,
  startSeconds?: number | null,
): string {
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    throw new Error("Invalid YouTube video ID.");
  }
  const base = `https://www.youtube-nocookie.com/embed/${videoId}`;
  if (
    startSeconds !== null &&
    startSeconds !== undefined &&
    Number.isFinite(startSeconds) &&
    startSeconds > 0
  ) {
    return `${base}?start=${Math.floor(startSeconds)}`;
  }
  return base;
}
