// Gazetteer Resolution (ADR-0005): a Place Mention → an HDX COD-AB v03 P-code, deterministically.
// Every name and alias in gazetteer.json is indexed under its Lookup Normalization key. A key that
// names one place resolves; a key that names several (e.g. an upazila name used in two districts)
// is ambiguous; no key is unknown.
import { lookupKey } from "./normalize";
import gazetteerJson from "./gazetteer.json";
import type { Gazetteer } from "./build";

export interface GazetteerPlace {
  pcode: string;
  /** The ADM2 P-code the place lies in (the place itself for a district). */
  district_pcode: string;
  level: "district" | "adm3";
  name_en: string;
  name_bn: string;
}

export type Resolution =
  | { status: "resolved"; place: GazetteerPlace }
  | { status: "ambiguous"; candidates: GazetteerPlace[] }
  | { status: "unknown" };

const gazetteer = gazetteerJson as Gazetteer;

const places = new Map<string, GazetteerPlace>();
for (const d of gazetteer.districts) {
  places.set(d.pcode, { pcode: d.pcode, district_pcode: d.pcode, level: "district", name_en: d.name_en, name_bn: d.name_bn });
}
for (const u of gazetteer.adm3) {
  places.set(u.pcode, { pcode: u.pcode, district_pcode: u.district_pcode, level: "adm3", name_en: u.name_en, name_bn: u.name_bn });
}

const index = new Map<string, Set<string>>();
function addKey(name: string, pcode: string) {
  const key = lookupKey(name);
  if (!index.has(key)) index.set(key, new Set());
  index.get(key)!.add(pcode);
}
for (const p of places.values()) {
  addKey(p.name_en, p.pcode);
  addKey(p.name_bn, p.pcode);
}
for (const a of gazetteer.aliases) addKey(a.alias, a.pcode);

export function resolvePlace(mention: string): Resolution {
  const qualified = resolveQualified(mention);
  if (qualified) return { status: "resolved", place: qualified };
  const candidates = lookupCandidates(mention);
  if (candidates.length === 0) return { status: "unknown" };
  return candidates.length === 1 ? { status: "resolved", place: candidates[0] } : { status: "ambiguous", candidates };
}

function lookupCandidates(text: string): GazetteerPlace[] {
  const key = lookupKey(text);
  const pcodes = index.get(key) ?? fuzzyMatch(key);
  return pcodes ? [...pcodes].map((p) => places.get(p)!) : [];
}

/**
 * The forms of a Clarification option's reply: "Name district" picks the district of that name,
 * and "Name, District" the upazila of that name inside that district. Undefined unless exactly
 * one place remains.
 */
function resolveQualified(mention: string): GazetteerPlace | undefined {
  const district = /^(.+?)\s+(?:district|zila|zilla|জেলা)$/i.exec(mention.trim());
  if (district) {
    const named = lookupCandidates(district[1]).filter((p) => p.level === "district");
    return named.length === 1 ? named[0] : undefined;
  }
  const match = /^(.+?)\s*,\s*(.+)$/.exec(mention.trim());
  if (!match) return undefined;
  const districts = new Set(lookupCandidates(match[2]).filter((p) => p.level === "district").map((p) => p.pcode));
  const inDistrict = lookupCandidates(match[1]).filter((p) => p.level === "adm3" && districts.has(p.district_pcode));
  return inDistrict.length === 1 ? inDistrict[0] : undefined;
}

/** Typos allowed for a key of this many characters: none for short keys, where a typo is a different name. */
function editBudget(length: number): number {
  return length >= 6 ? 2 : length >= 4 ? 1 : 0;
}

/** The P-codes of every indexed key at the smallest edit distance within the budget, if any. */
function fuzzyMatch(key: string): Set<string> | undefined {
  const chars = Array.from(key);
  const budget = editBudget(chars.length);
  if (budget === 0) return undefined;
  let best = budget + 1;
  let found: Set<string> | undefined;
  for (const [candidate, pcodes] of index) {
    // Capped at best + 1, so a returned `best` is exact and a real tie.
    const distance = editDistance(chars, Array.from(candidate), best + 1);
    if (distance < best) {
      best = distance;
      found = new Set(pcodes);
    } else if (distance === best && found) {
      for (const p of pcodes) found.add(p);
    }
  }
  return found;
}

/** Optimal string alignment distance (Levenshtein + adjacent transposition); returns `cap` once it can't be lower. */
function editDistance(a: string[], b: string[], cap: number): number {
  if (Math.abs(a.length - b.length) >= cap) return cap;
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prevPrev[j - 2] + 1);
      row.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin >= cap) return cap;
    prevPrev = prev;
    prev = row;
  }
  return Math.min(prev[b.length], cap);
}

export function placeByPcode(pcode: string): GazetteerPlace | undefined {
  return places.get(pcode);
}
