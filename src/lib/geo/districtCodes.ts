import type { Language } from '@/types';

export interface DistrictCodeEntry {
  readonly slug: string;
  readonly pcode: string;
  readonly nameEn: string;
  readonly nameBn: string;
}

/**
 * Canonical 64-district lookup derived from public/data/bangladesh-districts.geojson
 * (UN OCHA HDX COD-AB v03 ADM2_PCODE + bilingual district names).
 */
export const DISTRICT_CODES: readonly DistrictCodeEntry[] = [
  { slug: "bagerhat", pcode: "BD4001", nameEn: "Bagerhat", nameBn: "বাগেরহাট" },
  { slug: "bandarban", pcode: "BD2003", nameEn: "Bandarban", nameBn: "বান্দরবান" },
  { slug: "barguna", pcode: "BD1004", nameEn: "Barguna", nameBn: "বরগুনা" },
  { slug: "barishal", pcode: "BD1006", nameEn: "Barishal", nameBn: "বরিশাল" },
  { slug: "bhola", pcode: "BD1009", nameEn: "Bhola", nameBn: "ভোলা" },
  { slug: "bogra", pcode: "BD5010", nameEn: "Bogura", nameBn: "বগুড়া" },
  { slug: "brahmanbaria", pcode: "BD2012", nameEn: "Brahmanbaria", nameBn: "ব্রাহ্মণবাড়িয়া" },
  { slug: "chandpur", pcode: "BD2013", nameEn: "Chandpur", nameBn: "চাঁদপুর" },
  { slug: "chapainawabganj", pcode: "BD5070", nameEn: "Chapainawabganj", nameBn: "চাঁপাইনবাবগঞ্জ" },
  { slug: "chattogram", pcode: "BD2015", nameEn: "Chattogram", nameBn: "চট্টগ্রাম" },
  { slug: "chuadanga", pcode: "BD4018", nameEn: "Chuadanga", nameBn: "চুয়াডাঙ্গা" },
  { slug: "coxs_bazar", pcode: "BD2022", nameEn: "Cox's Bazar", nameBn: "কক্সবাজার" },
  { slug: "cumilla", pcode: "BD2019", nameEn: "Cumilla", nameBn: "কুমিল্লা" },
  { slug: "dhaka", pcode: "BD3026", nameEn: "Dhaka", nameBn: "ঢাকা" },
  { slug: "dinajpur", pcode: "BD5527", nameEn: "Dinajpur", nameBn: "দিনাজপুর" },
  { slug: "faridpur", pcode: "BD3029", nameEn: "Faridpur", nameBn: "ফরিদপুর" },
  { slug: "feni", pcode: "BD2030", nameEn: "Feni", nameBn: "ফেনী" },
  { slug: "gaibandha", pcode: "BD5532", nameEn: "Gaibandha", nameBn: "গাইবান্ধা" },
  { slug: "gazipur", pcode: "BD3033", nameEn: "Gazipur", nameBn: "গাজীপুর" },
  { slug: "gopalganj", pcode: "BD3035", nameEn: "Gopalganj", nameBn: "গোপালগঞ্জ" },
  { slug: "habiganj", pcode: "BD6036", nameEn: "Habiganj", nameBn: "হবিগঞ্জ" },
  { slug: "jamalpur", pcode: "BD4539", nameEn: "Jamalpur", nameBn: "জামালপুর" },
  { slug: "jessore", pcode: "BD4041", nameEn: "Jashore", nameBn: "যশোর" },
  { slug: "jhalokathi", pcode: "BD1042", nameEn: "Jhalokathi", nameBn: "ঝালকাঠি" },
  { slug: "jhenaidah", pcode: "BD4044", nameEn: "Jhenaidah", nameBn: "ঝিনাইদহ" },
  { slug: "joypurhat", pcode: "BD5038", nameEn: "Joypurhat", nameBn: "জয়পুরহাট" },
  { slug: "khagrachhari", pcode: "BD2046", nameEn: "Khagrachhari", nameBn: "খাগড়াছড়ি" },
  { slug: "khulna", pcode: "BD4047", nameEn: "Khulna", nameBn: "খুলনা" },
  { slug: "kishoreganj", pcode: "BD3048", nameEn: "Kishoreganj", nameBn: "কিশোরগঞ্জ" },
  { slug: "kurigram", pcode: "BD5549", nameEn: "Kurigram", nameBn: "কুড়িগ্রাম" },
  { slug: "kushtia", pcode: "BD4050", nameEn: "Kushtia", nameBn: "কুষ্টিয়া" },
  { slug: "lakshmipur", pcode: "BD2051", nameEn: "Lakshmipur", nameBn: "লক্ষ্মীপুর" },
  { slug: "lalmonirhat", pcode: "BD5552", nameEn: "Lalmonirhat", nameBn: "লালমনিরহাট" },
  { slug: "madaripur", pcode: "BD3054", nameEn: "Madaripur", nameBn: "মাদারীপুর" },
  { slug: "magura", pcode: "BD4055", nameEn: "Magura", nameBn: "মাগুরা" },
  { slug: "manikganj", pcode: "BD3056", nameEn: "Manikganj", nameBn: "মানিকগঞ্জ" },
  { slug: "meherpur", pcode: "BD4057", nameEn: "Meherpur", nameBn: "মেহেরপুর" },
  { slug: "moulvibazar", pcode: "BD6058", nameEn: "Moulvibazar", nameBn: "মৌলভীবাজার" },
  { slug: "munshiganj", pcode: "BD3059", nameEn: "Munshiganj", nameBn: "মুন্সিগঞ্জ" },
  { slug: "mymensingh", pcode: "BD4561", nameEn: "Mymensingh", nameBn: "ময়মনসিংহ" },
  { slug: "naogaon", pcode: "BD5064", nameEn: "Naogaon", nameBn: "নওগাঁ" },
  { slug: "narail", pcode: "BD4065", nameEn: "Narail", nameBn: "নড়াইল" },
  { slug: "narayanganj", pcode: "BD3067", nameEn: "Narayanganj", nameBn: "নারায়ণগঞ্জ" },
  { slug: "narsingdi", pcode: "BD3068", nameEn: "Narsingdi", nameBn: "নরসিংদী" },
  { slug: "natore", pcode: "BD5069", nameEn: "Natore", nameBn: "নাটোর" },
  { slug: "netrokona", pcode: "BD4572", nameEn: "Netrokona", nameBn: "নেত্রকোণা" },
  { slug: "nilphamari", pcode: "BD5573", nameEn: "Nilphamari", nameBn: "নীলফামারী" },
  { slug: "noakhali", pcode: "BD2075", nameEn: "Noakhali", nameBn: "নোয়াখালী" },
  { slug: "pabna", pcode: "BD5076", nameEn: "Pabna", nameBn: "পাবনা" },
  { slug: "panchagarh", pcode: "BD5577", nameEn: "Panchagarh", nameBn: "পঞ্চগড়" },
  { slug: "patuakhali", pcode: "BD1078", nameEn: "Patuakhali", nameBn: "পটুয়াখালী" },
  { slug: "pirojpur", pcode: "BD1079", nameEn: "Pirojpur", nameBn: "পিরোজপুর" },
  { slug: "rajbari", pcode: "BD3082", nameEn: "Rajbari", nameBn: "রাজবাড়ী" },
  { slug: "rajshahi", pcode: "BD5081", nameEn: "Rajshahi", nameBn: "রাজশাহী" },
  { slug: "rangamati", pcode: "BD2084", nameEn: "Rangamati", nameBn: "রাঙ্গামাটি" },
  { slug: "rangpur", pcode: "BD5585", nameEn: "Rangpur", nameBn: "রংপুর" },
  { slug: "satkhira", pcode: "BD4087", nameEn: "Satkhira", nameBn: "সাতক্ষীরা" },
  { slug: "shariatpur", pcode: "BD3086", nameEn: "Shariatpur", nameBn: "শরীয়তপুর" },
  { slug: "sherpur", pcode: "BD4589", nameEn: "Sherpur", nameBn: "শেরপুর" },
  { slug: "sirajganj", pcode: "BD5088", nameEn: "Sirajganj", nameBn: "সিরাজগঞ্জ" },
  { slug: "sunamganj", pcode: "BD6090", nameEn: "Sunamganj", nameBn: "সুনামগঞ্জ" },
  { slug: "sylhet", pcode: "BD6091", nameEn: "Sylhet", nameBn: "সিলেট" },
  { slug: "tangail", pcode: "BD3093", nameEn: "Tangail", nameBn: "টাঙ্গাইল" },
  { slug: "thakurgaon", pcode: "BD5594", nameEn: "Thakurgaon", nameBn: "ঠাকুরগাঁও" },
];

const BY_SLUG = new Map<string, DistrictCodeEntry>(
  DISTRICT_CODES.map((entry) => [entry.slug.toLowerCase(), entry])
);

const BY_PCODE = new Map<string, DistrictCodeEntry>(
  DISTRICT_CODES.map((entry) => [entry.pcode.toUpperCase(), entry])
);

/** Returns the ADM2_PCODE (e.g. "BD3026") for a district slug (e.g. "dhaka"). */
export function slugToPcode(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return BY_SLUG.get(slug.trim().toLowerCase())?.pcode ?? null;
}

/** Returns the district slug (e.g. "dhaka") for an ADM2_PCODE (e.g. "BD3026"). */
export function pcodeToSlug(pcode: string | null | undefined): string | null {
  if (!pcode) return null;
  return BY_PCODE.get(pcode.trim().toUpperCase())?.slug ?? null;
}

/** Returns the bilingual display name for either a district slug or ADM2_PCODE. */
export function getDistrictName(
  slugOrPcode: string | null | undefined,
  lang: Language
): string | null {
  if (!slugOrPcode) return null;
  const trimmed = slugOrPcode.trim();
  const entry =
    BY_SLUG.get(trimmed.toLowerCase()) ?? BY_PCODE.get(trimmed.toUpperCase());
  if (!entry) return null;
  return lang === 'bn' ? entry.nameBn : entry.nameEn;
}
