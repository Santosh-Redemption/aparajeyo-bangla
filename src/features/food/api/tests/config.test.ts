import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ConfigError, loadConfig } from "../config";
import { GEO_CODES_FILE, validEnv, without } from "./support/env";

describe("loadConfig", () => {
  test("accepts a complete environment and applies the documented defaults", () => {
    const config = loadConfig(validEnv({ CORS_ALLOWED_ORIGINS: "https://a.example.test, https://b.example.test" }));

    expect(config.port).toBe(8002);
    expect(config.internal.port).toBe(8003);
    expect(config.corsAllowedOrigins).toEqual(["https://a.example.test", "https://b.example.test"]);
    expect(config.districtIds.size).toBe(64);
  });

  test("c4 rejects a wildcard origin in production", () => {
    const env = validEnv({ NODE_ENV: "production", CORS_ALLOWED_ORIGINS: "https://a.example.test, *" });

    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/CORS_ALLOWED_ORIGINS/);
  });

  test.each(["development", "test", "production"])("c5 requires IMGPROXY_KEY in %s", (NODE_ENV) => {
    const env = without(validEnv({ NODE_ENV }), "IMGPROXY_KEY");

    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/IMGPROXY_KEY/);
  });

  test.each(["development", "test", "production"])("requires a hex REVIEWER_HASH_SECRET in %s", (NODE_ENV) => {
    for (const env of [
      without(validEnv({ NODE_ENV }), "REVIEWER_HASH_SECRET"),
      validEnv({ NODE_ENV, REVIEWER_HASH_SECRET: "short-and-not-hex" }),
    ]) {
      expect(() => loadConfig(env)).toThrow(/REVIEWER_HASH_SECRET/);
    }
  });

  test("AI moderation is on when an API key is set, unless AI_MODERATION_ENABLED turns it off", () => {
    expect(loadConfig(validEnv()).moderation).toEqual({ aiEnabled: false, geminiApiKey: null, groqApiKey: null });
    expect(loadConfig(validEnv({ GEMINI_API_KEY: "", GROQ_API_KEY: "" })).moderation.aiEnabled).toBe(false);
    expect(loadConfig(validEnv({ GEMINI_API_KEY: "gemini-key" })).moderation)
      .toEqual({ aiEnabled: true, geminiApiKey: "gemini-key", groqApiKey: null });
    expect(loadConfig(validEnv({ GROQ_API_KEY: "groq-key" })).moderation.aiEnabled).toBe(true);
    expect(loadConfig(validEnv({ GROQ_API_KEY: "groq-key", AI_MODERATION_ENABLED: "false" })).moderation.aiEnabled)
      .toBe(false);
    // Turning it on without a key changes nothing: there is no Judge to ask.
    expect(loadConfig(validEnv({ AI_MODERATION_ENABLED: "true" })).moderation.aiEnabled).toBe(false);
    expect(() => loadConfig(validEnv({ AI_MODERATION_ENABLED: "maybe" }))).toThrow(/AI_MODERATION_ENABLED/);
  });

  test("a config error never prints an API key", () => {
    const env = validEnv({ GROQ_API_KEY: "secret-groq-key-value", AI_MODERATION_ENABLED: "maybe" });

    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).not.toThrow(/secret-groq-key-value/);
  });

  test("FOOD_SEARCH_WORD_SIMILARITY is the search threshold: 0.3 by default, above 0 and at most 1", () => {
    expect(loadConfig(validEnv()).search).toEqual({ wordSimilarity: 0.3 });
    expect(loadConfig(validEnv({ FOOD_SEARCH_WORD_SIMILARITY: "" })).search.wordSimilarity).toBe(0.3);
    expect(loadConfig(validEnv({ FOOD_SEARCH_WORD_SIMILARITY: "0.45" })).search.wordSimilarity).toBe(0.45);
    expect(loadConfig(validEnv({ FOOD_SEARCH_WORD_SIMILARITY: "1" })).search.wordSimilarity).toBe(1);
    for (const bad of ["0", "1.5", "-0.3", "abc", "0x1", "3e-1"]) {
      expect(() => loadConfig(validEnv({ FOOD_SEARCH_WORD_SIMILARITY: bad }))).toThrow(/FOOD_SEARCH_WORD_SIMILARITY/);
    }
  });

  test("the district community is off unless FOOD_COMMUNITY_MODE says otherwise, and a typo stops the start", () => {
    expect(loadConfig(validEnv()).community).toEqual({ mode: "off" });
    expect(loadConfig(validEnv({ FOOD_COMMUNITY_MODE: "" })).community.mode).toBe("off");
    for (const mode of ["off", "read_only", "on"]) {
      expect(loadConfig(validEnv({ FOOD_COMMUNITY_MODE: mode })).community.mode).toBe(mode);
    }
    for (const bad of ["ON", "true", "readonly", " "]) {
      expect(() => loadConfig(validEnv({ FOOD_COMMUNITY_MODE: bad }))).toThrow(/FOOD_COMMUNITY_MODE/);
    }
  });

  test("community dish prices are off unless FOOD_COMMUNITY_MENUS_MODE says otherwise, and a typo stops the start (v0.9)", () => {
    expect(loadConfig(validEnv()).communityMenus).toEqual({ mode: "off" });
    expect(loadConfig(validEnv({ FOOD_COMMUNITY_MENUS_MODE: "" })).communityMenus.mode).toBe("off");
    for (const mode of ["off", "read_only", "on"]) {
      expect(loadConfig(validEnv({ FOOD_COMMUNITY_MENUS_MODE: mode })).communityMenus.mode).toBe(mode);
    }
    // Each feature has its own switch.
    expect(loadConfig(validEnv({ FOOD_COMMUNITY_MODE: "on" })).communityMenus.mode).toBe("off");
    for (const bad of ["maybe", "ON", "true", " "]) {
      expect(() => loadConfig(validEnv({ FOOD_COMMUNITY_MENUS_MODE: bad }))).toThrow(/FOOD_COMMUNITY_MENUS_MODE/);
    }
  });

  test("trusts no client IP header unless FOOD_CLIENT_IP_HEADER names one", () => {
    expect(loadConfig(validEnv()).reviews.clientIpHeader).toBeNull();
    expect(loadConfig(validEnv({ FOOD_CLIENT_IP_HEADER: "" })).reviews.clientIpHeader).toBeNull();
    expect(loadConfig(validEnv({ FOOD_CLIENT_IP_HEADER: "CF-Connecting-IP" })).reviews.clientIpHeader)
      .toBe("cf-connecting-ip");
    expect(() => loadConfig(validEnv({ FOOD_CLIENT_IP_HEADER: "bad header" }))).toThrow(/FOOD_CLIENT_IP_HEADER/);
  });

  test.each(["OTEL_EXPORTER_OTLP_ENDPOINT", "SENTRY_DSN"])("requires %s in production only", (name) => {
    const production = validEnv({
      NODE_ENV: "production",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://signoz.example.test:4318",
      SENTRY_DSN: "https://public@sentry.example.test/1",
    });
    const unset = [without(production, name), { ...production, [name]: "" }];

    expect(() => loadConfig(production)).not.toThrow();
    for (const env of unset) expect(() => loadConfig(env)).toThrow(new RegExp(`${name}: required in production`));
    expect(() => loadConfig(validEnv({ NODE_ENV: "development", [name]: "" }))).not.toThrow();
  });

  test.each(["0.0.0.0", "::", "0:0:0:0:0:0:0:0", "[::]", ""])(
    'c6 refuses to bind the internal listener to every interface ("%s")',
    (FOOD_INTERNAL_BIND_ADDR) => {
      const env = validEnv({ FOOD_INTERNAL_BIND_ADDR });

      expect(() => loadConfig(env)).toThrow(ConfigError);
      expect(() => loadConfig(env)).toThrow(/FOOD_INTERNAL_BIND_ADDR/);
    },
  );

  test("rejects a geo codes file that differs from the committed checksum", () => {
    const dir = mkdtempSync(join(tmpdir(), "food-geo-"));
    const altered = join(dir, "geo_codes.v03.json");
    writeFileSync(altered, `${readFileSync(GEO_CODES_FILE, "utf8")}\n`);

    expect(() => loadConfig(validEnv({ GEO_CODES_PATH: altered }))).toThrow(ConfigError);
    rmSync(dir, { recursive: true, force: true });
  });

  test("never repeats a rejected secret in the error", () => {
    const env = validEnv({ IMGPROXY_KEY: "not-hex-secret-value" });

    expect(() => loadConfig(env)).toThrow(/IMGPROXY_KEY/);
    expect(() => loadConfig(env)).not.toThrow(/not-hex-secret-value/);
  });
});
