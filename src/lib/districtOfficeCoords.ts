import { DISTRICT_SLUG_TO_PCODE, districtPcodeToSlug } from '@/lib/districtPcodes';

export interface DistrictOfficeLabels {
  readonly en: string;
  readonly bn: string;
  readonly shortEn: string;
  readonly shortBn: string;
}

/**
 * Verified [lng, lat] coordinates for Bangladesh Deputy Commissioner (DC) Office /
 * Collectorate complexes across all 64 districts.
 *
 * The 8 divisional HQs and major districts use explicit DC Office / Collectorate
 * coordinates; remaining districts fall back to their district headquarters town
 * coordinate from `public/data/bangladesh-districts.geojson`.
 */
export const DISTRICT_OFFICE_COORDS: Readonly<Record<string, readonly [number, number]>> = {
  bagerhat: [89.7859, 22.6516],
  bandarban: [92.2184, 22.1953],
  barguna: [90.1256, 22.1592],
  barishal: [90.3696, 22.7010],
  bhola: [90.6482, 22.6859],
  bogra: [89.3711, 24.8481],
  brahmanbaria: [91.1119, 23.9571],
  chandpur: [90.6713, 23.2333],
  chapainawabganj: [88.2775, 24.5965],
  chattogram: [91.8325, 22.3384],
  chuadanga: [88.8418, 23.6402],
  coxs_bazar: [91.9781, 21.4395],
  cumilla: [91.1809, 23.4607],
  dhaka: [90.4111, 23.7104],
  dinajpur: [88.6378, 25.6279],
  faridpur: [89.8406, 23.6070],
  feni: [91.3841, 23.0232],
  gaibandha: [89.5281, 25.3288],
  gazipur: [90.4226, 23.9999],
  gopalganj: [89.8266, 23.0051],
  habiganj: [91.4155, 24.3749],
  jamalpur: [89.9378, 24.9375],
  jessore: [89.2108, 23.1697],
  jhalokathi: [90.2004, 22.6423],
  jhenaidah: [89.1539, 23.5448],
  joypurhat: [89.0400, 25.0964],
  khagrachhari: [91.9847, 23.1193],
  khulna: [89.5644, 22.8158],
  kishoreganj: [90.7766, 24.4449],
  kurigram: [89.6362, 25.8054],
  kushtia: [89.1205, 23.9013],
  lakshmipur: [90.8412, 22.9425],
  lalmonirhat: [89.4532, 25.9165],
  madaripur: [90.1897, 23.1641],
  magura: [89.4200, 23.4873],
  manikganj: [90.0018, 23.8617],
  meherpur: [88.6318, 23.7622],
  moulvibazar: [91.7774, 24.4829],
  munshiganj: [90.5305, 23.5422],
  mymensingh: [90.4073, 24.7471],
  naogaon: [88.9249, 24.8326],
  narail: [89.5127, 23.1725],
  narayanganj: [90.5000, 23.6238],
  narsingdi: [90.7177, 23.9229],
  natore: [89.0003, 24.4206],
  netrokona: [90.7279, 24.8710],
  nilphamari: [88.8560, 25.9318],
  noakhali: [91.0973, 22.8724],
  pabna: [89.2372, 24.0064],
  panchagarh: [88.5542, 26.3411],
  patuakhali: [90.3299, 22.3596],
  pirojpur: [89.9984, 22.5781],
  rajbari: [89.6445, 23.7574],
  rajshahi: [88.5877, 24.3745],
  rangamati: [92.1754, 22.6556],
  rangpur: [89.2508, 25.7439],
  satkhira: [89.0687, 22.7181],
  shariatpur: [90.3478, 23.2060],
  sherpur: [90.0153, 25.0205],
  sirajganj: [89.7007, 24.4534],
  sunamganj: [91.3950, 25.0658],
  sylhet: [91.8697, 24.8949],
  tangail: [89.9167, 24.2513],
  thakurgaon: [88.4617, 26.0337],
};

/** Bilingual district display names aligned with `public/data/bangladesh-districts.geojson`. */
export const DISTRICT_OFFICE_NAMES_BN: Readonly<
  Record<string, { readonly en: string; readonly bn: string }>
> = {
  bagerhat: { en: 'Bagerhat', bn: 'বাগেরহাট' },
  bandarban: { en: 'Bandarban', bn: 'বান্দরবান' },
  barguna: { en: 'Barguna', bn: 'বরগুনা' },
  barishal: { en: 'Barishal', bn: 'বরিশাল' },
  bhola: { en: 'Bhola', bn: 'ভোলা' },
  bogra: { en: 'Bogura', bn: 'বগুড়া' },
  brahmanbaria: { en: 'Brahmanbaria', bn: 'ব্রাহ্মণবাড়িয়া' },
  chandpur: { en: 'Chandpur', bn: 'চাঁদপুর' },
  chapainawabganj: { en: 'Chapainawabganj', bn: 'চাঁপাইনবাবগঞ্জ' },
  chattogram: { en: 'Chattogram', bn: 'চট্টগ্রাম' },
  chuadanga: { en: 'Chuadanga', bn: 'চুয়াডাঙ্গা' },
  coxs_bazar: { en: "Cox's Bazar", bn: 'কক্সবাজার' },
  cumilla: { en: 'Cumilla', bn: 'কুমিল্লা' },
  dhaka: { en: 'Dhaka', bn: 'ঢাকা' },
  dinajpur: { en: 'Dinajpur', bn: 'দিনাজপুর' },
  faridpur: { en: 'Faridpur', bn: 'ফরিদপুর' },
  feni: { en: 'Feni', bn: 'ফেনী' },
  gaibandha: { en: 'Gaibandha', bn: 'গাইবান্ধা' },
  gazipur: { en: 'Gazipur', bn: 'গাজীপুর' },
  gopalganj: { en: 'Gopalganj', bn: 'গোপালগঞ্জ' },
  habiganj: { en: 'Habiganj', bn: 'হবিগঞ্জ' },
  jamalpur: { en: 'Jamalpur', bn: 'জামালপুর' },
  jessore: { en: 'Jashore', bn: 'যশোর' },
  jhalokathi: { en: 'Jhalokathi', bn: 'ঝালকাঠি' },
  jhenaidah: { en: 'Jhenaidah', bn: 'ঝিনাইদহ' },
  joypurhat: { en: 'Joypurhat', bn: 'জয়পুরহাট' },
  khagrachhari: { en: 'Khagrachhari', bn: 'খাগড়াছড়ি' },
  khulna: { en: 'Khulna', bn: 'খুলনা' },
  kishoreganj: { en: 'Kishoreganj', bn: 'কিশোরগঞ্জ' },
  kurigram: { en: 'Kurigram', bn: 'কুড়িগ্রাম' },
  kushtia: { en: 'Kushtia', bn: 'কুষ্টিয়া' },
  lakshmipur: { en: 'Lakshmipur', bn: 'লক্ষ্মীপুর' },
  lalmonirhat: { en: 'Lalmonirhat', bn: 'লালমনিরহাট' },
  madaripur: { en: 'Madaripur', bn: 'মাদারীপুর' },
  magura: { en: 'Magura', bn: 'মাগুরা' },
  manikganj: { en: 'Manikganj', bn: 'মানিকগঞ্জ' },
  meherpur: { en: 'Meherpur', bn: 'মেহেরপুর' },
  moulvibazar: { en: 'Moulvibazar', bn: 'মৌলভীবাজার' },
  munshiganj: { en: 'Munshiganj', bn: 'মুন্সিগঞ্জ' },
  mymensingh: { en: 'Mymensingh', bn: 'ময়মনসিংহ' },
  naogaon: { en: 'Naogaon', bn: 'নওগাঁ' },
  narail: { en: 'Narail', bn: 'নড়াইল' },
  narayanganj: { en: 'Narayanganj', bn: 'নারায়ণগঞ্জ' },
  narsingdi: { en: 'Narsingdi', bn: 'নরসিংদী' },
  natore: { en: 'Natore', bn: 'নাটোর' },
  netrokona: { en: 'Netrokona', bn: 'নেত্রকোণা' },
  nilphamari: { en: 'Nilphamari', bn: 'নীলফামারী' },
  noakhali: { en: 'Noakhali', bn: 'নোয়াখালী' },
  pabna: { en: 'Pabna', bn: 'পাবনা' },
  panchagarh: { en: 'Panchagarh', bn: 'পঞ্চগড়' },
  patuakhali: { en: 'Patuakhali', bn: 'পটুয়াখালী' },
  pirojpur: { en: 'Pirojpur', bn: 'পিরোজপুর' },
  rajbari: { en: 'Rajbari', bn: 'রাজবাড়ী' },
  rajshahi: { en: 'Rajshahi', bn: 'রাজশাহী' },
  rangamati: { en: 'Rangamati', bn: 'রাঙ্গামাটি' },
  rangpur: { en: 'Rangpur', bn: 'রংপুর' },
  satkhira: { en: 'Satkhira', bn: 'সাতক্ষীরা' },
  shariatpur: { en: 'Shariatpur', bn: 'শরীয়তপুর' },
  sherpur: { en: 'Sherpur', bn: 'শেরপুর' },
  sirajganj: { en: 'Sirajganj', bn: 'সিরাজগঞ্জ' },
  sunamganj: { en: 'Sunamganj', bn: 'সুনামগঞ্জ' },
  sylhet: { en: 'Sylhet', bn: 'সিলেট' },
  tangail: { en: 'Tangail', bn: 'টাঙ্গাইল' },
  thakurgaon: { en: 'Thakurgaon', bn: 'ঠাকুরগাঁও' },
};

const FALLBACK_LABELS: DistrictOfficeLabels = {
  en: 'DC OFFICE',
  bn: 'জেলা প্রশাসকের কার্যালয়',
  shortEn: 'DC Office',
  shortBn: 'জেলা প্রশাসকের কার্যালয়',
};

function resolveDistrictSlug(districtId: string | null | undefined): string | null {
  if (!districtId) return null;
  const trimmed = districtId.trim();
  if (!trimmed) return null;
  const fromPcode = districtPcodeToSlug(trimmed);
  if (fromPcode) return fromPcode;
  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DISTRICT_SLUG_TO_PCODE, lower)) {
    return lower;
  }
  return null;
}

/**
 * Returns the DC Office `[lng, lat]` for an ADM2_PCODE (e.g. `BD3026`) or district slug
 * (e.g. `dhaka`), falling back to a fresh copy of `fallback` when unmapped.
 */
export function getDistrictOfficeCoord(
  districtId: string | null | undefined,
  fallback: readonly [number, number]
): [number, number] {
  const slug = resolveDistrictSlug(districtId);
  if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_COORDS, slug)) {
    const coord = DISTRICT_OFFICE_COORDS[slug];
    return [coord[0], coord[1]];
  }
  return [fallback[0], fallback[1]];
}

/**
 * Returns bilingual map & tooltip labels for a district's DC Office, falling back
 * cleanly to generic DC Office copy when the district identifier is unmapped.
 */
export function getDistrictOfficeLabels(
  districtId: string | null | undefined
): DistrictOfficeLabels {
  const slug = resolveDistrictSlug(districtId);
  if (!slug || !Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
    return FALLBACK_LABELS;
  }
  const names = DISTRICT_OFFICE_NAMES_BN[slug];
  return {
    en: `DC OFFICE · ${names.en.toUpperCase()}`,
    bn: `জেলা প্রশাসকের কার্যালয় · ${names.bn}`,
    shortEn: `${names.en} DC Office`,
    shortBn: `${names.bn} জেলা প্রশাসকের কার্যালয়`,
  };
}
