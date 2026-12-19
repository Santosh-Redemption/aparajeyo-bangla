# Map UX: items for other owners

We found these during the map UX audit (2026-12-17). Except where marked **Resolved**, they are outside the cosmetic scope of this work and are still open. Last updated 2026-12-19. Results: [CLOSEOUT.md](CLOSEOUT.md).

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

Touch targets measured on mobile, against our 44×44px standard:

| Control | Before | Now | Status |
| --- | --- | --- | --- |
| Close chat (×) | 24×33 | 44×44 | **Resolved** in `f9807ce`, checked in the browser in Slice 6 |
| Send | 58×36 | 58×36 | Open: 8px too short |

Also open:

- **Low contrast:** `axe` reports a serious contrast issue on the empty-chat text (`src/features/chatbot/ui/ChatPanel.tsx:119`, `text-amber-950/60`). The colour predates this work.
- **Desktop chat blur:** the panel still blurs the map behind it. Other large surfaces no longer do.

## Food (`src/features/food`)

Community filter pills in `<DistrictFoodCommunity>` are slightly narrow on mobile:

| Control | Size |
| --- | --- |
| "সব" | 41×44 |
| "প্রশ্ন" | 43×44 |

A 44px minimum width would fix both.

## Language toggle (`src/components/shared/TactileToggles.tsx`)

The inactive label ("EN" or "বাং") has 3.3:1 contrast in the light theme; normal text needs 4.5:1. This work did not change that file.

## Older E2E tests

`BASELINE.md` lists **17** failing tests from before this work. On 2026-12-19, **16** of them still fail and no new test does. The 17th, `qa-v2.spec.ts:157`, passes because its canvas target was changed on purpose ([ADR 0002](adr/0002-labelled-dock-over-canvas-coverage.md)).

Most have stale expectations: English text in a Bangla-first app, alert UI that is hidden without a News API URL, or a Food mock with no `attributions`. `BASELINE.md` lists the cause of each.

## Map polish for later

Small items in the map UI itself. None blocks release.

- **Attribution toggle on phones:** its hit area is 44px wide but only about 32px high, because the dock sits just above it.
- **Focus after closing a drawer:** the news, alert and event drawers do not return focus to the control that opened them.
- **Closing is instant:** sheets and drawers unmount without an exit animation.
- **iOS safe areas:** **not verified on iOS.** Someone needs to check the notch and home-indicator spacing on a real iPhone.
