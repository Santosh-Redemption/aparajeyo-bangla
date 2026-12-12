import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ApiErrorResponseSchema,
  DhakaTimestampSchema,
  DistrictIdSchema,
  LngLatSchema,
  SignedImgproxyUrlSchema,
  TravelPinDetailSchema,
  TravelPinFeatureSchema,
  TravelPinPropertiesSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchEchoSchema,
  TravelSearchItemSchema,
  TravelSearchResponseSchema,
  UpazilaIdSchema,
  UuidV4Schema,
} from "../../../contract/schemas";

const VALID_ID = "7a7e1001-0000-4000-8000-000000000001";
const OTHER_ID = "7a7e1001-0000-4000-8000-000000000002";
const IMGPROXY_THUMB =
  "https://img.aparajeyo.com/sig1/rs:fit:320:0/plain/s3://travel-media/photos/travel/a.webp";
const IMGPROXY_FULL =
  "https://img.aparajeyo.com/sig2/rs:fit:1280:0/plain/s3://travel-media/photos/travel/a.webp";

// Construct forbidden host test inputs dynamically so compliance-grep stays strict.
const FORBIDDEN_WIKIMEDIA_HOTLINK = [
  "https://",
  "upload",
  ".wikimedia.org/wikipedia/commons/a/a9/Example.jpg",
].join("");
const FORBIDDEN_GMAPS_API = ["https://", "maps", ".googleapis.com/maps/api/place/photo"].join("");
const FORBIDDEN_GPLACES_API = ["https://", "places", ".googleapis.com/v1/places"].join("");
const FORBIDDEN_GMAPS_WEB = ["https://", "maps", ".google.com/maps?q=dhaka"].join("");

function makeValidPinProperties() {
  return {
    id: VALID_ID,
    pin_type: "travel_poi" as const,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical" as const,
    has_video: true,
    thumbnail_url: IMGPROXY_THUMB,
    source: "osm" as const,
    view_count: 100,
    rating: null as number | null,
  };
}

function makeValidDetail() {
  return {
    id: VALID_ID,
    pin_type: "travel_poi" as const,
    district_id: "BD3026",
    district_name_en: "Dhaka",
    district_name_bn: "ঢাকা",
    upazila_id: "BD30262000",
    upazila_name_en: "Dhaka South City Corporation",
    upazila_name_bn: "ঢাকা দক্ষিণ সিটি কর্পোরেশন",
    coordinates: [90.3882, 23.7189] as [number, number],
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical" as const,
    best_seasons: ["winter" as const],
    description_en: "Historic fort",
    description_bn: "ঐতিহাসিক দুর্গ",
    address_en: "Old Dhaka",
    address_bn: "পুরান ঢাকা",
    opening_hours: "Tu-Sa 09:00-17:00",
    entry_fee_note: "BDT 30",
    phone: "+88029673018",
    website: "https://archaeology.gov.bd/",
    photos: [
      {
        thumb_url: IMGPROXY_THUMB,
        url: IMGPROXY_FULL,
        width: 1600,
        height: 1067,
        source: "wikimedia" as const,
        credit: {
          author: "Example Author",
          license: "CC BY-SA 4.0",
          license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
          source_page_url: "https://commons.wikimedia.org/wiki/File:Example.jpg",
        },
      },
    ],
    youtube_video_ids: ["9bZkp7q19f0"],
    videos: [
      {
        video_id: "9bZkp7q19f0",
        title: "Lalbagh Fort Walk",
        channel_id: "UC_EXAMPLE_TRVL_VLOG_001",
        channel_title: "Bengal Trails",
        published_at: "2026-11-05T18:00:00+06:00",
        duration_seconds: 600,
        start_seconds: 120,
      },
    ],
    source: "osm" as const,
    source_id: "way/482910001",
    osm_attribution: {
      text: "© OpenStreetMap contributors",
      url: "https://www.openstreetmap.org/copyright",
      license: "ODbL-1.0",
    },
    rating: null as number | null,
    review_count: null as number | null,
    view_count: 100,
    updated_at: "2026-12-01T12:00:00+06:00",
  };
}

describe("primitive schema invariants", () => {
  it("LngLatSchema accepts Bangladesh bounds and rejects out-of-bounds", () => {
    assert.equal(LngLatSchema.safeParse([90.3882, 23.7189]).success, true);
    assert.equal(LngLatSchema.safeParse([87.5, 20.0]).success, true);
    assert.equal(LngLatSchema.safeParse([93.5, 27.0]).success, true);

    assert.equal(LngLatSchema.safeParse([87.49, 23.7]).success, false);
    assert.equal(LngLatSchema.safeParse([93.51, 23.7]).success, false);
    assert.equal(LngLatSchema.safeParse([90.3, 19.99]).success, false);
    assert.equal(LngLatSchema.safeParse([90.3, 27.01]).success, false);
  });

  it("UuidV4Schema accepts v4 UUIDs and rejects v1 / malformed IDs", () => {
    assert.equal(UuidV4Schema.safeParse(VALID_ID).success, true);
    assert.equal(UuidV4Schema.safeParse("7a7e1001-0000-1000-8000-000000000001").success, false);
    assert.equal(UuidV4Schema.safeParse("not-a-uuid").success, false);
  });

  it("DistrictIdSchema and UpazilaIdSchema enforce HDX P-code lengths", () => {
    assert.equal(DistrictIdSchema.safeParse("BD3026").success, true);
    assert.equal(DistrictIdSchema.safeParse("BD302").success, false);
    assert.equal(DistrictIdSchema.safeParse("BD30260").success, false);
    assert.equal(DistrictIdSchema.safeParse("bd3026").success, false);

    assert.equal(UpazilaIdSchema.safeParse("BD30262000").success, true);
    assert.equal(UpazilaIdSchema.safeParse("BD3026200").success, false);
    assert.equal(UpazilaIdSchema.safeParse("BD3026").success, false);
  });

  it("DhakaTimestampSchema requires +06:00 offset and rejects UTC Z or other offsets", () => {
    assert.equal(DhakaTimestampSchema.safeParse("2026-12-01T12:00:00+06:00").success, true);
    assert.equal(DhakaTimestampSchema.safeParse("2026-12-01T12:00:00.123456+06:00").success, true);
    assert.equal(DhakaTimestampSchema.safeParse("2026-12-01T12:00:00Z").success, false);
    assert.equal(DhakaTimestampSchema.safeParse("2026-12-01T12:00:00+00:00").success, false);
    assert.equal(DhakaTimestampSchema.safeParse("2026-99-99T12:00:00+06:00").success, false);
  });

  it("SignedImgproxyUrlSchema rejects Wikimedia hotlinks and Google Maps/Places domains", () => {
    assert.equal(SignedImgproxyUrlSchema.safeParse(IMGPROXY_THUMB).success, true);
    assert.equal(
      SignedImgproxyUrlSchema.safeParse("https://commons.wikimedia.org/wiki/File:Example.jpg")
        .success,
      true,
    );
    assert.equal(SignedImgproxyUrlSchema.safeParse(FORBIDDEN_WIKIMEDIA_HOTLINK).success, false);
    assert.equal(SignedImgproxyUrlSchema.safeParse(FORBIDDEN_GMAPS_API).success, false);
    assert.equal(SignedImgproxyUrlSchema.safeParse(FORBIDDEN_GPLACES_API).success, false);
    assert.equal(SignedImgproxyUrlSchema.safeParse(FORBIDDEN_GMAPS_WEB).success, false);
    assert.equal(SignedImgproxyUrlSchema.safeParse("ftp://img.aparajeyo.com/a.webp").success, false);
  });
});

describe("TravelPinProperties, Feature, and FeatureCollection invariants", () => {
  it("bilingual name invariant: accepts single-language, rejects both null", () => {
    const base = makeValidPinProperties();
    assert.equal(TravelPinPropertiesSchema.safeParse({ ...base, name_en: null }).success, true);
    assert.equal(TravelPinPropertiesSchema.safeParse({ ...base, name_bn: null }).success, true);
    assert.equal(
      TravelPinPropertiesSchema.safeParse({ ...base, name_en: null, name_bn: null }).success,
      false,
    );
  });

  it("rejects negative or non-integer view_count and raw hotlink thumbnail_url", () => {
    const base = makeValidPinProperties();
    assert.equal(TravelPinPropertiesSchema.safeParse({ ...base, view_count: -1 }).success, false);
    assert.equal(TravelPinPropertiesSchema.safeParse({ ...base, view_count: 1.5 }).success, false);
    assert.equal(
      TravelPinPropertiesSchema.safeParse({ ...base, thumbnail_url: FORBIDDEN_WIKIMEDIA_HOTLINK })
        .success,
      false,
    );
  });

  it("TravelPinFeatureSchema requires feature.id === properties.id", () => {
    const props = makeValidPinProperties();
    assert.equal(
      TravelPinFeatureSchema.safeParse({
        type: "Feature",
        id: VALID_ID,
        geometry: { type: "Point", coordinates: [90.3882, 23.7189] },
        properties: props,
      }).success,
      true,
    );

    assert.equal(
      TravelPinFeatureSchema.safeParse({
        type: "Feature",
        id: OTHER_ID,
        geometry: { type: "Point", coordinates: [90.3882, 23.7189] },
        properties: props,
      }).success,
      false,
    );
  });

  it("TravelPinsFeatureCollectionSchema requires metadata.total_count === features.length", () => {
    const feature = {
      type: "Feature" as const,
      id: VALID_ID,
      geometry: { type: "Point" as const, coordinates: [90.3882, 23.7189] as [number, number] },
      properties: makeValidPinProperties(),
    };
    const metadata = {
      overlay: "travel" as const,
      district_id: null,
      total_count: 1,
      truncated: false,
      dataset_version: "2026-12-01",
      attribution_text: "© OpenStreetMap contributors",
    };

    assert.equal(
      TravelPinsFeatureCollectionSchema.safeParse({
        type: "FeatureCollection",
        metadata,
        features: [feature],
      }).success,
      true,
    );

    assert.equal(
      TravelPinsFeatureCollectionSchema.safeParse({
        type: "FeatureCollection",
        metadata: { ...metadata, total_count: 2 },
        features: [feature],
      }).success,
      false,
    );
  });
});

describe("TravelPinDetailSchema invariants", () => {
  it("accepts valid detail and valid non-null rating/review_count pair", () => {
    const base = makeValidDetail();
    assert.equal(TravelPinDetailSchema.safeParse(base).success, true);
    assert.equal(
      TravelPinDetailSchema.safeParse({ ...base, rating: 4.5, review_count: 12 }).success,
      true,
    );
  });

  it("rejects review_count: 0 and mismatched rating / review_count nullability", () => {
    const base = makeValidDetail();
    assert.equal(TravelPinDetailSchema.safeParse({ ...base, review_count: 0 }).success, false);
    assert.equal(
      TravelPinDetailSchema.safeParse({ ...base, rating: 4.2, review_count: null }).success,
      false,
    );
    assert.equal(
      TravelPinDetailSchema.safeParse({ ...base, rating: null, review_count: 3 }).success,
      false,
    );
  });

  it("rejects both names null on detail", () => {
    const base = makeValidDetail();
    assert.equal(
      TravelPinDetailSchema.safeParse({ ...base, name_en: null, name_bn: null }).success,
      false,
    );
  });

  it("rejects youtube_video_ids vs videos length or order mismatch", () => {
    const base = makeValidDetail();
    assert.equal(TravelPinDetailSchema.safeParse({ ...base, youtube_video_ids: [] }).success, false);
    assert.equal(
      TravelPinDetailSchema.safeParse({ ...base, youtube_video_ids: ["aqz-KE-bpKQ"] }).success,
      false,
    );
  });

  it("rejects invalid YouTube video_id or channel_id format", () => {
    const base = makeValidDetail();
    assert.equal(
      TravelPinDetailSchema.safeParse({
        ...base,
        youtube_video_ids: ["short"],
        videos: [{ ...base.videos[0], video_id: "short" }],
      }).success,
      false,
    );
    assert.equal(
      TravelPinDetailSchema.safeParse({
        ...base,
        videos: [{ ...base.videos[0], channel_id: "XX_NOT_UC_CHANNEL_ID_001" }],
      }).success,
      false,
    );
  });
});

describe("TravelSearch and ApiErrorResponse invariants", () => {
  it('TravelSearchEchoSchema rejects sort "relevance" when q is null', () => {
    const base = {
      q: null as string | null,
      district_id: "BD6091",
      upazila_id: null,
      category: [] as const,
      season: [] as const,
      sort: "default" as const,
      limit: 10,
    };
    assert.equal(TravelSearchEchoSchema.safeParse(base).success, true);
    assert.equal(TravelSearchEchoSchema.safeParse({ ...base, sort: "relevance" }).success, false);
    assert.equal(
      TravelSearchEchoSchema.safeParse({ ...base, q: "sylhet", sort: "relevance" }).success,
      true,
    );
  });

  it("TravelSearchItemSchema enforces bilingual name invariant", () => {
    const item = {
      ...makeValidPinProperties(),
      coordinates: [90.3882, 23.7189] as [number, number],
      best_seasons: ["winter" as const],
      score: 0.9,
    };
    assert.equal(TravelSearchItemSchema.safeParse(item).success, true);
    assert.equal(
      TravelSearchItemSchema.safeParse({ ...item, name_en: null, name_bn: null }).success,
      false,
    );
  });

  it("TravelSearchResponseSchema rejects total_count mismatch and items > limit", () => {
    const item = {
      ...makeValidPinProperties(),
      coordinates: [90.3882, 23.7189] as [number, number],
      best_seasons: ["winter" as const],
      score: 0.9,
    };
    const response = {
      query: {
        q: "fort",
        district_id: null,
        upazila_id: null,
        category: [],
        season: [],
        sort: "relevance" as const,
        limit: 1,
      },
      total_count: 1,
      truncated: false,
      dataset_version: "2026-12-01",
      attribution_text: "© OpenStreetMap contributors",
      items: [item],
    };

    assert.equal(TravelSearchResponseSchema.safeParse(response).success, true);
    assert.equal(
      TravelSearchResponseSchema.safeParse({ ...response, total_count: 2 }).success,
      false,
    );
    assert.equal(
      TravelSearchResponseSchema.safeParse({
        ...response,
        total_count: 2,
        items: [item, item],
      }).success,
      false,
    );
  });

  it("ApiErrorResponseSchema accepts closed server codes and rejects client-only code", () => {
    assert.equal(
      ApiErrorResponseSchema.safeParse({
        error: { code: "TRAVEL_PLACE_NOT_FOUND", message: "Place not found" },
      }).success,
      true,
    );

    assert.equal(
      ApiErrorResponseSchema.safeParse({
        error: { code: "UPSTREAM_UNAVAILABLE", message: "Client-only code" },
      }).success,
      false,
    );
  });
});
