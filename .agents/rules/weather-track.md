---
trigger: model_decision
description: Apply when creating or editing anything under src/features/weather/, any UI that shows weather (rain forecast, temperature / feels-like comfort), or any code that touches Open-Meteo, weather Valkey keys, or weather_* tables.
---

# Weather track rules

The weather vertical lives in `src/features/weather/` and is isolated the same way as `src/features/food/`.

## 1. Imports: barrel only

- UI code (`src/app/**`, `src/components/**`, other features) imports weather code ONLY from `@/features/weather`.
- Never deep-import `@/features/weather/contract/*`, `@/features/weather/api/*`, or any other internal path from outside the vertical.
- Anything the UI needs is re-exported from `src/features/weather/index.ts`.
- The vertical never imports from another feature's internals (for example `@/features/food/...`).

## 2. Open-Meteo: workers only

- Calls to `api.open-meteo.com` (or `customer-api.open-meteo.com`) are allowed ONLY inside the Python workers in `src/features/weather/workers/`.
- Zero Open-Meteo calls from Next.js client components, server components, route handlers, or Hono HTTP handlers.
- The Hono API and the UI read only the precomputed data: Valkey (`weather:overlay:v1`, `weather:epoch`) and PostGIS (`weather_district_hourly`, `weather_district_summary`).
- `OPEN_METEO_API_KEY` is a server-side secret. Never prefix it with `NEXT_PUBLIC_`.

## 3. Keys and time

- Every district weather record is keyed by the HDX COD-AB v03 `ADM2_PCODE`, matching `^BD\d{4}$` (for example `BD3026`).
- Never key records by district name, slug, or a numeric index.
- Every timestamp is `Asia/Dhaka` (BST, UTC+06:00). Serialised timestamps end in `+06:00`.
- Open-Meteo requests always send `timezone=Asia/Dhaka`.

## 4. Labels and styling

- Every user-facing label has both `en` and `bn` text (for example `{ en: "Heavy Rain", bn: "ভারী বৃষ্টি" }`).
- Comfort tiers and rain levels use the label maps in `src/features/weather/contract/enums.ts`. Do not invent new copy in components.
- Use Bengal Editorial styling: flat paper surfaces, editorial type, restrained palette.
- No neon glows, no glow `box-shadow`/`text-shadow`, no glassmorphism (`backdrop-blur`, translucent frosted panels).

## 5. Deterministic summaries

- Comfort tiers and rain levels are computed only in the worker from the thresholds in `src/features/weather/contract/weather_enums.json`.
- Change thresholds in `weather_enums.json` and `enums.ts` together, then refresh `src/features/weather/contract/contract.lock`.
