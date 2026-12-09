// The hidden-status semantics of the Map's src/config/dataStatus.ts, mirrored here and never
// imported (ticket 0007). A domain whose status is "hidden" has no data on the Map yet, so the
// assistant answers it with the "coming soon" Refusal. Update this when the Map's config changes.
export type DataSourceStatus = "live" | "sample" | "hidden";

/** The domains a Question can ask about that the assistant has no Retrieval for in v1. */
export type UnsupportedDomain = "travel" | "weather";

export const DOMAIN_STATUS: Readonly<Record<UnsupportedDomain, DataSourceStatus>> = {
  travel: "hidden",
  weather: "hidden",
};

export function isComingSoon(domain: UnsupportedDomain): boolean {
  return DOMAIN_STATUS[domain] === "hidden";
}
