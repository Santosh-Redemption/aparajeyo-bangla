// Deep Links (CONTEXT: Grounding; contract §5.2): relative Map URLs in the format
// src/lib/mapUrlState.ts parses. Re-implemented here, never imported: the chatbot must not
// depend on Map code. Contract-tested against literal URLs in tests/food.test.ts,
// tests/alerts.test.ts and tests/news.test.ts.
import { bstDate, bstTime } from "../clock";

/** `/?lens=food&place={place_uuid}`, as `buildV2PlaceShareUrl` builds without the origin. */
export function foodPlaceLink(placeId: string): string {
  return `/?${new URLSearchParams({ lens: "food", place: placeId })}`;
}

/**
 * `/?lens=news&story={cluster_uuid}&date={YYYY-MM-DD}&time={HH:mm}[&d={ADM2_PCODE}]` (contract
 * §5.2): date and time are the BST date and HH:mm of event_time; d is left out for a National
 * cluster. Built by hand because URLSearchParams would encode the ":" in time.
 */
export function newsStoryLink(clusterId: string, eventTime: string, districtPcode: string | null): string {
  const at = new Date(eventTime);
  const link = `/?lens=news&story=${encodeURIComponent(clusterId)}&date=${bstDate(at)}&time=${bstTime(at)}`;
  return districtPcode ? `${link}&d=${encodeURIComponent(districtPcode)}` : link;
}

/** The Map's weather overlay or Travel lens, on one district when there is one to show. */
export function mapViewLink(view: "weather" | "travel", districtPcode: string | null): string {
  const link = view === "weather" ? "/?overlay=weather" : "/?lens=travel";
  return districtPcode ? `${link}&d=${encodeURIComponent(districtPcode)}` : link;
}

/** `/?alert={alert_uuid}`: the Map opens the Official Alert's detail (contract §5.2). */
export function alertLink(alertId: string): string {
  return `/?${new URLSearchParams({ alert: alertId })}`;
}
