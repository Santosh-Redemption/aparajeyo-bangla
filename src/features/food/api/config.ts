// Environment validation (Guide Appendix E). Errors name variables, never their values.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { COMMUNITY_MENUS_MODES, COMMUNITY_MODES } from "../contract/enums";
import { parseJson } from "./json";

export class ConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ConfigError";
  }
}

const ADM2 = z.string().regex(/^BD\d{4}$/);

// HDX COD-AB v03 (contract §1.1): 64 districts and 507 ADM3 units (495 upazilas, 12 city corporations).
const GeoCodesSchema = z
  .object({
    districts: z.array(z.object({ id: ADM2 })).length(64),
    upazilas: z.array(z.object({ id: z.string().regex(/^BD\d{8}$/), district_id: ADM2 })).length(507),
  })
  .refine(
    (g) => {
      const districts = new Set(g.districts.map((d) => d.id));
      return g.upazilas.every((u) => districts.has(u.district_id));
    },
    { message: "every upazila must lie in a listed district" },
  );

// Whatever GEO_CODES_PATH points at must match the checksum committed beside the vendored file.
const GEO_CODES_CHECKSUM = new URL("../data/geo_codes.v03.json.sha256", import.meta.url);

export interface GeoCodes {
  /** The 64 ADM2 P-codes. */
  districtIds: ReadonlySet<string>;
  /** Each ADM3 P-code (upazila or city corporation) and the ADM2 P-code of its district. */
  upazilaDistricts: ReadonlyMap<string, string>;
}

/** The P-codes of the vendored geo codes file. Read once, at boot. */
export function loadGeoCodes(path: string): GeoCodes {
  try {
    const bytes = readFileSync(path);
    const expected = readFileSync(GEO_CODES_CHECKSUM, "utf8").trim().split(/\s+/)[0];
    if (createHash("sha256").update(bytes).digest("hex") !== expected) {
      throw new Error("sha256 differs from data/geo_codes.v03.json.sha256");
    }
    const parsed = parseJson(bytes.toString("utf8"), GeoCodesSchema);
    if (!parsed.ok) throw parsed.error;
    return {
      districtIds: new Set(parsed.value.districts.map((d) => d.id)),
      upazilaDistricts: new Map(parsed.value.upazilas.map((u) => [u.id, u.district_id])),
    };
  } catch (cause) {
    throw new ConfigError(`invalid configuration\n  GEO_CODES_PATH: ${(cause as Error).message}`, { cause });
  }
}

const splitOrigins = (list: string) => list.split(",").map((origin) => origin.trim()).filter(Boolean);
const Hex32 = z.string().regex(/^[0-9a-f]{64,}$/i, "must be at least 32 bytes of hex");

// Only zeros, colons, dots and brackets (or nothing) spells "every interface" in some notation.
const BindAddr = z.string().refine((a) => !/^[0:.[\]\s]*$/.test(a), "internal listener must not bind all interfaces");

// Compose passes an unset variable on as an empty one.
const OptionalUrl = z.preprocess((value) => (value === "" ? undefined : value), z.url().optional());
const OptionalSecret = z.preprocess((value) => (value === "" ? undefined : value), z.string().optional());
const OptionalBoolean = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.enum(["true", "false", "1", "0"], { error: "must be true or false" })
    .transform((flag) => flag === "true" || flag === "1")
    .optional(),
);

const ConfigSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    PORT: z.coerce.number().int().default(8002),
    DATABASE_URL: z.url(),
    VALKEY_URL: z.url(),
    IMGPROXY_BASE_URL: z.url(),
    IMGPROXY_KEY: Hex32,
    IMGPROXY_SALT: Hex32,
    // The one media bucket: garage-bootstrap.sh creates it and imgproxy reads from nowhere else.
    S3_BUCKET: z.string().min(1).default("food-media"),
    CORS_ALLOWED_ORIGINS: z.string().min(1),
    FOOD_INTERNAL_BIND_ADDR: BindAddr,
    FOOD_INTERNAL_PORT: z.coerce.number().int().default(8003),
    FOOD_INVALIDATE_TOKEN: z.string().min(32),
    // Keys the guest reviewer hash (reviewer.ts). Rotating it makes returning guests new reviewers.
    REVIEWER_HASH_SECRET: Hex32,
    // Set only behind a trusted proxy that sets this header; otherwise any client could pick its IP.
    FOOD_CLIENT_IP_HEADER: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().regex(/^[A-Za-z0-9-]+$/, "must be a header name").transform((name) => name.toLowerCase()).optional(),
    ),
    // Layer 2 of review moderation (moderation.ts): Judges tried in this order. Both optional; with
    // neither, Layer 1 rules decide alone. AI_MODERATION_ENABLED=false turns the Judges off.
    GEMINI_API_KEY: OptionalSecret,
    GROQ_API_KEY: OptionalSecret,
    AI_MODERATION_ENABLED: OptionalBoolean,
    GEO_CODES_PATH: z.string().min(1),
    // The pg_trgm word_similarity threshold of GET /api/v1/food/search (contract v0.5): a plain decimal.
    FOOD_SEARCH_WORD_SIMILARITY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string()
        .regex(/^\d+(\.\d+)?$/, "must be a decimal number")
        .transform(Number)
        .pipe(z.number().gt(0).lte(1))
        .default(0.3),
    ),
    // The launch mode of the district community (contract v0.7): hidden unless it is set on purpose.
    FOOD_COMMUNITY_MODE: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.enum(COMMUNITY_MODES, { error: `must be one of ${COMMUNITY_MODES.join(", ")}` }).default("off"),
    ),
    // The same for community dish prices (contract v0.9).
    FOOD_COMMUNITY_MENUS_MODE: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.enum(COMMUNITY_MENUS_MODES, { error: `must be one of ${COMMUNITY_MENUS_MODES.join(", ")}` }).default("off"),
    ),
    OTEL_EXPORTER_OTLP_ENDPOINT: OptionalUrl,
    SENTRY_DSN: OptionalUrl,
    // OpenTelemetry's own variable and default.
    OTEL_METRIC_EXPORT_INTERVAL: z.coerce.number().int().positive().default(60_000),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV === "production" && splitOrigins(c.CORS_ALLOWED_ORIGINS).includes("*")) {
      ctx.addIssue({ code: "custom", path: ["CORS_ALLOWED_ORIGINS"], message: "wildcard origin not allowed in production" });
    }
    for (const name of ["OTEL_EXPORTER_OTLP_ENDPOINT", "SENTRY_DSN"] as const) {
      if (c.NODE_ENV === "production" && c[name] === undefined) {
        ctx.addIssue({ code: "custom", path: [name], message: "required in production" });
      }
    }
  });

export function loadConfig(env: Record<string, string | undefined>) {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`invalid configuration\n  ${problems.join("\n  ")}`);
  }
  const c = parsed.data;
  return {
    nodeEnv: c.NODE_ENV,
    port: c.PORT,
    databaseUrl: c.DATABASE_URL,
    valkeyUrl: c.VALKEY_URL,
    imgproxy: {
      baseUrl: c.IMGPROXY_BASE_URL,
      keyHex: c.IMGPROXY_KEY,
      saltHex: c.IMGPROXY_SALT,
      bucket: c.S3_BUCKET,
    },
    corsAllowedOrigins: splitOrigins(c.CORS_ALLOWED_ORIGINS),
    internal: {
      bindAddr: c.FOOD_INTERNAL_BIND_ADDR,
      port: c.FOOD_INTERNAL_PORT,
      invalidateToken: c.FOOD_INVALIDATE_TOKEN,
    },
    reviews: {
      hashSecretHex: c.REVIEWER_HASH_SECRET,
      clientIpHeader: c.FOOD_CLIENT_IP_HEADER ?? null,
    },
    moderation: {
      // On by default as soon as there is a Judge to ask.
      aiEnabled: (c.AI_MODERATION_ENABLED ?? true) && (c.GEMINI_API_KEY ?? c.GROQ_API_KEY) !== undefined,
      geminiApiKey: c.GEMINI_API_KEY ?? null,
      groqApiKey: c.GROQ_API_KEY ?? null,
    },
    ...loadGeoCodes(c.GEO_CODES_PATH),
    search: { wordSimilarity: c.FOOD_SEARCH_WORD_SIMILARITY },
    community: { mode: c.FOOD_COMMUNITY_MODE },
    communityMenus: { mode: c.FOOD_COMMUNITY_MENUS_MODE },
    telemetry: {
      otlpEndpoint: c.OTEL_EXPORTER_OTLP_ENDPOINT,
      exportIntervalMs: c.OTEL_METRIC_EXPORT_INTERVAL,
      sentryDsn: c.SENTRY_DSN,
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;
