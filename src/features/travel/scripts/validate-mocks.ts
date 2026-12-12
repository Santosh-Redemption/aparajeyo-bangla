// Validates all vendored Travel contract mocks against contract/schemas.ts,
// data/geo_codes.v03.json (after SHA-256 verification), and cross-fixture parity rules.
// Run: bun run scripts/validate-mocks.ts (from src/features/travel/).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../contract/schemas";
import type {
  TravelPinDetail,
  TravelPinFeature,
  TravelPinsFeatureCollection,
  TravelSearchResponse,
} from "../types";

export interface MockViolation {
  rule: string;
  file: string;
  message: string;
}

const GeoDistrictSchema = z.object({
  id: z.string().min(1),
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
});

const GeoUpazilaSchema = z.object({
  id: z.string().min(1),
  district_id: z.string().min(1),
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
});

const GeoCodesSchema = z.object({
  districts: z.array(GeoDistrictSchema).min(1),
  upazilas: z.array(GeoUpazilaSchema).min(1),
});

export const EXPECTED_MOCK_FILES = [
  "travel_pins.geojson.json",
  "travel_pin_detail.json",
  "travel_pin_detail_minimal.json",
  "travel_search.json",
  "travel_search_empty.json",
] as const;

const DEFAULT_MOCKS_DIR = fileURLToPath(new URL("../testdata/contract_mocks", import.meta.url));
const DEFAULT_GEO_CODES_FILE = fileURLToPath(new URL("../data/geo_codes.v03.json", import.meta.url));
const DEFAULT_GEO_SHA256_FILE = fileURLToPath(
  new URL("../data/geo_codes.v03.json.sha256", import.meta.url),
);

function verifyGeoCodesSha256(
  geoCodesFile: string,
  geoSha256File: string,
): { ok: true; raw: string } | { ok: false; message: string } {
  if (!existsSync(geoCodesFile)) {
    return { ok: false, message: `missing geo_codes file: ${geoCodesFile}` };
  }
  if (!existsSync(geoSha256File)) {
    return { ok: false, message: `missing geo_codes sha256 file: ${geoSha256File}` };
  }
  const expectedLine = readFileSync(geoSha256File, "utf8").trim();
  const expectedHash = expectedLine.split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(expectedHash)) {
    return { ok: false, message: `invalid sha256 lock format in ${geoSha256File}` };
  }
  const bytes = readFileSync(geoCodesFile);
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (actualHash !== expectedHash) {
    return {
      ok: false,
      message: `geo_codes SHA-256 mismatch: expected ${expectedHash}, got ${actualHash}`,
    };
  }
  return { ok: true, raw: bytes.toString("utf8") };
}

function readJsonFile(
  filePath: string,
): { ok: true; value: unknown } | { ok: false; message: string } {
  if (!existsSync(filePath)) {
    return { ok: false, message: `missing required mock file: ${filePath}` };
  }
  try {
    return { ok: true, value: JSON.parse(readFileSync(filePath, "utf8")) };
  } catch (error) {
    return {
      ok: false,
      message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function validateTravelMocks(
  mocksDir: string = DEFAULT_MOCKS_DIR,
  geoCodesFile: string = DEFAULT_GEO_CODES_FILE,
  geoSha256File: string = DEFAULT_GEO_SHA256_FILE,
): MockViolation[] {
  const violations: MockViolation[] = [];
  const report = (rule: string, file: string, message: string): void => {
    violations.push({ rule, file, message });
  };

  const geoCheck = verifyGeoCodesSha256(geoCodesFile, geoSha256File);
  if (!geoCheck.ok) {
    report("geo_sha256", geoCodesFile, geoCheck.message);
    return violations;
  }

  let geoParsed: z.infer<typeof GeoCodesSchema>;
  try {
    geoParsed = GeoCodesSchema.parse(JSON.parse(geoCheck.raw));
  } catch (error) {
    report(
      "geo_schema",
      geoCodesFile,
      `invalid geo_codes JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
    return violations;
  }

  const districtById = new Map(geoParsed.districts.map((d) => [d.id, d]));
  const upazilaById = new Map(geoParsed.upazilas.map((u) => [u.id, u]));

  const checkGeoIds = (
    file: string,
    districtId: string,
    upazilaId: string | null,
    context: string,
  ): void => {
    if (!districtById.has(districtId)) {
      report("geo_district", file, `${context}: unknown district_id "${districtId}"`);
    }
    if (upazilaId !== null) {
      const upazila = upazilaById.get(upazilaId);
      if (upazila === undefined) {
        report("geo_upazila", file, `${context}: unknown upazila_id "${upazilaId}"`);
      } else if (upazila.district_id !== districtId) {
        report(
          "geo_parent",
          file,
          `${context}: upazila_id "${upazilaId}" belongs to "${upazila.district_id}", not "${districtId}"`,
        );
      }
    }
  };

  // 1. Pins FeatureCollection
  const pinsById = new Map<string, TravelPinFeature>();
  const pinsFile = "travel_pins.geojson.json";
  const pinsRead = readJsonFile(join(mocksDir, pinsFile));
  if (!pinsRead.ok) {
    report("schema", pinsFile, pinsRead.message);
  } else {
    const parsed = TravelPinsFeatureCollectionSchema.safeParse(pinsRead.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        report("schema", pinsFile, `${issue.path.join(".")}: ${issue.message}`);
      }
    } else {
      const collection: TravelPinsFeatureCollection = parsed.data;
      if (
        collection.metadata.district_id !== null &&
        !districtById.has(collection.metadata.district_id)
      ) {
        report(
          "geo_district",
          pinsFile,
          `metadata.district_id: unknown district_id "${collection.metadata.district_id}"`,
        );
      }
      for (const feature of collection.features) {
        pinsById.set(feature.id, feature);
        checkGeoIds(
          pinsFile,
          feature.properties.district_id,
          feature.properties.upazila_id,
          `pin ${feature.id}`,
        );
      }
    }
  }

  // 2. Detail fixtures
  const detailFiles = ["travel_pin_detail.json", "travel_pin_detail_minimal.json"] as const;
  const parsedDetails: { file: string; detail: TravelPinDetail }[] = [];

  for (const file of detailFiles) {
    const read = readJsonFile(join(mocksDir, file));
    if (!read.ok) {
      report("schema", file, read.message);
      continue;
    }
    const parsed = TravelPinDetailSchema.safeParse(read.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        report("schema", file, `${issue.path.join(".")}: ${issue.message}`);
      }
      continue;
    }
    const detail: TravelPinDetail = parsed.data;
    parsedDetails.push({ file, detail });

    checkGeoIds(file, detail.district_id, detail.upazila_id, `detail ${detail.id}`);

    const district = districtById.get(detail.district_id);
    if (district !== undefined) {
      if (detail.district_name_en !== district.name_en) {
        report(
          "geo_spelling",
          file,
          `district_name_en "${detail.district_name_en}" !== "${district.name_en}" for ${detail.district_id}`,
        );
      }
      if (detail.district_name_bn !== district.name_bn) {
        report(
          "geo_spelling",
          file,
          `district_name_bn "${detail.district_name_bn}" !== "${district.name_bn}" for ${detail.district_id}`,
        );
      }
    }

    if (detail.upazila_id !== null) {
      const upazila = upazilaById.get(detail.upazila_id);
      if (upazila !== undefined) {
        if (detail.upazila_name_en !== upazila.name_en) {
          report(
            "geo_spelling",
            file,
            `upazila_name_en "${String(detail.upazila_name_en)}" !== "${upazila.name_en}" for ${detail.upazila_id}`,
          );
        }
        if (detail.upazila_name_bn !== upazila.name_bn) {
          report(
            "geo_spelling",
            file,
            `upazila_name_bn "${String(detail.upazila_name_bn)}" !== "${upazila.name_bn}" for ${detail.upazila_id}`,
          );
        }
      }
    } else if (detail.upazila_name_en !== null || detail.upazila_name_bn !== null) {
      report("geo_spelling", file, "upazila_name_en/bn must be null when upazila_id is null");
    }
  }

  // 3. Search fixtures
  const searchFiles = ["travel_search.json", "travel_search_empty.json"] as const;
  for (const file of searchFiles) {
    const read = readJsonFile(join(mocksDir, file));
    if (!read.ok) {
      report("schema", file, read.message);
      continue;
    }
    const parsed = TravelSearchResponseSchema.safeParse(read.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        report("schema", file, `${issue.path.join(".")}: ${issue.message}`);
      }
      continue;
    }
    const search: TravelSearchResponse = parsed.data;
    if (search.query.district_id !== null) {
      checkGeoIds(file, search.query.district_id, search.query.upazila_id, "query");
    } else if (search.query.upazila_id !== null && !upazilaById.has(search.query.upazila_id)) {
      report("geo_upazila", file, `query: unknown upazila_id "${search.query.upazila_id}"`);
    }
    for (const item of search.items) {
      checkGeoIds(file, item.district_id, item.upazila_id, `search item ${item.id}`);
    }
  }

  // 4. Cross-fixture parity between detail fixtures and pins collection
  for (const { file, detail } of parsedDetails) {
    const pin = pinsById.get(detail.id);
    if (pin === undefined) continue;
    const props = pin.properties;

    if (detail.district_id !== props.district_id) {
      report("parity", file, `district_id "${detail.district_id}" !== pin "${props.district_id}"`);
    }
    if (detail.upazila_id !== props.upazila_id) {
      report(
        "parity",
        file,
        `upazila_id "${String(detail.upazila_id)}" !== pin "${String(props.upazila_id)}"`,
      );
    }
    if (
      detail.coordinates[0] !== pin.geometry.coordinates[0] ||
      detail.coordinates[1] !== pin.geometry.coordinates[1]
    ) {
      report(
        "parity",
        file,
        `coordinates [${detail.coordinates.join(", ")}] !== pin [${pin.geometry.coordinates.join(", ")}]`,
      );
    }
    if (detail.name_en !== props.name_en) {
      report("parity", file, `name_en "${String(detail.name_en)}" !== pin "${String(props.name_en)}"`);
    }
    if (detail.name_bn !== props.name_bn) {
      report("parity", file, `name_bn "${String(detail.name_bn)}" !== pin "${String(props.name_bn)}"`);
    }
    if (detail.category !== props.category) {
      report("parity", file, `category "${detail.category}" !== pin "${props.category}"`);
    }
    if (detail.source !== props.source) {
      report("parity", file, `source "${detail.source}" !== pin "${props.source}"`);
    }
    if (detail.view_count !== props.view_count) {
      report("parity", file, `view_count ${detail.view_count} !== pin ${props.view_count}`);
    }
    if (detail.rating !== props.rating) {
      report("parity", file, `rating ${String(detail.rating)} !== pin ${String(props.rating)}`);
    }
    const detailHasVideo = detail.videos.length > 0;
    if (props.has_video !== detailHasVideo) {
      report(
        "parity",
        file,
        `pin has_video (${String(props.has_video)}) !== detail videos.length > 0 (${String(detailHasVideo)})`,
      );
    }
    const expectedThumb = detail.photos[0]?.thumb_url ?? null;
    if (props.thumbnail_url !== expectedThumb) {
      report(
        "parity",
        file,
        `pin thumbnail_url (${String(props.thumbnail_url)}) !== detail photos[0].thumb_url (${String(expectedThumb)})`,
      );
    }
  }

  return violations;
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const violations = validateTravelMocks();
  for (const v of violations) {
    console.error(`[${v.rule}] ${v.file}: ${v.message}`);
  }
  if (violations.length === 0) {
    console.log("travel contract mocks: ok (5/5 fixtures validated)");
  }
  process.exit(violations.length > 0 ? 1 : 0);
}
