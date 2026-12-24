/**
 * The one reader of the district boundary file. The map, the location lookups and the /home scene
 * share a single request and a single parsed copy, so treat the result as read-only.
 */
export const DISTRICT_GEO_URL = '/data/bangladesh-districts.geojson';

/** Pauses before the second and third attempts. */
export const DISTRICT_GEO_RETRY_DELAYS_MS = [1000, 3000] as const;

export interface DistrictGeoDeps {
  fetchImpl?: (url: string) => Promise<Response>;
  wait?: (ms: number) => Promise<void>;
}

export function createDistrictGeoLoader({
  fetchImpl = (url) => fetch(url),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: DistrictGeoDeps = {}): () => Promise<GeoJSON.FeatureCollection> {
  let shared: Promise<GeoJSON.FeatureCollection> | null = null;

  const attempt = async () => {
    const res = await fetchImpl(DISTRICT_GEO_URL);
    if (!res.ok) throw new Error(`District boundaries: HTTP ${res.status}`);
    const body = (await res.json()) as GeoJSON.FeatureCollection;
    if (!Array.isArray(body?.features)) {
      throw new Error('District boundaries: not a feature collection');
    }
    return body;
  };

  const withRetries = async () => {
    for (const delay of DISTRICT_GEO_RETRY_DELAYS_MS) {
      try {
        return await attempt();
      } catch {
        await wait(delay);
      }
    }
    return attempt();
  };

  return () => {
    // A failure is not cached, so the next caller (or Retry) asks again
    shared ??= withRetries().catch((err: unknown) => {
      shared = null;
      throw err;
    });
    return shared;
  };
}

export const loadDistrictGeo = createDistrictGeoLoader();
