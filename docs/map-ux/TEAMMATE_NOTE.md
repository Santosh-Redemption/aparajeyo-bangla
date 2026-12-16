# Map UX: items for other owners

We found these during the map UX audit (2026-12-17). They are outside the cosmetic scope of this work, so we are not changing them.

## Map

### `?lens=food&district=dhaka` sometimes opens the Alerts tab

- **Seen:** on the live site, `/?lens=food&district=dhaka` sometimes settled on the Alerts tab, and the URL gained `s=alerts`. Expected: the Food tab.
- **Status:** intermittent, cause not investigated.
- **Where to start:** URL hydration in `src/components/MapShell.tsx`, `src/lib/mapHistory.ts` and `src/hooks/useMapUrlSync.ts`, and section selection in `src/store/useMapStore.ts`.

### Bangladesh is cropped on narrow phones

- **Seen:** at `360×800` the first view cuts off the east of the country.
- **Cause (calculated, not tested):** `MAX_BOUNDS` in `src/components/map/layers/types.ts` limits zoom-out to about 6.0 on an 800px-tall screen. The country is then about 428px wide, so changing the padding cannot fix it.
- **Possible fix:** loosen `MAX_BOUNDS`, which also lets people pan further away. `minZoom` is 5.5, which would make the country about 303px wide.

### The map can crash when browser storage is blocked

- **Cause (from reading the code, not reproduced):** when site data is blocked, reading `window.localStorage` can itself throw a `SecurityError`. `typeof window.localStorage` does read it, and these checks run before the `try` block:
  - `src/store/useMapStore.ts:147` (`readStorage`)
  - `src/store/useMapStore.ts:158` (`writeStorage`)
  - `src/lib/panelHelpers.ts:96` (`defaultLocalStorage`)
  - `src/lib/alerts.ts:112` (the same pattern with `sessionStorage`)
- **Suggested fix:** move the check inside the `try`.

This predates the map UX work.

## Chatbot (`src/features/chatbot`)

Touch targets below our 44×44px standard, measured on mobile:

| Control | Size |
| --- | --- |
| Close chat (×) | 24×33 |
| Send | 58×36 |

**Close is the more important one.** Slice 6 hides the tiger launcher while chat is open, so × becomes the only on-screen way to close chat on a phone.

## Food (`src/features/food`)

Community filter pills in `<DistrictFoodCommunity>` are slightly narrow on mobile:

| Control | Size |
| --- | --- |
| "সব" | 41×44 |
| "প্রশ্ন" | 43×44 |

A 44px minimum width would fix both.
