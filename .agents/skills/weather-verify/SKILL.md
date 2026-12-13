---
name: weather-verify
description: >
  Repeatable verification for the src/features/weather/ vertical. Use after any change to the
  weather workers, contract, migrations, Hono weather API, or weather UI, and before reporting
  weather work as done.
---

# weather-verify

Run the steps in order. Stop at the first failure, fix it, then restart from step 1.

`uv` lives at `C:\Users\Meheraj\.local\bin\uv.exe` if it is not on `PATH`.

## 1. Python workers

From `src/features/weather/workers/`:

```powershell
uv run ruff check .
uv run mypy --strict .
uv run pytest
```

Pass: ruff prints `All checks passed!`, mypy prints `Success: no issues found`, pytest has 0 failures.

## 2. Contract lock

From `src/features/weather/contract/`, recompute the SHA-256 of every path listed in `contract.lock` and compare.

```powershell
Get-Content contract.lock | ForEach-Object {
  $hash, $path = $_ -split '\s+', 2
  $actual = (Get-FileHash -Algorithm SHA256 $path).Hash.ToLower()
  if ($actual -ne $hash) { "DRIFT  $path" }
}
```

Pass: no `DRIFT` lines. A drift is fine only when the contract change was intended; then refresh the lock.

## 3. Weather API, SDK, boundary & Frontend checks

From the repo root:

```powershell
bun test src/features/weather
bun run typecheck
bun run lint
```

Pass: all three exit 0.

## 4. Live overlay API (needs the weather API on `NEXT_PUBLIC_WEATHER_API_BASE_URL`, default `http://127.0.0.1:8004`)

```powershell
curl.exe -s -i http://127.0.0.1:8004/api/v1/weather/overlay
```

Pass when all hold:

- Status `200`, `Content-Type: application/json`, weak `ETag: W/"weather-<epoch>"`, and `Cache-Control: public, max-age=300, stale-while-revalidate=3600`.
- Body `districts` has exactly 64 entries, each `district_id` matches `^BD\d{4}$`, no duplicates.
- Every timestamp ends in `+06:00`.
- Repeating the request with `If-None-Match: <etag>` returns `304`.
- After the worker runs (`uv run weather-sync`, which runs `INCR weather:epoch`), the `ETag` changes.

## 5. Browser

Open `/?overlay=weather&metric=rain`, then `/?overlay=weather&metric=comfort`.

Pass when all hold:

- All 64 districts are shaded; none are blank.
- Legend and district details show both `en` and `bn` labels.
- Bengal Editorial styling: no neon glow, no glassmorphism.
- No console errors and no network request to `api.open-meteo.com`.

## Phase notes

Step 5 needs the Phase 3 Map UI (`/?overlay=weather&metric=rain|comfort`). Before Phase 3, report step 5 as `skipped (Phase 3 UI not built yet)`, never as passed.
