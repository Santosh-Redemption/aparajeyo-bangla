// AlertsPort over HTTP: the existing News v2.3 GET /api/v1/alerts, unfiltered (Localized and
// National active alerts). app.ts caches it for 60 s. Failures become UpstreamError("alerts").
import { getJson, UpstreamError, type UpstreamOptions } from "../upstream/http";
import type { AlertListResponse, AlertsPort } from "./port";

export function alertsHttp(options: UpstreamOptions): AlertsPort {
  return {
    async list() {
      const { body } = await getJson("alerts", options, "api/v1/alerts");
      const r = body as Partial<AlertListResponse> | null;
      if (!r || !Array.isArray(r.items) || !r.items.every((a) => Array.isArray(a?.affected_district_ids))) {
        throw new UpstreamError("alerts", "response off contract");
      }
      return r as AlertListResponse;
    },
  };
}
