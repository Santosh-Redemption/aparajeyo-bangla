# Map UX close-out (Slice 11)

Measured on 2026-12-19 on Windows 11, Chromium only, against the [Slice 0 baseline](BASELINE.md) and the 2026-12-17 audit.

**Result:** every P0 and P1 finding is fixed. Of the six P2 findings, four are fixed, one is partly fixed and one is deferred. Safe-area behaviour is **not verified on iOS**.

Nothing has been pushed. The work is a series of local commits on `main`, after `0a3a959`.

## Findings

| ID | Finding | Status | Commit |
| --- | --- | --- | --- |
| P0-1 | National news banner covered the critical alert | Fixed: one measured banner column | `6b645a3` |
| P0-2 | District tab labels unreadable | Fixed: scrollable row of full labels | `1fd6c6f` |
| P0-3 | Peek sheet showed no usable content | Fixed: title, chips and tabs at peek | `1fd6c6f` |
| P0-4 | News time bar overflowed at 360px | Fixed: two rows, no overflow | `26e3e9c` |
| P1-1 | Tiger launcher landed on other controls | Fixed: placed above the measured bottom stack | `6539c37` |
| P1-2 | Alert and event headlines cut off on phones | Fixed: two-line headlines. Longer event titles still end in "…" | `6b645a3` |
| P1-3 | Touch targets under 44×44px | Fixed for the controls we own, except the attribution toggle (see [Known limits](#known-limits)) | `c9af5e4`; banners `6b645a3`, time bar `26e3e9c`, chat × `f9807ce` |
| P1-4 | Dock was icon-only | Fixed: labels, icon-only below 500px height | `88c9280` |
| P1-5 | Latin digits and US dates in Bangla | Fixed. The opened date picker keeps the browser's language | `26e3e9c`; national count `6b645a3` |
| P1-6 | Filter strips clipped with no scroll cue | Fixed: edge fade on sides with hidden content | `c9af5e4` |
| P1-7 | Time bar controls very small | Fixed: 44px controls | `26e3e9c` |
| P2-1 | Large blurred surfaces over the map | **Partly fixed:** removed from panels, sheets, drawers and mobile chat. Desktop chat keeps its blur, because its file is off-limits | `55a42fb`; mobile chat `6be7347` |
| P2-2 | Desktop chat overlapped the dock | Fixed | `6be7347` |
| P2-3 | Launcher stayed visible while chat was open | Fixed | `6be7347` |
| P2-4 | Time bar and dock read as one block | Fixed | `26e3e9c` |
| P2-5 | Narrow phones crop the east of Bangladesh | **Deferred:** needs a `MAX_BOUNDS` change, see [TEAMMATE_NOTE.md](TEAMMATE_NOTE.md) | none |
| P2-6 | Crowded tablet layout beside the panel | Fixed | `1f8ef30` |

Also done: motion and reduced motion (PRD decision 26) in `312607c`, `viewport-fit=cover` and `dvh` in `55a42fb`, and the test baseline in `8e9357e`.

### Regression found during close-out

Slice 9 (`55a42fb`) gave the map attribution a 10px margin at every width. From 768px up, that lifted the "© OpenStreetMap contributors © CARTO" credit behind an open district panel. Fixed in `63b375c`: only the compact phone control keeps the 10px.

| Credit with the panel open, at 768, 1024 and 1440px wide | Slice 9 | After the fix |
| --- | --- | --- |
| Strip area visible | 34% | 77% |
| Credit text visible | partly hidden | 100% |

The rest of the strip is padding behind the panel's bottom edge. The old test never opened a panel. `map-ux.spec.ts` now checks the credit text with the panel open at three widths, and fails if the old margin returns.

## Before and after

| Measure | Baseline | Final | Target |
| --- | --- | --- | --- |
| Clear canvas, `390×844`, no event banner | not measured | 81.23% | at least 80% (ADR 0002) |
| Clear canvas, `390×844`, sample event banner | 79.89% | 75.38% | none set |
| Clear canvas, `1440×900`, no event banner | not measured | 93.98% | at least 90% |
| Clear canvas, `1440×900`, sample event banner | 90.88% | 90.04% | none set |
| Right panel top at `768×1024`, Food | 174px | 78px | 8px under the first top-bar row |
| Right panel top at `768×1024`, Weather | 132px | 78px | same |
| Right panel top at `768×1024`, plain map and News | 78px | 78px | same |
| Mobile time bar height, News and Weather | overflowed its card at 360px | 98px, no overflow | 96–112px |
| Overlapping HUD zones in the test matrix | alert covered by national news, among others | 0 | 0 |
| Clipped district tab or dock labels | tabs clipped at every width | 0 | 0 |
| Chat × | 24×33px | 44×44px | 44×44px |
| Web font preloads on `/` | 2 | 2 | 2 |

The baseline build showed the sample event banner, so compare its coverage only with the "sample event banner" rows. The labelled dock and the two-line event headline cost some canvas on phones; ADR 0002 accepts this for the dock. The panel tops marked "Baseline" were measured just before Slice 8.

## Test results

| Check | Result |
| --- | --- |
| ESLint on touched files, `tsc --noEmit` | Pass |
| `bun run test:unit` | 440 of 440. One earlier run had a `boundary.test.ts` timeout, the flake listed in `BASELINE.md` |
| Chatbot `test:ui` | 40 of 40 |
| `e2e/map-ux.spec.ts` | 161 of 161, 0 skipped, no console errors in the tests that check them. The run before it had 2 timeouts while waiting for the map to load; both tests then passed 5 of 5 repeats |
| Older E2E suites | 10 passed, 16 failed. All 16 are among the 17 baseline failures. The 17th, `qa-v2.spec.ts:157`, passes because Slice 5 lowered its `390×844` gate to 80% and excluded the event banner (ADR 0002) |
| `axe`, News, Food with a district, and Weather at four sizes | No serious or critical issue |
| `axe`, mobile chat | One serious contrast issue in the empty-state text. Its colour predates this work |
| Final `bun run build`, no API URLs set | Pass. `.next` holds this build |

## Design review

⚠️ DEGRADED: single-context. One agent, which also did the work, gave these scores. The baseline was also scored by a single agent.

| Score | Baseline | Final |
| --- | --- | --- |
| Audit | 12/20 | 15/20: accessibility 3, performance 3, theming 3, responsive 3, implementation integrity 3 |
| Critique | 21/36 | 26/36: status 3, real-world match 3, control 3, consistency 3, error prevention 3, recognition 3, efficiency 3, minimalism 3, help 2 |

Performance was not profiled. Its score reflects the removed blur and looping animations. The source detector reports no findings.

## Known limits

- **Not verified on iOS.** Safe-area insets, `dvh` and touch feel need a check on a real iPhone.
- **Chromium only.** Safari and Firefox were not tested.
- **The sheet covers the map credit on phones** while a district is open, as it did before this work. The credit is readable again when the sheet closes.
- **The attribution toggle** responds over 44px across but only about 32px up and down on phones, because the dock sits just above it.
- **Closing a sheet or drawer is instant**, with no exit animation.
- **Closing a drawer does not return focus** to the control that opened it.
- **Some secondary lines are still 10–12px**, below the 14px aim.
- **Dark theme credit:** the "OpenStreetMap" and "CARTO" links are dark grey on a grey strip. They can be read, but contrast is low. This work did not change those colours.
- **District panel notices and phone numbers** still use Latin digits in Bangla, such as "2026-11-18". The P1-5 fix covers the time bars and the national news count.
- **On very short windows**, desktop chat may cover the time bar.

Issues for other owners are in [TEAMMATE_NOTE.md](TEAMMATE_NOTE.md).

## How to reproduce

Use Node, not Bun, for Playwright and `next start`. In PowerShell:

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
$env:NEXT_PUBLIC_E2E = "1"
$env:NEXT_PUBLIC_NEWS_API_BASE_URL = "http://127.0.0.1:8001"
$env:NEXT_PUBLIC_FOOD_API_BASE_URL = "http://127.0.0.1:8002"
$env:NEXT_PUBLIC_TRAVEL_API_BASE_URL = "http://127.0.0.1:8005"
$env:MAP_QA_OUT_DIR = "C:\path\outside\the\repo"
bun run build
bunx playwright test e2e/map-ux.spec.ts
```

- Nothing needs to listen on those ports; the suite mocks the requests.
- The basemap comes from CARTO's live servers, so the suite needs internet access. If a test times out in `waitForMapReady`, suspect the network first and rerun.
- **Leave `NEXT_PUBLIC_WEATHER_API_BASE_URL` unset.** With it set, weather requests are refused and the console-error checks fail.
- Without `MAP_QA_OUT_DIR`, the screenshot tests are skipped.
- For the older suites, rebuild without `NEXT_PUBLIC_NEWS_API_BASE_URL`.
- Afterwards, rebuild in a new shell, so `.next` does not keep the placeholder URLs.

Screenshots are kept outside the repo, in `C:\dev\CloudCamp\map-ux-audit\`: `baseline`, `slice-00` and `slice-11`.

## Before pushing

Review `git log origin/main..main`, then push by hand. Check the map on an iPhone after deploying.
