import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const TRAVEL_ROOT = resolve(CURRENT_DIR, "..", "..", "..");
const CLIENT_ENTRYPOINTS = [
  "index.ts",
  "constants.ts",
  "travelService.ts",
  "types.ts",
] as const;

const IMPORT_EXPORT_SPECIFIER_RE =
  /^\s*(import|export)\s+(type\s+)?[\s\S]*?\sfrom\s+["']([^"']+)["'];?/gm;

describe("client/server bundle boundary isolation", () => {
  it("ensures browser entrypoints have zero runtime imports from node:* or api/*", () => {
    for (const file of CLIENT_ENTRYPOINTS) {
      const source = readFileSync(resolve(TRAVEL_ROOT, file), "utf8");
      const matches = source.matchAll(IMPORT_EXPORT_SPECIFIER_RE);

      for (const match of matches) {
        const isTypeOnly = match[2] !== undefined;
        const specifier = match[3] ?? "";

        assert.equal(
          specifier.startsWith("node:"),
          false,
          `${file} must not import Node built-in "${specifier}"`,
        );

        const touchesApi =
          specifier === "./api" || specifier.startsWith("./api/");
        if (touchesApi) {
          assert.equal(
            isTypeOnly,
            true,
            `${file} may only use type-only imports from api/* (found runtime import "${specifier}")`,
          );
          assert.equal(
            specifier,
            "./api/app",
            `${file} may only type-import ./api/app (found "${specifier}")`,
          );
        }
      }
    }
  });
});
