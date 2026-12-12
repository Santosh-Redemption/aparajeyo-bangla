import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { DistrictIdSchema, UpazilaIdSchema } from "../contract/schemas";

const GeoDistrictSchema = z.object({
  id: DistrictIdSchema,
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
});

const GeoUpazilaSchema = z.object({
  id: UpazilaIdSchema,
  district_id: DistrictIdSchema,
  name_en: z.string().min(1),
  name_bn: z.string().min(1),
});

const GeoCodesFileSchema = z
  .object({
    districts: z.array(GeoDistrictSchema).length(64),
    upazilas: z.array(GeoUpazilaSchema).length(507),
  })
  .superRefine((data, ctx) => {
    const districtIds = new Set(data.districts.map((d) => d.id));
    for (let i = 0; i < data.upazilas.length; i += 1) {
      const u = data.upazilas[i];
      if (u && !districtIds.has(u.district_id)) {
        ctx.addIssue({
          code: "custom",
          path: ["upazilas", i, "district_id"],
          message: `Unknown parent district_id: ${u.district_id}`,
        });
      }
    }
  });

/** Bilingual ADM2 district entry from HDX COD-AB v03. */
export type GeoDistrict = z.infer<typeof GeoDistrictSchema>;

/** Bilingual ADM3 upazila or city-corporation entry from HDX COD-AB v03. */
export type GeoUpazila = z.infer<typeof GeoUpazilaSchema>;

/** Read-only lookup directory for Bangladesh districts and upazilas. */
export interface GeoDirectory {
  readonly districtCount: number;
  readonly upazilaCount: number;
  hasDistrict(districtId: string): boolean;
  getDistrict(districtId: string): GeoDistrict | undefined;
  hasUpazila(upazilaId: string): boolean;
  getUpazila(upazilaId: string): GeoUpazila | undefined;
  isUpazilaInDistrict(upazilaId: string, districtId: string): boolean;
}

const DEFAULT_GEO_CODES_PATH = fileURLToPath(
  new URL("../data/geo_codes.v03.json", import.meta.url),
);
const DEFAULT_GEO_SHA256_PATH = fileURLToPath(
  new URL("../data/geo_codes.v03.json.sha256", import.meta.url),
);

/** Loads and integrity-verifies the vendored geo_codes.v03.json lookup maps. */
export function loadGeoDirectory(
  geoCodesPath: string = DEFAULT_GEO_CODES_PATH,
  geoSha256Path: string = DEFAULT_GEO_SHA256_PATH,
): GeoDirectory {
  const bytes = readFileSync(geoCodesPath);
  const expectedLine = readFileSync(geoSha256Path, "utf8").trim();
  const expectedHash = expectedLine.split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(expectedHash)) {
    throw new Error(`Invalid SHA-256 lock format in ${geoSha256Path}`);
  }
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (actualHash !== expectedHash) {
    throw new Error(
      `geo_codes integrity check failed: expected ${expectedHash}, got ${actualHash}`,
    );
  }

  const rawJson: unknown = JSON.parse(bytes.toString("utf8"));
  const parsed = GeoCodesFileSchema.parse(rawJson);

  const districtsById = new Map<string, GeoDistrict>(
    parsed.districts.map((district) => [district.id, district]),
  );
  const upazilasById = new Map<string, GeoUpazila>(
    parsed.upazilas.map((upazila) => [upazila.id, upazila]),
  );

  return {
    districtCount: districtsById.size,
    upazilaCount: upazilasById.size,
    hasDistrict(districtId: string): boolean {
      return districtsById.has(districtId);
    },
    getDistrict(districtId: string): GeoDistrict | undefined {
      return districtsById.get(districtId);
    },
    hasUpazila(upazilaId: string): boolean {
      return upazilasById.has(upazilaId);
    },
    getUpazila(upazilaId: string): GeoUpazila | undefined {
      return upazilasById.get(upazilaId);
    },
    isUpazilaInDistrict(upazilaId: string, districtId: string): boolean {
      return upazilasById.get(upazilaId)?.district_id === districtId;
    },
  };
}
