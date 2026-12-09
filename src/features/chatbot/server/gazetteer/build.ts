// Builds the checked-in gazetteer.json (ADR-0005) from the Docs repo's
// contracts/news_map/geo_codes.json (HDX COD-AB v03) plus the curated aliases in aliases.ts.
//
//   bun gazetteer/build.ts <path-to>/contracts/news_map/geo_codes.json
//
// Divisions are left out on purpose: all 8 division names equal a district name, and in v1 a
// place name resolves to the district (ADM2_PCODE), never to a division ID such as BD60.
// The only input is geo_codes.json: never src/features/food/data/.
import { readFileSync, writeFileSync } from "node:fs";
import { CURATED_ALIASES, type AliasKind, type CuratedAlias } from "./aliases";

interface GeoCodes {
  metadata: { standard: string; version: string };
  districts: { id: string; name_en: string; name_bn: string }[];
  upazilas: { id: string; district_id: string; type: "upazila" | "city_corporation"; name_en: string; name_bn: string }[];
}

export interface Gazetteer {
  source: string;
  districts: { pcode: string; name_en: string; name_bn: string }[];
  adm3: { pcode: string; district_pcode: string; type: "upazila" | "city_corporation"; name_en: string; name_bn: string }[];
  aliases: { alias: string; pcode: string; kind: AliasKind }[];
}

export function buildGazetteer(geo: GeoCodes, aliases: readonly CuratedAlias[]): Gazetteer {
  const districts = geo.districts.map((d) => ({ pcode: d.id, name_en: d.name_en, name_bn: d.name_bn }));
  const adm3 = geo.upazilas.map((u) => ({
    pcode: u.id,
    district_pcode: u.district_id,
    type: u.type,
    name_en: u.name_en,
    name_bn: u.name_bn,
  }));
  const known = new Set([...districts, ...adm3].map((p) => p.pcode));
  for (const a of aliases) {
    if (!known.has(a.pcode)) throw new Error(`Alias "${a.alias}" names unknown P-code ${a.pcode}`);
  }
  return {
    source: `contracts/news_map/geo_codes.json (${geo.metadata.standard} ${geo.metadata.version})`,
    districts,
    adm3,
    aliases: aliases.map(({ alias, pcode, kind }) => ({ alias, pcode, kind })),
  };
}

if (import.meta.main) {
  const input = process.argv[2];
  if (!input?.replace(/\\/g, "/").endsWith("contracts/news_map/geo_codes.json")) {
    console.error("Usage: bun gazetteer/build.ts <Docs repo>/contracts/news_map/geo_codes.json");
    process.exit(1);
  }
  const geo = JSON.parse(readFileSync(input, "utf8")) as GeoCodes;
  const gazetteer = buildGazetteer(geo, CURATED_ALIASES);
  // One entry per line, so a rebuild diffs entry by entry.
  const list = (rows: unknown[]) => `[\n${rows.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]`;
  const text = `{\n  "source": ${JSON.stringify(gazetteer.source)},\n  "districts": ${list(gazetteer.districts)},\n  "adm3": ${list(gazetteer.adm3)},\n  "aliases": ${list(gazetteer.aliases)}\n}\n`;
  writeFileSync(new URL("./gazetteer.json", import.meta.url), text);
  console.log(
    `gazetteer.json: ${gazetteer.districts.length} districts, ${gazetteer.adm3.length} ADM3, ${gazetteer.aliases.length} aliases`,
  );
}
