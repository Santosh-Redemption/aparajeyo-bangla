# Map UX: items for other owners

We found these during the map UX audit (2026-12-17). Last updated 2026-12-19. Results: [CLOSEOUT.md](CLOSEOUT.md).

Everything the audit found that sat outside the cosmetic scope is now fixed, except the two notes under [Still open](#still-open).

## Resolved

| Item | Commit | How it was checked |
| --- | --- | --- |
| Chat close (×) was 24×33px | `e128058` | 44×44 in the browser (Slice 6) |
| Chat Send was 58×36px | `7c8a966` | 58×44 at `360×800`, `e2e/map-ux.spec.ts` |
| Empty-chat text failed contrast (`text-amber-950/60`) | `7c8a966` | `axe` `color-contrast`, light and dark, no violations |
| Desktop chat blurred the map | `7c8a966` | computed `backdrop-filter: none` at `1440×900` |
| Food community pills "সব" (41×44) and "প্রশ্ন" (43×44) were narrow | `52764fc` | both 44×44 at `360×800`, Bangla, light and dark, no overflow |
| `?lens=food&district=dhaka` sometimes opened the Alerts tab | `80295d0` | unit test `mapLensUrlSection.test.ts` |
| Bangladesh cropped on narrow phones | `80295d0` | `MAX_BOUNDS` widened, `minZoom` 5.0; country-in-view test |
| Map crashed when browser storage was blocked | `80295d0` | unit test `mapBlockedStorage.test.ts`. `reviewerToken.ts` already read storage inside `try`, so it needed no change |
| Language toggle inactive label was 3.3:1 | `6312c62` | 8.9:1 |
| Drawers did not return focus to their opener | `6312c62` | `e2e/map-ux.spec.ts` |
| Sheets and drawers closed with no exit animation | `6312c62` | exit-ghost test |
| Selecting a district, or "Show food in …", never zoomed the map. The HUD's padding update (`setPadding` or `easeTo`) ended the `flyTo` or `fitBounds` that had just started | `06538a2` | Dhaka click reaches zoom 8.8 and "Show food" fits closer, `e2e/hud-v2.spec.ts` "Chunk 11"; unit test `mapPadding.test.ts` |
| The 16 older E2E failures (15 from stale expectations and mocks, 1 from the zoom bug above) | this session's `test(map-ux)` commit | see [CLOSEOUT.md](CLOSEOUT.md#test-results) |

## Still open

### Short phones: attribution toggle is 44×32

On phones shorter than 700px (`360×640`) the attribution toggle responds over 44px across but only about 32px up and down. Making it 44×44 there would push the dock over the Weather zoom buttons. It is a full 44×44 at `360×800` and `390×844`.

### Not verified on iOS

The notch and home-indicator spacing (`viewport-fit=cover`, `dvh`, safe-area insets) were checked in Chromium only. **Not verified on iOS.** Check on a real iPhone after Vercel deploys.
