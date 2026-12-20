# Map UI inventory

First read from `main` at `0a3a959` on 2026-12-17. Updated on 2026-12-19 to match `6b11e24`, after Slices 0–10, and on 2026-12-20 for the HUD refinement (Layers menu, bell, time bars, mobile chat). Paths are relative to `src/` unless they start with `docs/`, `e2e/` or `tests/`.

Rules for changing any of this: [CLAUDE_RULES.md](CLAUDE_RULES.md). Design spec: `docs/map-ui-v2/SPEC.md`. Measured results: [CLOSEOUT.md](CLOSEOUT.md).

## Component tree

```
app/layout.tsx                     fonts, globals.css, <html lang="bn">
└─ app/page.tsx                    SiteJsonLd, sr-only <h1> + summary + links
   └─ app/MapPageClient.tsx        dynamic(ssr:false) + loading spinner
      └─ components/MapShell       theme/lang/URL hydration, geolocation
         └─ MapProvider
            ├─ map/BangladeshMap   MapLibre canvas + hover tooltip
            ├─ hud/MapHudV2        root: fixed z-20, data-testid="map-hud-v2"
            │  ├─ background layer (inert while the mobile sheet is full
            │  │  or mobile chat is open)
            │  │  ├─ top bar
            │  │  │  ├─ first row: SearchComboboxV2, inline filter strip (>=1024px),
            │  │  │  │   app controls (AlertBell, language and theme toggles;
            │  │  │  │   <768px: overflow Popover)
            │  │  │  └─ stacked filter strips (<1024px):
            │  │  │      Food / Travel / Weather / AlertsFilterStripV2
            │  │  ├─ top banner column (data-hud-zone="banners"), in this order:
            │  │  │   CriticalAlertBanner (not in the Alerts lens), then in the news
            │  │  │   lens NationalNewsBanner or (mobile) DevelopingEventStepper
            │  │  ├─ map/MapControls, left edge, with hud/LayersMenu: overlay switches,
            │  │  │   DevelopingEventsSection, MapKeyV2 (legend)
            │  │  ├─ hud/FirstRunHint
            │  │  ├─ hud/LensDock (the overlay/lens switcher)
            │  │  ├─ time bar slot above the dock: NewsTimeBar, WeatherTimeBar
            │  │  │   (both use map/BstTimeBar) or (>=768px) DevelopingEventStepper
            │  │  ├─ FoodRankedList / TravelRankedList
            │  │  └─ companion/CompanionDock (TigerCompanion launcher)
            │  ├─ chat wrapper → <ChatPanel> (outside the background layer)
            │  ├─ drawer/NewsPinDrawer, AlertDetailDrawer, DevelopingEventDrawer
            │  │   (shared look: drawer/drawerShell.ts)
            │  └─ hud/MapPanel (desktop column / mobile sheet)
            │     └─ TravelPlacePanelV2 | PlacePanelV2 | DistrictPanelV2
            │        └─ tabs: overview, weather (WeatherTab), alerts,
            │           news (NewsAggregatorTab), food (<DistrictFoodCommunity>),
            │           travel
            └─ food toast (role="status")
```

HUD primitives: `hud/primitives/` (`HudSurface`, `IconButton`, `Popover`, `SegmentedControl`, `Switch`, `Chip`, `ScrollRail`). `ScrollRail` is the one horizontal scroller for district tabs, filter strips and event day chips. It fades 18px only on sides that hide content. Toggles: `shared/TactileToggles`.

## Measured stacks

Layers do not use fixed offsets that depend on another layer's height. `MapHudV2` measures two stacks and publishes their edges as CSS variables ([ADR 0001](adr/0001-measured-hud-stacks.md)).

- **Top column:** starts under every top-bar row (`--hud-top-bar-bottom`). Ranked lists start under its bottom edge (`--hud-top-column-bottom`).
- **Bottom stack**, from the bottom: dock, time bar, then hint, with 8px gaps. The launcher sits at the right edge, 8px above the dock or the peek sheet. At 768–1023px with a panel or drawer open, the time bar sits one launcher row higher.
- The map controls move up when the bottom stack needs their space. The zoom buttons hide only when the controls would reach the banner column. On mobile, all map controls hide while the sheet is above peek or a drawer is open.
- A new HUD element joins a stack and carries `data-hud-zone`.

The alert and national news banners share `BannerCard` and `BannerPill` (`CriticalAlertBanner.tsx`), so their size, radius, padding, shadow and type always match:

- **`>=768px`, `card`:** 280px cards, one above the other, left-aligned under the search bar with an 8px gap. The headline always keeps room for two lines, so both cards have the same height. Below 1024px their buttons are 44px.
- **`<768px`, `pill`:** one 44px row of 36px pills: icon, short label and count. The alert pill counts the alerts that qualify for the banner. The full headline stays in each pill's accessible name.

The alert banner is hidden while the Alerts lens is on, because the filter bar and the pins already show every alert. It no longer hides an alert that repeats the spotlight event: that event has no card on the canvas now.

## Top-bar islands

Home, search and the app controls all use `.hud-island` (`globals.css`): 44px tall with the border included, 12px radius, one border and shadow. The lens filter bars are 44px too. A 44px `IconButton` inside an island takes `.hud-island-button`, so its hover fill stays inside the border.

Badges stop at `99+` (`formatBadgeCount` in `hud/alertBadge.ts`). The bell badge counts only alerts not yet seen in the open popover. Seen ids are kept in `localStorage` under `ab.seenAlerts`, and in memory when storage is blocked. The store does not know about them.

## Layers menu

The Layers menu holds the developing events and the map key, so neither sits on the canvas. The section shows the count of all active events, the open event (or the spotlight), and the others behind a toggle. The red dot on the Layers button means that developing events are active. The key follows the active lens and overlays, and is absent on the plain map.

## Z-index

`MapHudV2`'s root (`fixed z-20`) creates a stacking context, so every HUD value below is local to it. The top bar (`fixed z-30`) creates another. The background layer is `fixed` too, so it is also a stacking context: with no `z-index` it sits under the chat, drawers and panel, and everything in it goes with it.

| z | Element | Context |
| --- | --- | --- |
| auto | MapLibre canvas | shell |
| 20 | HUD root | shell |
| 50 | Food toast (`MapShell`), sits above the whole HUD | shell |
| auto (41 at `>=768px` while a filter popover is open with a panel or drawer, minimized panel included) | background layer | HUD |
| 20 | map controls, hint, dock | background layer |
| 25 | banner column, including national news | background layer |
| 30 | top bar | background layer |
| 30 | time bar or desktop event stepper, ranked lists | background layer |
| `--z-popover` (30) | `Popover`, `IconButton` and toggle tooltips | nearest context |
| 35 | companion launcher | background layer |
| 35 | chat wrapper | HUD |
| 39 | mobile full-sheet backdrop (`MapPanel`) | HUD |
| 40 | `MapPanel`; news, alert and event drawers and their mobile backdrops | HUD |
| `--z-overlay` (60) | bell and Layers popovers, portalled to `<body>` (`Popover` with `portal`) | page |
| 50 (local) | search dropdown (inside top bar); national news list (inside its banner) | nested |

`.paper-grain::before` uses `z-index: 60`; no Map component reading found it applied.

## CSS tokens (`app/globals.css`)

- HUD: `--hud-solid` (opaque fill for popovers, lists and time bars), `--hud-bg`, `--hud-border`, `--hud-shadow`, `--hud-blur` (12px), `--hud-text`, `--hud-text-muted`
- Lens and alert colour: `--map-brand`, `--lens-food|news|travel`, `--alert-critical|high|advisory`
- Radius: `--radius-hud-container` 16px, `-control` 12px, `-chip` 9999px
- Z scale: `--z-map` 0, `--z-hud` 20, `--z-popover` 30, `--z-panel` 40, `--z-toast` 50, `--z-overlay` 60. Components mostly hard-code `z-*` classes; only `--z-popover` and `--z-overlay` are referenced.
- Motion: `--motion-fast` 150ms, `--motion-base` 200ms (both 0ms under reduced motion), `--motion-ease`
- Dark mode: `.dark` class on `<html>` and the shell; `.theme-transitioning` cross-fade (360ms)

Set at runtime on the HUD root:

| Variable | Value |
| --- | --- |
| `--panel-inset-right` | `0px`, or panel width + 16 (`376px` / `416px`) when a panel or drawer is open at `>=768px` |
| `--sheet-inset-bottom` | `0px`, or `30dvh` / `60dvh` / `92dvh` on mobile |
| `--panel-top-offset` | where the right panel and drawers start: 8px under the first top-bar row at 768–1023px, otherwise the same as `--hud-top-bar-bottom` |
| `--hud-top-bar-bottom` | bottom of the whole top bar, filter rows included, + 8 (minimum 68px) |
| `--hud-top-column-bottom` | bottom edge of the banner column |
| `--hud-dock-top` | top of the dock, or of the minimized sheet, measured up from the bottom of the screen |
| `--hud-bottom-stack-top` | top of the time bar if there is one, else of the dock, measured the same way |

## Breakpoints

JavaScript (`MapHudV2`, `window.innerWidth/innerHeight` through `useSyncExternalStore`):

| Condition | Meaning |
| --- | --- |
| width `<768` | `isMobile`: bottom sheet, overflow menu, full-screen chat, 12px gutter (else 16px) |
| width `768–1023` | `isTablet`: the panel starts under the first top-bar row; filters and banners keep to the width beside it |
| width `>=1024` | `isDesktopWide`: inline filters, 400px panel (else 360px) |
| height `<500` | `isShortViewport`: sheet capped at `half`, icon-only dock, chat may cover the time bar |

The dock label layout is a container query, not a viewport one: icon over a 12px label below 560px of dock slot, icon beside a 14px label from 560px ([ADR 0002](adr/0002-labelled-dock-over-canvas-coverage.md)).

Tailwind classes use `sm:`, `md:`, `max-md:`, `lg:` and `xl:` (mostly `md` / `max-md`). Map hooks and `lib/mapPadding.ts` also branch on 768px.

## Viewport units and safe areas

- `100dvh`: shell and HUD root. Loading screen `h-dvh`. Sheet detents 30/60/92dvh (`lib/mapSheet.ts`). News and alert drawers 78dvh on mobile, event drawer 68dvh. Search results `min(60dvh, 26rem)`.
- Desktop chat is at most 600px tall and shrinks to the room between the top bar and the bottom stack. Ranked lists and the national news list are also limited by the measured stacks.
- Not `dvh`: `body { min-height: 100vh; overflow-y: auto }` in the base layer, shared with other routes.
- `app/page.tsx` exports `viewport-fit=cover`, for `/` only. `env(safe-area-inset-*)` is used in `MapHudV2`, `MapPanel`, `CompanionDock`, `drawerShell.ts` and the map attribution rules in `globals.css`. **Not verified on iOS.**

## Panel and sheet behaviour (`hud/MapPanel.tsx`)

- `>=768px`: non-modal column docked on the **right** (16px), top at `--panel-top-offset` ([ADR 0003](adr/0003-detail-panel-docks-right.md)).
- `<768px`: bottom sheet, detents `peek` / `half` / `full`. The handle is draggable and also a button (44px). `full` is modal: focus trap, inert background, dimmed backdrop.
- The sheet follows the pointer 1:1 and settles in 200ms. A new drag can catch it while it settles. `snapDetentFromDrag` decides the detent.
- Panel, drawers and backdrops are solid, with no `backdrop-filter`. Small HUD pieces keep their blur.
- `DistrictPanelV2` has one scroll container, `district-panel-body` (`flex-1 overflow-y-auto … px-5 py-4`), below the header and the tab bar. The loading skeleton renders inside it; there is no second branch. At mobile peek it is hidden, and the tab bar takes the spare height.
- There is one tab bar and no summary chips. Overview shows only its icon (44×44px, named by `aria-label` and `title`). Alerts, News, Food and Travel carry a count badge, capped at "999+". Food and Travel counts are fetched when the panel opens, so a badge appears once its count has loaded, and not at all if the request fails.
- Choosing a tab at peek also opens the sheet to `half`.
- Minimized at `>=768px`, the panel is a 38px bar with the measured width of the app controls above it. Its 32px buttons respond over 44×44px, so the bar must not clip its overflow.
- The news, alert and event drawers share `drawerShell.ts` but stay outside `MapPanel`: no detents and no drag handle ([ADR 0004](adr/0004-drawers-share-shell-not-mappanel.md)). They take focus on open. On close it returns to the element that opened them, or to search when that element is gone. An event opened from the Layers menu returns it to the Layers button.
- MapLibre padding follows the panel via `computeV2MapPadding` (`lib/mapPadding.ts`).

## Protected contracts

### `<ChatPanel>` (`features/chatbot`, off-limits)

Props: `lang`, `selectedDistrictPcode: string | null`, `lens: "map" | "food" | "news"`, `navigate: Navigate`, `onClose?`, `className?`, plus optional `apiBaseUrl`, `foodApiBaseUrl`, `wakeBannerDelayMs`, `wakeRetryMs`, `wakeTimeoutMs`.

`ChatPanel` has **no `isMobile` prop**. `isMobile` is host state in `MapHudV2` that drives the wrapper.

Mounted in `MapHudV2` only while `chatOpen`:

- wrapper `data-hud-zone="chat"`, `z-[35]`
- mobile: the district sheet (z 40) is `invisible` but still mounted while the chat is open, so `selectedDistrictPcode` and the sheet's state are kept; Escape closes the chat first
- mobile: `fixed inset-0`, opaque background, `className="rounded-none !backdrop-blur-none"`
- desktop: 380px wide, `right: calc(var(--panel-inset-right) + 16px)`, 8px above the bottom stack (above the dock only when height is under 500px)
- the wrapper (`role="group"`, `tabIndex={-1}`) takes focus on open; closing returns it to the launcher, or to search when the launcher is hidden
- passes `lang={language}`, `lens={lens === 'travel' ? 'map' : lens}`, `navigate={navigateFromChat}`
- `navigateFromChat` calls `applyChatDeepLink` (`lib/chatNavigation.ts`), which updates the store without `router.push`; on mobile it then closes the chat

`CompanionDock` (props `chatOpen`, `onToggleChat`, `isMobile`, `aboveSheet`, `hidden`) is the 44px round launcher, level with the slider row of the mobile time bar. It is not shown while chat is open. On mobile it is also hidden at half and full, while a drawer is open and while a ranked list is open.

### `<DistrictFoodCommunity>` (`features/food/ui`, off-limits)

Props: `districtId` (ADM2_PCODE), `districtName`, `language`, `service`, `authorToken: string | undefined`, `onOpenPlace(id, coordinates)`, `children` (the Places content).

Mounted in the food tab of `DistrictPanelV2` with `key={districtPcode}`, `service={getFoodService()}`, `authorToken={getReviewerToken()}`, `onOpenPlace` → `selectPlace(id, 'map', coordinates)`.

### URL state

| Function | File | Role |
| --- | --- | --- |
| `parseV2UrlState(search)` | `lib/mapUrlState.ts` | pure parse into `ParsedV2UrlState` |
| `applyParsedV2UrlToStore(parsed)` | `lib/mapHistory.ts` | writes lens, overlays, selection, panel, filters; not theme or language |
| `applyV2NewsAndAlertsUrlState(parsed)` | `hooks/useMapUrlSync.ts` | developing event, news date and time, story and alert selection |

Order in `MapShell`'s `useLayoutEffect`: `hydratePreferences()` → `hydrateV2FromLocation()` → `applyV2NewsAndAlertsUrlState(parseV2UrlState(location.search))`. After that `useMapUrlSync(true)` (in `MapHudV2`) keeps URL and history in step.

Parameters the parser reads: `lens`, `overlay`, `view`, `metric`, `hour`, `date`, `time`, `event`, `eday`, `place`, `tplace`, `story`, `alert`, `pin`, `d`, `district`, `s`, `g`, `c`, `v`, `fd`, `sort`, `tc`, `ts`, `tv`, `ta`, `td`, `tsort`, `ll`, `z`.

`MapShell` also skips geolocation when any of `district`, `pin`, `d`, `place`, `tplace`, `story`, `alert`, `overlay`, `ll` is present.

## Existing tests

- Unit (`bun run test:unit`): `tests/unit/`, including `mapPadding`, `mapSheet`, `mapUrlState`, `mapStore`, `panels`, `primitives`, `scrollRail`, `tokens`, `chatNavigation`.
- E2E: `e2e/` (`map-ux`, `hud-v2`, `map-smoke`, `qa-v2`, `weather-v2`, `developing-events`). `map-ux` is the suite for this work. It needs a build with the API URLs set, and `MAP_QA_OUT_DIR` for its screenshot tests; see [CLOSEOUT.md](CLOSEOUT.md#how-to-reproduce). `playwright.config.ts` starts the server with `node`.
- `data-testid` and `data-hud-zone` attributes are test hooks: keep them.

## Candidates from the first reading

All five were addressed:

| Candidate | Result |
| --- | --- |
| Missing `viewport-fit=cover` | Added for `/` in Slice 9. Not verified on iOS |
| `vh` instead of `dvh` in ranked lists and two drawers | Changed in Slice 9 |
| News, alert and event drawers differ from `MapPanel`'s sheet | Shared visual shell in Slice 9. They stay separate on purpose (ADR 0004) |
| Blur on large surfaces over the canvas | Removed from mobile chat in Slice 6, and from the panel, drawers and backdrops in Slice 9. Desktop chat keeps its own blur (off-limits file) |
| Fixed offsets for legend, dock, time bar and national banner | Replaced by the measured stacks in Slices 1 and 3 |
