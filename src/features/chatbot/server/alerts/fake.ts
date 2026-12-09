// In-memory AlertsPort: returns a fixed list and counts calls. No network, deterministic.
import type { AlertDetail, AlertListResponse, AlertsPort } from "./port";

export interface FakeAlerts extends AlertsPort {
  /** How many times list() was called. */
  calls: number;
}

export function inMemoryAlerts(items: AlertDetail[] = []): FakeAlerts {
  const fake: FakeAlerts = {
    calls: 0,
    async list(): Promise<AlertListResponse> {
      fake.calls++;
      return { timezone: "Asia/Dhaka", total_count: items.length, items };
    },
  };
  return fake;
}
