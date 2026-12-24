# News, alert and event drawers share a shell, not `MapPanel`

Status: superseded, 2026-12-24

On mobile these three drawers look and size differently from the district and place sheet. We give them a shared visual shell (radius, surface, `dvh` height, safe-area padding, header, 44px close button) but do not move them into `MapPanel`. Moving them would give them detents, which changes stored panel state, focus and Back-button behaviour. That is beyond a cosmetic change.

## Consequences

- These drawers do not drag, so they must not show a drag handle.
- Heights differ on purpose: news and alert use `78dvh`, while the event drawer uses `68dvh` so its stepper stays visible above it.
- A future move into `MapPanel` is a functional change and needs its own decision.

## Superseding Decision (2026-12-24)

News, Alert, and Developing Event drawers now render inside `MapPanel` so they share the same swipeable mobile bottom-sheet UX (`peek` `30dvh` -> `half` `50dvh` -> `full` `92dvh`, drag-down-to-close) as Food (`PlacePanelV2`) and Travel (`TravelPlacePanelV2`). `useMapStore` resets `panel.detent` to `'peek'` and `panel.minimized` to `false` on open/close (keeping `panel.open: false` for URL serialization), `resolveV2PanelCamera` removes the fixed `drawer` height override, and `drawerShell.ts` now holds only shared header/action/close-button styling.
