/**
 * Static map of district slug (GeoJSON `district_code`) to ADM2_PCODE
 * (GeoJSON `bbs_code`), generated from public/data/bangladesh-districts.geojson.
 */
export const DISTRICT_SLUG_TO_PCODE: Readonly<Record<string, string>> = {
  bagerhat: 'BD4001',
  bandarban: 'BD2003',
  barguna: 'BD1004',
  barishal: 'BD1006',
  bhola: 'BD1009',
  bogra: 'BD5010',
  brahmanbaria: 'BD2012',
  chandpur: 'BD2013',
  chapainawabganj: 'BD5070',
  chattogram: 'BD2015',
  chuadanga: 'BD4018',
  coxs_bazar: 'BD2022',
  cumilla: 'BD2019',
  dhaka: 'BD3026',
  dinajpur: 'BD5527',
  faridpur: 'BD3029',
  feni: 'BD2030',
  gaibandha: 'BD5532',
  gazipur: 'BD3033',
  gopalganj: 'BD3035',
  habiganj: 'BD6036',
  jamalpur: 'BD4539',
  jessore: 'BD4041',
  jhalokathi: 'BD1042',
  jhenaidah: 'BD4044',
  joypurhat: 'BD5038',
  khagrachhari: 'BD2046',
  khulna: 'BD4047',
  kishoreganj: 'BD3048',
  kurigram: 'BD5549',
  kushtia: 'BD4050',
  lakshmipur: 'BD2051',
  lalmonirhat: 'BD5552',
  madaripur: 'BD3054',
  magura: 'BD4055',
  manikganj: 'BD3056',
  meherpur: 'BD4057',
  moulvibazar: 'BD6058',
  munshiganj: 'BD3059',
  mymensingh: 'BD4561',
  naogaon: 'BD5064',
  narail: 'BD4065',
  narayanganj: 'BD3067',
  narsingdi: 'BD3068',
  natore: 'BD5069',
  netrokona: 'BD4572',
  nilphamari: 'BD5573',
  noakhali: 'BD2075',
  pabna: 'BD5076',
  panchagarh: 'BD5577',
  patuakhali: 'BD1078',
  pirojpur: 'BD1079',
  rajbari: 'BD3082',
  rajshahi: 'BD5081',
  rangamati: 'BD2084',
  rangpur: 'BD5585',
  satkhira: 'BD4087',
  shariatpur: 'BD3086',
  sherpur: 'BD4589',
  sirajganj: 'BD5088',
  sunamganj: 'BD6090',
  sylhet: 'BD6091',
  tangail: 'BD3093',
  thakurgaon: 'BD5594',
};

const PCODE_TO_SLUG: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(DISTRICT_SLUG_TO_PCODE).map(([slug, pcode]) => [pcode, slug])
);

/** Returns the ADM2_PCODE (e.g. `BD3093`) for a district slug (e.g. `tangail`). */
export function districtSlugToPcode(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return DISTRICT_SLUG_TO_PCODE[slug.toLowerCase()] ?? null;
}

/** Returns the district slug (e.g. `tangail`) for an ADM2_PCODE (e.g. `BD3093`). */
export function districtPcodeToSlug(pcode: string | null | undefined): string | null {
  if (!pcode) return null;
  return PCODE_TO_SLUG[pcode.toUpperCase()] ?? null;
}
