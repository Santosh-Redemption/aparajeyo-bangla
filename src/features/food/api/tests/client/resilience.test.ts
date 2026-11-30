// Seam S9: the public client against the real application. Network faults are the only doubles.
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createFoodService, FoodApiError } from "../../../foodService";
import { createTestApp, type TestApp } from "../support/app";
import { DHAKA, insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const BASE_URL = "http://food.example.test";

let db: FileDb;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  await insertPlace(db.sql, { district_id: DHAKA, name_en: "Zinda Kebab" });
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

test("c1 a request that gets no response fails after 5 s as UPSTREAM_UNAVAILABLE", async () => {
  const service = createFoodService({ baseUrl: BASE_URL, fetch: () => new Promise<Response>(() => {}) });
  const started = performance.now();

  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toBeInstanceOf(FoodApiError);
  await expect(call).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE", status: 0 });
  const elapsed = performance.now() - started;
  expect(elapsed).toBeGreaterThanOrEqual(4_900);
  expect(elapsed).toBeLessThanOrEqual(5_100);
}, 8_000);

test("c1 a response whose body never ends is cut off the same way", async () => {
  const unending = () => new Response(new ReadableStream({ start() {} }), { status: 200 });
  const service = createFoodService({ baseUrl: BASE_URL, fetch: unending, timeoutMs: 100 });

  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toMatchObject({ name: "FoodApiError", code: "UPSTREAM_UNAVAILABLE" });
}, 3_000);

/** The real application behind `faults`: one per exchange, in order. Records when each was sent. */
function faultyFetch(...faults: Array<() => Response>) {
  const sentAt: number[] = [];
  const fetch = async (request: Request) => {
    sentAt.push(performance.now());
    const fault = faults.shift();
    return fault ? fault() : t.app.fetch(request);
  };
  return { fetch, sentAt };
}

const networkError = (): never => {
  throw new TypeError("fetch failed");
};

const names = (pins: { features: Array<{ properties: { name_en: string | null } }> }) =>
  pins.features.map((f) => f.properties.name_en);

test("c2 a network error is retried once, after 200-400 ms, and the data arrives", async () => {
  const { fetch, sentAt } = faultyFetch(networkError);
  const service = createFoodService({ baseUrl: BASE_URL, fetch });

  const pins = await service.getFoodPins({ districtId: DHAKA });

  expect(names(pins)).toEqual(["Zinda Kebab"]);
  expect(sentAt).toHaveLength(2);
  const wait = sentAt[1]! - sentAt[0]!;
  expect(wait).toBeGreaterThanOrEqual(195); // timers may fire a few ms early
  expect(wait).toBeLessThan(500);
});

test("c2 a second network error is not retried again", async () => {
  const { fetch, sentAt } = faultyFetch(networkError, networkError);
  const service = createFoodService({ baseUrl: BASE_URL, fetch });

  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE", status: 0 });
  expect(sentAt).toHaveLength(2);
});

const serverError = () =>
  Response.json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } }, { status: 500 });

test("c3 one 500 is retried, and the data arrives", async () => {
  const { fetch, sentAt } = faultyFetch(serverError);
  const service = createFoodService({ baseUrl: BASE_URL, fetch });

  const pins = await service.getFoodPins({ districtId: DHAKA });

  expect(names(pins)).toEqual(["Zinda Kebab"]);
  expect(sentAt).toHaveLength(2);
});

test("c3 a second 500 is reported, not retried again", async () => {
  const { fetch, sentAt } = faultyFetch(serverError, serverError);
  const service = createFoodService({ baseUrl: BASE_URL, fetch });

  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toMatchObject({ code: "INTERNAL_ERROR", status: 500 });
  expect(sentAt).toHaveLength(2);
});

test("c4 a 404 is not retried", async () => {
  const { fetch, sentAt } = faultyFetch();
  const service = createFoodService({ baseUrl: BASE_URL, fetch });

  const call = service.getFoodPinDetail("00000000-0000-4000-8000-000000000000");

  await expect(call).rejects.toMatchObject({ code: "FOOD_PLACE_NOT_FOUND", status: 404 });
  expect(sentAt).toHaveLength(1);
});

test.each([
  ["the network fails", networkError, { code: "UPSTREAM_UNAVAILABLE", status: 0 }],
  ["the API answers 500", serverError, { code: "INTERNAL_ERROR", status: 500 }],
])("c5 when %s, the cached payload is served and onStale fires once", async (_label, fault, error) => {
  const faults: Array<() => Response> = [];
  const { fetch, sentAt } = faultyFetch();
  const onStale = vi.fn();
  const service = createFoodService({
    baseUrl: BASE_URL,
    fetch: async (request) => (faults.length > 0 ? faults.shift()!() : fetch(request)),
    onStale,
  });
  const fresh = await service.getFoodPins({ districtId: DHAKA });
  faults.push(fault, fault);

  const stale = await service.getFoodPins({ districtId: DHAKA });

  expect(stale).toEqual(fresh);
  expect(sentAt).toHaveLength(1); // both later attempts met the fault
  expect(faults).toHaveLength(0);
  expect(onStale.mock.calls).toEqual([
    [
      {
        url: `${BASE_URL}/api/v1/pins?overlay=food&district_id=${DHAKA}`,
        error: expect.objectContaining({ name: "FoodApiError", ...error }),
      },
    ],
  ]);
});

test("c5 an answer below 500 is never replaced by the cached payload", async () => {
  const faults: Array<() => Response> = [];
  const onStale = vi.fn();
  const service = createFoodService({
    baseUrl: BASE_URL,
    fetch: async (request) => faults.shift()?.() ?? t.app.fetch(request),
    onStale,
  });
  await service.getFoodPins({ districtId: DHAKA });
  faults.push(() => new Response("<html>Gone</html>", { status: 404 }));

  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toMatchObject({ status: 404 });
  expect(onStale).not.toHaveBeenCalled();
});

test("c5 a payload that the API has since answered 404 for is never served stale", async () => {
  const faults: Array<() => Response> = [];
  const onStale = vi.fn();
  const service = createFoodService({
    baseUrl: BASE_URL,
    fetch: async (request) => faults.shift()?.() ?? t.app.fetch(request),
    onStale,
  });
  await service.getFoodPins({ districtId: DHAKA });
  const gone = () =>
    Response.json({ error: { code: "FOOD_PLACE_NOT_FOUND", message: "Gone." } }, { status: 404 });
  faults.push(gone, networkError, networkError);

  await expect(service.getFoodPins({ districtId: DHAKA })).rejects.toMatchObject({ status: 404 });
  const call = service.getFoodPins({ districtId: DHAKA });

  await expect(call).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE", status: 0 });
  expect(onStale).not.toHaveBeenCalled();
});
