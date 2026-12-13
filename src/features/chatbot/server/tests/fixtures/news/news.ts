// News clusters in the v2.6 NewsSearchItem shape (Docs repo contracts/rag_chatbot/mocks/news_search.json),
// around "now" = 2026-12-10T12:00:00+06:00 (fixtures/alerts/alerts.ts NOW). Typed against the
// NewsSearchItem copy, so a contract drift breaks the typecheck.
import type { ArticleSource, NewsSearchItem } from "../../../news/port";

const outlet = (outlet_id: string, outlet_name_en: string, outlet_name_bn: string, extra: Partial<ArticleSource> = {}): ArticleSource => ({
  outlet_id,
  outlet_name_en,
  outlet_name_bn,
  outlet_scope: "national",
  language: "bn",
  is_wire_duplicate: false,
  title: `${outlet_name_en} report`,
  url: `https://example.com/${outlet_id}/story`,
  published_time: "2026-12-09T22:00:00+06:00",
  ...extra,
});

const base: NewsSearchItem = {
  id: "",
  pin_type: "news",
  district_id: "BD3033",
  district_name_en: "Gazipur",
  district_name_bn: "গাজীপুর",
  upazila_id: null,
  upazila_name_en: null,
  upazila_name_bn: null,
  locality_name_en: null,
  locality_name_bn: null,
  location_precision: "District-wide",
  resolved_landmark: null,
  coordinates: [90.4203, 24.0023],
  category: "civic",
  subcategory: null,
  is_travel_alert: false,
  event_time: "",
  event_time_epoch: 0,
  event_time_confidence: "high",
  event_time_evidence: null,
  published_time: "2026-12-09T22:00:00+06:00",
  headline_en: "",
  headline_bn: "",
  summary_en: "",
  summary_bn: "",
  corroboration_index: 30.2,
  coverage_breakdown: { international_count: 0, national_count: 1, local_count: 0, unique_original_count: 1, syndicated_duplicate_count: 0 },
  sources: [],
  portal_url: "https://news.aparajeyo.com/cluster/",
  cluster_languages: ["bn"],
  score: 0.03,
};

const cluster = (n: number, fields: Partial<NewsSearchItem> & Pick<NewsSearchItem, "event_time">): NewsSearchItem => {
  const id = `c1a7e8f0-4b2d-4c9a-9f1e-${String(n).padStart(12, "0")}`;
  return {
    ...base,
    id,
    portal_url: `https://news.aparajeyo.com/cluster/${id}`,
    event_time_epoch: new Date(fields.event_time).getTime() / 1000,
    ...fields,
  };
};

export const newsItems: NewsSearchItem[] = [
  // 1: Gazipur, yesterday evening. One wire duplicate must never be named as an outlet.
  cluster(1, {
    upazila_id: "BD30330030",
    upazila_name_en: "Gazipur Sadar",
    upazila_name_bn: "গাজীপুর সদর",
    locality_name_en: "Tongi",
    locality_name_bn: "টঙ্গী",
    location_precision: "Exact",
    category: "crime",
    event_time: "2026-12-09T21:15:00+06:00",
    headline_en: "Fire at a garment factory in Tongi, no casualties",
    headline_bn: "টঙ্গীর পোশাক কারখানায় আগুন, হতাহত নেই",
    summary_en: "A fire broke out at a garment factory in Tongi around 9 PM and was put out within two hours [Prothom Alo].",
    summary_bn: "রাত ৯টার দিকে টঙ্গীর একটি পোশাক কারখানায় আগুন লাগে, দুই ঘণ্টার মধ্যে তা নিয়ন্ত্রণে আসে [প্রথম আলো]।",
    corroboration_index: 55.3,
    coverage_breakdown: { international_count: 0, national_count: 2, local_count: 0, unique_original_count: 2, syndicated_duplicate_count: 1 },
    sources: [
      outlet("prothom-alo", "Prothom Alo", "প্রথম আলো"),
      outlet("the-daily-star", "The Daily Star", "দ্য ডেইলি স্টার", { language: "en" }),
      outlet("bss", "BSS", "বাসস", { outlet_scope: "international", is_wire_duplicate: true }),
    ],
    cluster_languages: ["bn", "en"],
  }),
  // 2: Gazipur, five days ago.
  cluster(2, {
    category: "economy",
    event_time: "2026-12-05T10:00:00+06:00",
    headline_en: "Gazipur factories announce winter bonus",
    headline_bn: "গাজীপুরের কারখানাগুলোতে শীতকালীন বোনাস ঘোষণা",
    summary_en: "Several factories in Gazipur announced a winter bonus [Somoy News].",
    summary_bn: "গাজীপুরের কয়েকটি কারখানা শীতকালীন বোনাস ঘোষণা করেছে [সময় নিউজ]।",
    corroboration_index: 30.2,
    sources: [outlet("somoy-news", "Somoy News", "সময় নিউজ")],
  }),
  // 3: Sylhet, this morning.
  cluster(3, {
    district_id: "BD6091",
    district_name_en: "Sylhet",
    district_name_bn: "সিলেট",
    category: "weather_disaster",
    event_time: "2026-12-10T07:45:00+06:00",
    headline_en: "Low-lying Sylhet roads under water after overnight rain",
    headline_bn: "রাতভর বৃষ্টিতে সিলেটের নিচু সড়ক পানির নিচে",
    summary_en: "Overnight rain flooded several low-lying roads in Sylhet city [The Daily Star].",
    summary_bn: "রাতভর বৃষ্টিতে সিলেট শহরের কয়েকটি নিচু সড়ক তলিয়ে গেছে [দ্য ডেইলি স্টার]।",
    corroboration_index: 30.2,
    sources: [outlet("the-daily-star", "The Daily Star", "দ্য ডেইলি স্টার", { language: "en" })],
    cluster_languages: ["en"],
  }),
  // 4: Gazipur, yesterday, but only a wire duplicate: no original outlet to name.
  cluster(4, {
    event_time: "2026-12-09T15:00:00+06:00",
    headline_en: "Wire-only item about Gazipur",
    headline_bn: "গাজীপুর নিয়ে শুধু বার্তা সংস্থার খবর",
    summary_en: "Syndicated copy only [BSS].",
    summary_bn: "শুধু বার্তা সংস্থার কপি [বাসস]।",
    sources: [outlet("bss", "BSS", "বাসস", { outlet_scope: "international", is_wire_duplicate: true })],
  }),
];
