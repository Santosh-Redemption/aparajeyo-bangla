// Official Alerts in the v2.3 AlertDetail shape (News contract mocks/alerts_list.json), around
// "now" = 2026-12-10T12:00:00+06:00. Typed against the AlertDetail copy, so a contract drift
// breaks the typecheck.
import type { AlertDetail } from "../../../alerts/port";

export const NOW = new Date("2026-12-10T12:00:00+06:00");

const base: AlertDetail = {
  id: "",
  pin_type: "alert",
  source_id: "ffwc-bulletins",
  external_id: "ffwc-20261210-001",
  source_name_en: "FFWC Flood Bulletins",
  source_name_bn: "এফএফডব্লিউসি বন্যা বুলেটিন",
  agency_en: "Flood Forecasting and Warning Centre",
  agency_bn: "বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র",
  domain: "ffwc.gov.bd",
  priority_tier: 1,
  alert_category: "flood",
  severity: "severe",
  urgency: "immediate",
  certainty: "observed",
  is_high_priority: true,
  headline_en: "",
  headline_bn: "",
  summary_en: "Rivers are rising above the danger level.",
  summary_bn: "নদীর পানি বিপৎসীমার ওপর দিয়ে বইছে।",
  instruction_en: "Move to higher ground.",
  instruction_bn: "উঁচু জায়গায় সরে যান।",
  source_url: "https://ffwc.gov.bd/bulletin/20261210-001",
  primary_district_id: "BD6091",
  affected_district_ids: ["BD6091"],
  location_precision: "District-wide",
  coordinates: [91.8687, 24.8949],
  issued_at: "2026-12-10T06:00:00+06:00",
  issued_at_epoch: 1796860800,
  expires_at: "2026-12-11T06:00:00+06:00",
  is_active: true,
  updated_at: "2026-12-10T06:05:00+06:00",
};

const alert = (overrides: Partial<AlertDetail>): AlertDetail => ({ ...base, ...overrides });

/** Severe flood in Sylhet: pinned on any Sylhet answer. Same id as contract mock chat_stream_answered.json. */
export const sylhetFlood = alert({
  id: "a1e7c0de-0000-4000-8000-000000000007",
  headline_en: "Flash flood warning for low-lying areas of Sylhet",
  headline_bn: "সিলেটের নিম্নাঞ্চলে আকস্মিক বন্যার সতর্কতা",
});

/** Moderate: too low to pin. */
export const sylhetFog = alert({
  id: "a1e7c0de-0000-4000-8000-000000000002",
  source_id: "bamis-ag-alerts",
  agency_en: "Department of Agricultural Extension (BAMIS)",
  agency_bn: "কৃষি সম্প্রসারণ অধিদপ্তর (বিএএমআইএস)",
  alert_category: "agriculture",
  severity: "moderate",
  is_high_priority: false,
  headline_en: "Dense morning fog expected over Sylhet seedbeds",
  headline_bn: "সিলেটের বীজতলায় ঘন কুয়াশার সম্ভাবনা",
  issued_at: "2026-12-10T08:00:00+06:00",
  issued_at_epoch: 1796868000,
});

/** Extreme but expired an hour before NOW. */
export const sylhetExpired = alert({
  id: "a1e7c0de-0000-4000-8000-000000000003",
  severity: "extreme",
  headline_en: "Expired flood warning for Sylhet",
  headline_bn: "সিলেটের মেয়াদোত্তীর্ণ বন্যা সতর্কতা",
  issued_at: "2026-12-09T06:00:00+06:00",
  issued_at_epoch: 1796774400,
  expires_at: "2026-12-10T11:00:00+06:00",
});

/** Severe but no longer active. */
export const sylhetInactive = alert({
  id: "a1e7c0de-0000-4000-8000-000000000004",
  alert_category: "health",
  headline_en: "Withdrawn health alert for Sylhet",
  headline_bn: "প্রত্যাহার করা সিলেটের স্বাস্থ্য সতর্কতা",
  is_active: false,
});

/** Extreme, centred on Dhaka, with Sylhet only in affected_district_ids. */
export const earthquake = alert({
  id: "a1e7c0de-0000-4000-8000-000000000005",
  source_id: "bmd-seismic",
  agency_en: "Bangladesh Meteorological Department",
  agency_bn: "বাংলাদেশ আবহাওয়া অধিদপ্তর",
  alert_category: "earthquake",
  severity: "extreme",
  headline_en: "Strong earthquake felt across Dhaka and Sylhet",
  headline_bn: "ঢাকা ও সিলেটে শক্তিশালী ভূমিকম্প অনুভূত",
  primary_district_id: "BD3026",
  affected_district_ids: ["BD3026", "BD6091"],
  issued_at: "2026-12-10T09:00:00+06:00",
  issued_at_epoch: 1796871600,
  expires_at: null,
});

/** Extreme, in Cox's Bazar and Chattogram only. */
export const coastalCyclone = alert({
  id: "a1e7c0de-0000-4000-8000-000000000006",
  source_id: "bmd-cap",
  agency_en: "Bangladesh Meteorological Department",
  agency_bn: "বাংলাদেশ আবহাওয়া অধিদপ্তর",
  alert_category: "weather_cyclone",
  severity: "extreme",
  headline_en: "Great Danger Signal No. 10 at Chattogram and Cox's Bazar ports",
  headline_bn: "চট্টগ্রাম ও কক্সবাজার বন্দরে ১০ নম্বর মহাবিপদ সংকেত",
  primary_district_id: "BD2022",
  affected_district_ids: ["BD2022", "BD2015"],
});

/** National (no district), moderate. */
export const nationalColdWave = alert({
  id: "a1e7c0de-0000-4000-8000-000000000008",
  source_id: "bmd-cap",
  agency_en: "Bangladesh Meteorological Department",
  agency_bn: "বাংলাদেশ আবহাওয়া অধিদপ্তর",
  alert_category: "weather_cyclone",
  severity: "moderate",
  is_high_priority: false,
  headline_en: "Mild cold wave across northern Bangladesh",
  headline_bn: "দেশের উত্তরাঞ্চলে মৃদু শৈত্যপ্রবাহ",
  primary_district_id: null,
  affected_district_ids: [],
  location_precision: "National",
  coordinates: null,
  expires_at: null,
});

export const allAlerts = [sylhetFlood, sylhetFog, sylhetExpired, sylhetInactive, earthquake, coastalCyclone, nationalColdWave];
