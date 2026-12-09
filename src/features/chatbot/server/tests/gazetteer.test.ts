// Compliance checks on the checked-in Gazetteer (ADR-0005, CLAUDE.md rule 3): it is built from
// the Docs repo's contracts/news_map/geo_codes.json only, never from src/features/food/data/.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { Gazetteer } from "../gazetteer/build";
import gazetteerJson from "../gazetteer/gazetteer.json";

const gazetteer = gazetteerJson as Gazetteer;

describe("the checked-in Gazetteer", () => {
  test("comes from geo_codes.json (HDX COD-AB v03): 64 districts and 507 ADM3 units, no divisions", () => {
    expect(gazetteer.source).toMatch(/^contracts\/news_map\/geo_codes\.json .*v03\)$/);
    expect(gazetteer.districts).toHaveLength(64);
    expect(gazetteer.adm3).toHaveLength(507);
    for (const d of gazetteer.districts) expect(d.pcode).toMatch(/^BD\d{4}$/);
    for (const u of gazetteer.adm3) expect(u.pcode).toMatch(/^BD\d{8}$/);
    expect(JSON.stringify(gazetteer)).not.toMatch(/"pcode":"BD\d{2}"/);
  });

  test("its build script never reads Food data", () => {
    const script = readFileSync(new URL("../gazetteer/build.ts", import.meta.url), "utf8");
    const code = script.replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/features[\\/]+food|food[\\/]+data/);
    expect(code).toContain('endsWith("contracts/news_map/geo_codes.json")');
  });

  test("every alias names a P-code in the Gazetteer", () => {
    const known = new Set([...gazetteer.districts, ...gazetteer.adm3].map((p) => p.pcode));
    for (const a of gazetteer.aliases) expect(known.has(a.pcode), a.alias).toBe(true);
  });
});
