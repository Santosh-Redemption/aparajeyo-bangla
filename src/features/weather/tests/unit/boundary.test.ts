import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const WEATHER_ROOT = resolve(CURRENT_DIR, "..", "..");
const REPO_ROOT = resolve(WEATHER_ROOT, "..", "..", "..");

const CLIENT_ENTRYPOINTS = [
  "index.ts",
  "constants.ts",
  "formatters.ts",
  "transform.ts",
  "mockWeather.ts",
  "weatherService.ts",
  "data/districts64.ts",
] as const;

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".venv",
  "__pycache__",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"]);

function walkCodeFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkCodeFiles(full, out);
    } else if (CODE_EXTS.has(extname(name))) {
      out.push(full);
    }
  }
  return out;
}

const IMPORT_EXPORT_RE =
  /^\s*(import|export)\s+(type\s+)?[\s\S]*?\sfrom\s+["']([^"']+)["'];?/gm;

describe("weather track isolation & client/server bundle boundaries", () => {
  it("forbids deep imports from @/features/weather/* anywhere in src/ or tests/", () => {
    const files = [
      ...walkCodeFiles(join(REPO_ROOT, "src")),
      ...walkCodeFiles(join(REPO_ROOT, "tests")),
    ];
    const thisFile = resolve(fileURLToPath(import.meta.url));

    for (const file of files) {
      if (resolve(file) === thisFile) continue;
      const content = readFileSync(file, "utf8");
      assert.equal(
        content.includes("@/features/weather/"),
        false,
        `Deep import from @/features/weather/* found in ${relative(REPO_ROOT, file)}`,
      );
    }
  });

  it("forbids Open-Meteo API hosts outside src/features/weather/workers/", () => {
    const workersRoot = resolve(WEATHER_ROOT, "workers");
    const thisFile = resolve(fileURLToPath(import.meta.url));
    const files = walkCodeFiles(join(REPO_ROOT, "src"));

    for (const file of files) {
      const resolved = resolve(file);
      if (resolved === thisFile) continue;
      if (resolved.startsWith(workersRoot)) continue;
      const content = readFileSync(file, "utf8");
      assert.equal(
        /(customer-)?api\.open-meteo\.com/i.test(content),
        false,
        `Forbidden Open-Meteo reference outside workers/ in ${relative(REPO_ROOT, file)}`,
      );
    }
  });

  it("keeps src/features/weather/ isolated from food, travel, chatbot, and Product A alerts", () => {
    const thisFile = resolve(fileURLToPath(import.meta.url));
    const files = walkCodeFiles(WEATHER_ROOT);

    for (const file of files) {
      if (resolve(file) === thisFile) continue;
      const content = readFileSync(file, "utf8");
      assert.equal(
        /@\/features\/(food|travel|chatbot)/.test(content),
        false,
        `Cross-feature import found in ${relative(REPO_ROOT, file)}`,
      );
      assert.equal(
        /NEXT_PUBLIC_OPEN_METEO/.test(content),
        false,
        `Publicly exposed Open-Meteo key reference in ${relative(REPO_ROOT, file)}`,
      );
    }
  });

  it("ensures browser entrypoints have zero runtime imports from node:* or ./api/*", () => {
    for (const rel of CLIENT_ENTRYPOINTS) {
      const source = readFileSync(resolve(WEATHER_ROOT, rel), "utf8");
      for (const match of source.matchAll(IMPORT_EXPORT_RE)) {
        const isTypeOnly = match[2] !== undefined;
        const specifier = match[3] ?? "";

        assert.equal(
          specifier.startsWith("node:"),
          false,
          `${rel} must not import Node built-in "${specifier}"`,
        );

        if (specifier === "./api" || specifier.startsWith("./api/")) {
          assert.equal(
            isTypeOnly,
            true,
            `${rel} may only type-import ./api/app (found runtime import "${specifier}")`,
          );
          assert.equal(
            specifier,
            "./api/app",
            `${rel} may only type-import ./api/app (found "${specifier}")`,
          );
        }
      }
    }
  });
});
