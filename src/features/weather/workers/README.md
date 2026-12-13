# Weather workers

Python workers for the `src/features/weather/` overlay. These are the only code allowed to call Open-Meteo.

## weather_sync

One run:

1. Loads the 64 district centroids from `public/data/bangladesh-districts.geojson` (keyed by HDX COD-AB v03 `ADM2_PCODE`).
2. Fetches all 64 districts in ONE Open-Meteo request (`forecast_hours=48`, `timezone=Asia/Dhaka`, `models=best_match`).
3. Computes the deterministic Rain Forecast and Temperature & Feels-Like Comfort summaries.
4. Upserts `weather_district_hourly` and `weather_district_summary` in PostGIS.
5. Sets `weather:overlay:v1` (compact 64-district JSON) in Valkey and runs `INCR weather:epoch`.

```powershell
uv run weather-sync             # full run (needs DATABASE_URL, VALKEY_URL)
uv run weather-sync --dry-run   # fetch + summarise only; prints a short report
```

| Env var | Default |
| --- | --- |
| `OPEN_METEO_API_BASE_URL` | `https://api.open-meteo.com/v1/forecast` |
| `OPEN_METEO_API_KEY` | empty (free tier). With a key, set the base URL to `https://customer-api.open-meteo.com/v1/forecast`. |
| `DATABASE_URL` | required unless `--dry-run` |
| `VALKEY_URL` | required unless `--dry-run` |
| `WEATHER_DISTRICTS_GEOJSON` | `public/data/bangladesh-districts.geojson` |

Thresholds come from `../contract/weather_enums.json`.

## Checks

```powershell
uv run ruff check .
uv run mypy --strict .
uv run pytest
```
