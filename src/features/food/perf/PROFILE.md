# Profile of the warm `featured` cache hit (Guide §10.1, Slice 4.9)

Why: the `e2e` CI job failed both k6 runs (`MODE=warm` and `MODE=cold`, exit code 99: a threshold was
crossed) at `2b66d9c`. CI keeps no k6 log that we can read, so the numbers below come from
`perf/profile-warm-featured.ts`. It runs the real app and the real Valkey client against a test
Valkey, with a stubbed repository that returns 1,006 pins (a 414 KiB payload). They measure the API's
own CPU, not the GitHub runner, so they show where the time goes, not whether the gate passes.

Run: `cd api && FOOD_PROFILE_VALKEY_URL=redis://127.0.0.1:56379/0 bun ../perf/profile-warm-featured.ts`
(test Valkey: `docker compose -f docker-compose.test.yml up -d --wait`, in WSL).

## Findings (400 requests, one at a time, Windows dev machine)

| Stage of a hit | p50 |
| :--- | :--- |
| `JSON.parse` of the stored payload | 0.9 ms |
| `FoodPinsFeatureCollectionSchema.parse` (zod) | **2.6–2.8 ms** |
| `JSON.stringify` in `c.json` | 0.55 ms |
| ETag (SHA-1 of the body) | 0.4 ms |
| Whole request, before the change | 9.7 ms (p95 14.6 ms) |

The largest single stage is the zod re-validation of an entry that this service wrote after it had
already passed the same schema. One core serves about 100 of these a second, and `featured` plus
`dhaka` are 100 requests a second together in the warm run.

## Change

`api/valkey.ts` `readEntry`: a hit checks that the stored text is a JSON object and no longer runs
the schema again. A write still parses with the schema first. A syntax error is still a miss that is
overwritten (`cache.test.ts` c3).

| | before | after |
| :--- | :--- | :--- |
| Whole warm request p50 | 9.7 ms | 6.0–6.1 ms |
| Whole warm request p95 | 14.6 ms | 10.3–10.6 ms |

Unchanged, and checked by the script: a hit is byte-identical to the miss that wrote it, with the same
`ETag`, and the repository is called once. The route handlers are untouched, so the `hc` response
types are too.

## Not done, and why

- Skipping `JSON.parse` and `JSON.stringify` by sending the stored text as it is would save another
  1.4 ms, but needs `c.body(...)` in place of `c.json(...)`, which changes the `hc` response type.
- Brotli at the proxy (Guide §10.1) is outside this repository.
- Whether the CI `e2e` job now passes is open until it runs again.
