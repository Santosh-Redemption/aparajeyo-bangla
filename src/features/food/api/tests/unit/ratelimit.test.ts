// S3: while Valkey cannot be reached, each process keeps its own windows. View dedupe adds one hour-long
// window per visitor and place, so that fallback must stay bounded however many visitors arrive.
import { expect, test } from "vitest";
import { createRateLimiter } from "../../ratelimit";
import { fixedClock } from "../support/clock";

const valkeyDown = { countHit: async () => undefined };
const once = { limit: 1, windowSeconds: 3600 };

test("with Valkey down, the in-process windows stay bounded: past 10,000, the oldest are dropped first", async () => {
  const limiter = createRateLimiter({ cache: valkeyDown, clock: fixedClock() });
  await limiter.hit([{ key: "oldest", ...once }]);
  for (let i = 0; i < 10_000; i += 1) await limiter.hit([{ key: `visitor-${i}`, ...once }]);

  // The oldest window was dropped, so its key starts over; the newest is still counted.
  expect(await limiter.hit([{ key: "oldest", ...once }])).toEqual({ allowed: true });
  expect(await limiter.hit([{ key: "visitor-9999", ...once }])).toMatchObject({ allowed: false });
});
