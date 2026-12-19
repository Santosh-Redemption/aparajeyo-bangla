# Map UX close-out (Slice 11)

Measured on 2026-12-19 on Windows 11, Chromium only, against the [Slice 0 baseline](BASELINE.md) and the 2026-12-17 audit.

**Result:** every P0, P1 and P2 finding is fixed. The items first listed for other owners are fixed too (see [TEAMMATE_NOTE.md](TEAMMATE_NOTE.md)). Two notes remain: the attribution toggle is 44×32 on short phones, and safe-area behaviour is **not verified on iOS**. One more bug, found in the final cleanup, is also fixed (see [Camera fix](#camera-fix-found-in-the-final-cleanup)).

Nothing has been pushed. The work is a series of local commits on `main`, after `0a3a959`.

## Findings

| ID | Finding | Status | Commit |
| --- | --- | --- | --- |
| P0-1 | National news banner covered the critical alert | Fixed: one measured banner column | `5fd38ee` |
| P0-2 | District tab labels unreadable | Fixed: scrollable row of full labels | `ec61d5a` |
| P0-3 | Peek sheet showed no usable content | Fixed: title, chips and tabs at peek | `ec61d5a` |
| P0-4 | News time bar overflowed at 360px | Fixed: two rows, no overflow | `aada61b` |
| P1-1 | Tiger launcher landed on other controls | Fixed: placed above the measured bottom stack | `3467ac1` |
| P1-2 | Alert and event headlines cut off on phones | Fixed: two-line headlines. Longer event titles still end in "…" | `5fd38ee` |
| P1-3 | Touch targets under 44×44px | Fixed for the controls we own, except the attribution toggle (see [Known limits](#known-limits)) | `3789a80`; banners `5fd38ee`, time bar `aada61b`, chat × `e128058` |
| P1-4 | Dock was icon-only | Fixed: labels, icon-only below 500px height | `361f60d` |
| P1-5 | Latin digits and US dates in Bangla | Fixed. The opened date picker keeps the browser's language | `aada61b`; national count `5fd38ee` |
| P1-6 | Filter strips clipped with no scroll cue | Fixed: edge fade on sides with hidden content | `3789a80` |
| P1-7 | Time bar controls very small | Fixed: 44px controls | `aada61b` |
| P2-1 | Large blurred surfaces over the map | Fixed: removed from panels, sheets, drawers and both chats | `b62019f`; mobile chat `5adf9c8`; desktop chat `7c8a966` |
| P2-2 | Desktop chat overlapped the dock | Fixed | `5adf9c8` |
| P2-3 | Launcher stayed visible while chat was open | Fixed | `5adf9c8` |
| P2-4 | Time bar and dock read as one block | Fixed | `aada61b` |
| P2-5 | Narrow phones crop the east of Bangladesh | Fixed: `MAX_BOUNDS` widened, `minZoom` 5.0 | `80295d0` |
| P2-6 | Crowded tablet layout beside the panel | Fixed | `7a747eb` |

Also done: motion and reduced motion (PRD decision 26) in `6b11e24`, `viewport-fit=cover` and `dvh` in `b62019f`, and the test baseline in `81c661d`.

### Regression found during close-out

Slice 9 (`b62019f`) gave the map attribution a 10px margin at every width. From 768px up, that lifted the "© OpenStreetMap contributors © CARTO" credit behind an open district panel. Fixed in `ee9ff35`: only the compact phone control keeps the 10px.

| Credit with the panel open, at 768, 1024 and 1440px wide | Slice 9 | After the fix |
| --- | --- | --- |
| Strip area visible | 34% | 77% |
| Credit text visible | partly hidden | 100% |

The rest of the strip is padding behind the panel's bottom edge. The old test never opened a panel. `map-ux.spec.ts` now checks the credit text with the panel open at three widths, and fails if the old margin returns.

### Camera fix found in the final cleanup

Clicking a district, or "Show food in …", never zoomed the map. In maplibre-gl 6.19.0 `setPadding` is a `jumpTo`, and both it and `easeTo` end a running camera move. The HUD called one of them right after each `flyTo` or `fitBounds`. Fixed in `06538a2`:

- The fly and the fit carry the final panel padding themselves. The fit uses `absolutePadding`, so it no longer adds to the padding already on the map.
- The HUD's padding update waits for a running move to end, then corrects only what differs.
- Back and Forward still restore the camera saved in the URL instead of flying to the district.

| Dhaka | After a click | After "Show food" |
| --- | --- | --- |
| `1440×900` | zoom 8.80, centred left of the panel | zoom 9.85, whole district in view |
| `800×1000` | zoom 8.80, centred left of the panel | zoom 9.89, whole district in view |
| `390×844` | zoom 8.80, centred above the peek sheet | zoom 8.69, whole district in view |
| `360×640` | zoom 8.80, centred above the peek sheet | zoom 8.54, whole district in view |

Before the fix the zoom stayed at the country view.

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
| `bun run test:unit` | 458 of 458 |
| Chatbot `test:ui` | 43 of 43 |
| Food UI tests (`src/features/food/ui`) | 44 of 44 |
| Full Playwright suite, all six `e2e/*.spec.ts` files, one build with the News, Food and Travel placeholder URLs | 205 passed, 0 failed, 0 skipped. `developing-events` 3 of 3, `map-smoke` 7 of 7, `weather-v2` 1 of 1, `qa-v2` 4 of 4, `map-ux` 179 of 179, `hud-v2` 11 of 11 |
| Older E2E suites | 15 of the 16 baseline failures were fixed in the test files: English forced through `ab.lang` (`e2e/support/legacy.ts`), unmocked API ports answered, Food place mocks given `attributions`, sample alerts requested with `?alertsStatus=sample`, a live critical alert mocked where `?alertsStatus=live` is used. Two stale assertions changed: a live critical alert no longer outlines districts while the Alerts overlay is off (`16210e7`), and search results show no "Sample data" tag when the news API is live. The 16th, "Chunk 11", needed the camera fix. It now resets the view before clicking Dhaka, because the alert before it flies elsewhere, and its zoom check is stricter (above 9, was 7.5). The panel padding check in `hud-v2` polls, because the padding now animates with the fly |
| Chat and Food pills in a real browser | Send 58×44 at `360×800`; desktop chat `backdrop-filter: none`; "সব" and "প্রশ্ন" 44×44, no overflow, Bangla light and dark; `axe` `color-contrast` on the empty chat: 0 violations, light and dark |
| `axe`, four core states (`qa-v2.spec.ts`) | No serious or critical issue |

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
- **The attribution toggle** responds over 44px across but only about 32px up and down on phones shorter than 700px, because the dock sits just above it. It is 44×44 on taller phones.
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
node node_modules/playwright/cli.js test
```

- Nothing needs to listen on those ports; the suite mocks the requests.
- The basemap comes from CARTO's live servers, so the suite needs internet access. If a test times out in `waitForMapReady`, suspect the network first and rerun.
- **Leave `NEXT_PUBLIC_WEATHER_API_BASE_URL` unset.** With it set, weather requests are refused and the console-error checks fail.
- Without `MAP_QA_OUT_DIR`, the screenshot tests are skipped.
- One build with all three URLs serves every suite.
- Afterwards, rebuild in a new shell, so `.next` does not keep the placeholder URLs.

Screenshots are kept outside the repo, in `C:\dev\CloudCamp\map-ux-audit\`: `baseline`, `slice-00` and `slice-11`.

## Before pushing

Review `git log origin/main..main`, then push by hand. Check the map on an iPhone after deploying.
