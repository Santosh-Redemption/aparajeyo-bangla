import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { validateTravelMocks } from "../../../scripts/validate-mocks";

const REAL_MOCKS_DIR = fileURLToPath(
  new URL("../../../testdata/contract_mocks", import.meta.url),
);
const REAL_GEO_CODES = fileURLToPath(new URL("../../../data/geo_codes.v03.json", import.meta.url));
const REAL_GEO_SHA256 = fileURLToPath(
  new URL("../../../data/geo_codes.v03.json.sha256", import.meta.url),
);

const tempDirs: string[] = [];

function createTempMocksCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), "travel-mocks-test-"));
  tempDirs.push(dir);
  cpSync(REAL_MOCKS_DIR, dir, { recursive: true });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("validateTravelMocks", () => {
  it("passes with zero violations on all 5 vendored contract mocks", () => {
    const violations = validateTravelMocks(REAL_MOCKS_DIR, REAL_GEO_CODES, REAL_GEO_SHA256);
    assert.deepEqual(violations, []);
  });

  it("rejects unknown district_id in a mutated mock", () => {
    const dir = createTempMocksCopy();
    const detailPath = join(dir, "travel_pin_detail.json");
    const detail = JSON.parse(readFileSync(detailPath, "utf8"));
    detail.district_id = "BD9999";
    writeFileSync(detailPath, JSON.stringify(detail, null, 2));

    const violations = validateTravelMocks(dir, REAL_GEO_CODES, REAL_GEO_SHA256);
    assert.equal(
      violations.some((v) => v.rule === "geo_district"),
      true,
    );
  });

  it("rejects cross-fixture view_count drift between detail and pins", () => {
    const dir = createTempMocksCopy();
    const detailPath = join(dir, "travel_pin_detail.json");
    const detail = JSON.parse(readFileSync(detailPath, "utf8"));
    detail.view_count = detail.view_count + 1;
    writeFileSync(detailPath, JSON.stringify(detail, null, 2));

    const violations = validateTravelMocks(dir, REAL_GEO_CODES, REAL_GEO_SHA256);
    assert.equal(
      violations.some((v) => v.rule === "parity" && v.message.includes("view_count")),
      true,
    );
  });

  it("rejects misspelled district_name_en against geo_codes.v03.json", () => {
    const dir = createTempMocksCopy();
    const detailPath = join(dir, "travel_pin_detail.json");
    const detail = JSON.parse(readFileSync(detailPath, "utf8"));
    detail.district_name_en = "Wrong District Spelling";
    writeFileSync(detailPath, JSON.stringify(detail, null, 2));

    const violations = validateTravelMocks(dir, REAL_GEO_CODES, REAL_GEO_SHA256);
    assert.equal(
      violations.some((v) => v.rule === "geo_spelling"),
      true,
    );
  });

  it("rejects tampered geo_codes SHA-256 lock", () => {
    const dir = createTempMocksCopy();
    const fakeSha = join(dir, "bad.sha256");
    writeFileSync(fakeSha, "0".repeat(64) + "  geo_codes.v03.json\n");

    const violations = validateTravelMocks(dir, REAL_GEO_CODES, fakeSha);
    assert.equal(violations.length, 1);
    assert.equal(violations[0]?.rule, "geo_sha256");
  });
});
