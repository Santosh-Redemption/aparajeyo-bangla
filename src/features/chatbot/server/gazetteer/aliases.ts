// Curated Gazetteer aliases (ADR-0005), merged into gazetteer.json by build.ts. Each alias names
// a P-code that exists in geo_codes.json; build.ts fails otherwise. Add aliases when the golden
// set fails, not speculatively. An alias that names a place also named elsewhere makes the
// lookup ambiguous (→ Clarification), so prefer names that are unique.
export type AliasKind = "legacy" | "romanized" | "locality";

export interface CuratedAlias {
  alias: string;
  pcode: string;
  kind: AliasKind;
}

const legacy = (pcode: string, ...aliases: string[]) => aliases.map((alias) => ({ alias, pcode, kind: "legacy" as const }));
const romanized = (pcode: string, ...aliases: string[]) => aliases.map((alias) => ({ alias, pcode, kind: "romanized" as const }));
const locality = (pcode: string, ...aliases: string[]) => aliases.map((alias) => ({ alias, pcode, kind: "locality" as const }));

const DHAKA_SOUTH_CC = "BD30262000";
const DHAKA_NORTH_CC = "BD30262500";
const CHATTOGRAM_CC = "BD20151600";
const SYLHET_CC = "BD60915000";

export const CURATED_ALIASES: CuratedAlias[] = [
  // Districts: pre-2018 official spellings still in common use.
  ...legacy("BD3026", "Dacca"),
  ...legacy("BD2015", "Chittagong", "চিটাগাং"),
  ...legacy("BD2019", "Comilla"),
  ...legacy("BD4041", "Jessore"),
  ...legacy("BD1006", "Barisal"),
  ...legacy("BD5010", "Bogra"),
  ...legacy("BD1042", "Jhalakati", "Jhalokathi", "Jhalakathi"),
  ...legacy("BD5070", "Chapai Nawabganj", "Chapainawabganj"),
  ...legacy("BD4572", "Netrokona"),
  ...legacy("BD6058", "Maulvibazar", "Moulvi Bazar"),

  // Districts: everyday romanized / Banglish forms.
  ...romanized("BD2015", "Chattagram", "Ctg"),
  ...romanized("BD2022", "Coxs Bazar", "Cox Bazar", "Coxsbazar"),
  ...romanized("BD2046", "Khagrachari"),
  ...romanized("BD2051", "Laxmipur"),
  ...romanized("BD3068", "Narshingdi"),
  ...romanized("BD6036", "Hobiganj"),

  // Locality Aliases: sub-upazila names → the city corporation that contains them.
  ...locality(DHAKA_SOUTH_CC, "Old Dhaka", "Puran Dhaka", "পুরান ঢাকা", "Dhanmondi", "ধানমন্ডি", "Motijheel", "মতিঝিল"),
  ...locality(DHAKA_NORTH_CC, "Gulshan", "গুলশান", "Banani", "বনানী", "Uttara", "উত্তরা"),
  ...locality(CHATTOGRAM_CC, "Agrabad", "আগ্রাবাদ"),
  ...locality(SYLHET_CC, "Zindabazar", "জিন্দাবাজার", "Ambarkhana", "আম্বরখানা"),
];
