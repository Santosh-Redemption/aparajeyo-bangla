# Map UX baseline (Slice 0)

Measured on 2026-12-17 on Windows 11. `src/**` is as it was at `8a18669`.

Later slices gate G3 against this file: no failure beyond the list below, except assertion changes named in the ticket.

## Tools

| Tool | Version |
| --- | --- |
| Node (Playwright runner and `next start`) | 26.15.0 |
| Bun | 1.4.4 |
| Next.js | 16.4.6 |
| Playwright | 1.65.2 |
| Chromium | 159.0.8154.6 |

## How to reproduce

The build command in [slice-00.md](issues/slice-00.md) is not enough on its own. A production build without `NEXT_PUBLIC_FOOD_API_BASE_URL` crashes the page when the Food lens opens. In PowerShell:

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
$env:NEXT_PUBLIC_E2E = "1"
$env:NEXT_PUBLIC_FOOD_API_BASE_URL = "http://127.0.0.1:8002"
$env:NEXT_PUBLIC_TRAVEL_API_BASE_URL = "http://127.0.0.1:8005"
bun run build
bun run test:e2e
```

Nothing listens on those two ports during the baseline. `NEXT_PUBLIC_NEWS_API_BASE_URL` stays unset.

Set `MAP_QA_OUT_DIR` to keep the QA screenshots. They default to `test-results/qa-v2/`, which Playwright clears at the start of each run.

## E2E results

| Stage | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Documented build command (no API URLs), one run | 5 | 21 | 0 |
| With API URLs, before the other test edits, two identical runs | 7 | 19 | 0 |
| With the nested-zone rule and `map-ux.spec.ts`, three runs with the same counts | 13 | 17 | 1 |

The only change to the suite before the first two rows was the screenshot path. No flaky test was seen between runs.

The nested-zone rule turned `hud-v2.spec.ts:162` and `qa-v2.spec.ts:261` green. `hud-v2.spec.ts:665` now gets past the false collision and fails on an English label. No assertion was weakened.

### Passing (13)

| Spec | Line |
| --- | --- |
| `developing-events.spec.ts` | 150, 160 |
| `hud-v2.spec.ts` | 162, 1181, 1247 |
| `map-smoke.spec.ts` | 171, 191 |
| `map-ux.spec.ts` | 225 (four viewports) |
| `qa-v2.spec.ts` | 180, 261 |

### Failing (17)

| Cause | Tests |
| --- | --- |
| The test expects English; the app starts in Bangla | `developing-events.spec.ts:54`, `hud-v2.spec.ts:107`, `:489`, `:665`, `:783`, `map-smoke.spec.ts:204` |
| The test expects alert UI; `DATA_STATUS.alerts` is `hidden` when no News API URL is set | `hud-v2.spec.ts:239`, `:387`, `:577`, `map-smoke.spec.ts:156`, `:228`, `:281` |
| The Food place mock has no `attributions`, so the response fails schema validation | `hud-v2.spec.ts:1004`, `qa-v2.spec.ts:314` |
| `ERR_CONNECTION_REFUSED` console errors from the unreachable API URLs | `map-smoke.spec.ts:127`, `weather-v2.spec.ts:32` |
| Canvas coverage is below the asserted 85% at `390×844` | `qa-v2.spec.ts:157` |

The first three causes are stale test expectations. They are recorded here and left unfixed.

### Skipped (1)

`map-ux.spec.ts:244` (national news) skips when the build has no `NEXT_PUBLIC_NEWS_API_BASE_URL`. With `http://127.0.0.1:8001` set at build time, all five `map-ux.spec.ts` tests pass. A slice that changes the national banner needs that build to test it.

## Clear canvas on first load

Union of all `[data-hud-zone]` boxes, cleared storage, Bangla, light. The developing-event banner and first-run hint are both showing.

| Viewport | Clear canvas | Target |
| --- | --- | --- |
| `1440×900` | 90.88% | at least 90% |
| `390×844` | 79.89% | at least 85% (80% if Slice 5 requires it) |
| `360×640` | 72.39% | none set |

`390×844` is already below both figures, before any dock label change.

## Peek sheet at `360×800`

Both sheets are 240 px tall.

| Sheet | Visible at peek | Scroll area |
| --- | --- | --- |
| District (`DistrictPanelV2`, Dhaka) | Handle, names, breadcrumb, clipped chips. No tabs or body | 32 px, entirely below the viewport |
| Food place (`PlacePanelV2`, mocked place) | Handle, name, category, location, rating, views. The top of the photo block | 64 px, about 63 px on screen |

The place sheet does not have the P0-3 failure: it identifies the place at peek. Its body is still cut off, and no action button is visible without expanding.

## Other checks

| Check | Result |
| --- | --- |
| `eslint --max-warnings=0` on touched files | pass |
| `tsc --noEmit` | pass |
| `bun run test:unit` | 433 pass. On one run straight after two builds, `boundary.test.ts` exceeded its 5 s timeout; the rerun passed |
| Console errors (G6, recorded only) | `ERR_CONNECTION_REFUSED` as listed above |

Before the first successful build, the installed `next` package was missing about 500 files and type checking failed. `bun install --frozen-lockfile --force` repaired it without changing `bun.lock`.
