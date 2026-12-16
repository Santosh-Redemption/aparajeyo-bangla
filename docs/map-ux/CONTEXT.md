# Map UI inventory

Read from `main` at `0a3a959` on 2026-12-17. Static reading only: nothing here has been verified in a browser. Paths are relative to `src/`.

Rules for changing any of this: [CLAUDE_RULES.md](CLAUDE_RULES.md). Earlier design spec: `docs/map-ui-v2/SPEC.md`.

## Component tree

```
app/layout.tsx                     fonts, globals.css, <html lang="bn">
└─ app/page.tsx                    SiteJsonLd, sr-only <h1> + summary + links
   └─ app/MapPageClient.tsx        dynamic(ssr:false) + loading spinner
      └─ components/MapShell       theme/lang/URL hydration, geolocation
         └─ MapProvider
            ├─ map/BangladeshMap   MapLibre canvas + hover tooltip
            ├─ hud/MapHudV2        root: fixed z-20, data-testid="map-hud-v2"
            │  ├─ background wrapper (inert while the mobile sheet is full)
            │  │  ├─ top bar
            │  │  │  ├─ SearchComboboxV2
            │  │  │  ├─ filter strips (inline >=1024px, stacked below <1024px):
            │  │  │  │   Food / Travel / Weather / AlertsFilterStripV2
            │  │  │  └─ app controls: AlertBell + language and theme toggles
            │  │  │      (<768px: overflow Popover)
            │  │  ├─ banners: CriticalAlertBanner, DevelopingEventBanner
            │  │  ├─ map/MapControls (with hud/LayersMenu)
            │  │  ├─ hud/MapKeyV2 (legend)
            │  │  ├─ hud/FirstRunHint
            │  │  ├─ hud/LensDock (the overlay/lens switcher)
            │  │  ├─ news lens: NationalNewsBanner, then
            │  │  │   NewsTimeBar or DevelopingEventStepper
            │  │  ├─ weather: WeatherTimeBar (NewsTimeBar and WeatherTimeBar
            │  │  │   share map/BstTimeBar)
            │  │  ├─ FoodRankedList / TravelRankedList
            │  │  ├─ companion/CompanionDock (TigerCompanion launcher)
            │  │  └─ chat wrapper → <ChatPanel>
            │  ├─ drawer/NewsPinDrawer, AlertDetailDrawer, DevelopingEventDrawer
            │  └─ hud/MapPanel (desktop column / mobile sheet)
            │     └─ TravelPlacePanelV2 | PlacePanelV2 | DistrictPanelV2
            │        └─ tabs: overview, weather (WeatherTab), alerts,
            │           news (NewsAggregatorTab), food (<DistrictFoodCommunity>),
            │           travel
            └─ food toast (role="status")
```

HUD primitives: `hud/primitives/` (`HudSurface`, `IconButton`, `Popover`, `SegmentedControl`, `Switch`, `Chip`). Toggles: `shared/TactileToggles`.

## Z-index

`MapHudV2`'s root (`fixed z-20`) creates a stacking context. Every HUD value below is local to it. The top bar (`fixed z-30`) creates another, so values inside it cannot rise above 30 within the HUD.

| z | Element | Context |
| --- | --- | --- |
| auto | MapLibre canvas | shell |
| 20 | HUD root | shell |
| 50 | Food toast (`MapShell`), sits above the whole HUD | shell |
| 20 | map controls, legend, hint, dock | HUD |
| 25 (29 when "others" popover open) | banners | HUD |
| 30 | top bar; map controls while LayersMenu is open | HUD |
| 30 | time bar, event stepper, national news banner, ranked lists | HUD |
| `--z-popover` (30) | `Popover`, `IconButton` and toggle tooltips | nearest context |
| 35 | chat panel, companion dock | HUD |
| 36 | companion dock while mobile chat is open | HUD |
| 39 | mobile full-sheet backdrop (`MapPanel`) | HUD |
| 40 | `MapPanel`; news, alert and event drawers and their mobile backdrops | HUD |
| 50 (local) | search dropdown (inside top bar); national news list (inside its banner) | nested |

`.paper-grain::before` uses `z-index: 60`; no Map component reading found it applied.

## CSS tokens (`app/globals.css`)

- HUD: `--hud-bg`, `--hud-border`, `--hud-shadow`, `--hud-blur` (12px), `--hud-text`, `--hud-text-muted`
- Lens and alert colour: `--map-brand`, `--lens-food|news|travel`, `--alert-critical|high|advisory`
- Radius: `--radius-hud-container` 16px, `-control` 12px, `-chip` 9999px
- Z scale: `--z-map` 0, `--z-hud` 20, `--z-popover` 30, `--z-panel` 40, `--z-toast` 50. Components mostly hard-code `z-*` classes; only `--z-popover` is referenced.
- Motion: `--motion-fast` 150ms, `--motion-base` 200ms (both 0ms under reduced motion), `--motion-ease`
- Dark mode: `.dark` class on `<html>` and the shell; `.theme-transitioning` cross-fade (360ms)

Set at runtime on the HUD root:

| Variable | Value |
| --- | --- |
| `--panel-inset-right` | `0px`, or panel width + 16 (`376px` / `416px`) when a panel or drawer is open at `>=768px` |
| `--sheet-inset-bottom` | `0px`, or `30dvh` / `60dvh` / `92dvh` on mobile |
| `--panel-top-offset` | measured top-bar bottom + 8, minimum 68px |

## Breakpoints

JavaScript (`MapHudV2`, `window.innerWidth/innerHeight` through `useSyncExternalStore`):

| Condition | Meaning |
| --- | --- |
| width `<768` | `isMobile`: bottom sheet, overflow menu, full-screen chat, 12px gutter (else 16px) |
| width `>=1024` | `isDesktopWide`: inline filters, 400px panel (else 360px) |
| width `<1280` with a drawer open | legend stacks above the dock |
| height `<500` | `isShortViewport`: sheet capped at `half`, compact dock |

Tailwind classes use `sm:`, `md:`, `max-md:`, `lg:` and `xl:` (mostly `md` / `max-md`). Map hooks and `lib/mapPadding.ts` also branch on 768px.

## Viewport units and safe areas

- `100dvh`: shell and HUD root. Sheet detents 30/60/92dvh (`lib/mapSheet.ts`). Desktop chat `min(600px, 100dvh - 140px)`. Search results `min(60dvh, 26rem)`.
- Not `dvh`: loading screen `h-screen`; `FoodRankedList` and `TravelRankedList` `max-h-[calc(100vh-12rem)]`; News and Alert drawers `max-md:h-[78vh]`. The event drawer uses `68dvh`.
- `body { min-height: 100vh; overflow-y: auto }` in the base layer.
- `env(safe-area-inset-*)` is used in `MapHudV2`, `MapPanel` and `CompanionDock`. No `viewport-fit=cover` was found (no `viewport` export), so on iOS these insets are expected to resolve to 0.
- The three news, alert and event drawers have no safe-area padding in their container classes.

## Panel and sheet behaviour (`hud/MapPanel.tsx`)

- `>=768px`: non-modal column docked on the **right** (16px), top at `--panel-top-offset`. (Its doc comment says "left column"; the style sets `right`.)
- `<768px`: bottom sheet, detents `peek` / `half` / `full`. Handle is draggable and also a button (44px). `full` is modal: focus trap, inert background, blurred backdrop.
- Uses `backdrop-blur-xl` on the panel itself, as do the news drawer and others: check against the WebGL rule.
- `DistrictPanelV2` scroll container: one `flex-1 overflow-y-auto ... px-5 py-4` below the header and tab list (a second identical branch serves the other load state).
- MapLibre padding follows the panel via `computeV2MapPadding` (`lib/mapPadding.ts`).

## Protected contracts

### `<ChatPanel>` (`features/chatbot`, off-limits)

Props: `lang`, `selectedDistrictPcode: string | null`, `lens: "map" | "food" | "news"`, `navigate: Navigate`, `onClose?`, `className?`, plus optional `apiBaseUrl`, `foodApiBaseUrl`, `wakeBannerDelayMs`, `wakeRetryMs`, `wakeTimeoutMs`.

`ChatPanel` has **no `isMobile` prop**. `isMobile` is host state in `MapHudV2` that drives the wrapper.

Mounted in `MapHudV2` only while `chatOpen`:

- wrapper `data-hud-zone="chat"`, `z-[35]`
- mobile: `fixed inset-0`, `className="rounded-none"`
- desktop: 380px wide, `right: calc(var(--panel-inset-right) + 16px)`, `bottom: 40px + safe area`
- passes `lang={language}`, `lens={lens === 'travel' ? 'map' : lens}`, `navigate={navigateFromChat}`
- `navigateFromChat` calls `applyChatDeepLink` (`lib/chatNavigation.ts`), which updates the store without `router.push`; on mobile it then closes the chat

`CompanionDock` (props include `chatOpen`, `onToggleChat`, `isMobile`, `isPanelOpen`) positions itself relative to the same chat height expression, so change both together.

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

- Unit (`bun run test:unit`): `tests/unit/`, including `mapPadding`, `mapSheet`, `mapUrlState`, `mapStore`, `panels`, `primitives`, `tokens`, `chatNavigation`.
- E2E: `e2e/` (`hud-v2`, `map-smoke`, `qa-v2`, `weather-v2`, `developing-events`). `playwright.config.ts` starts the server with `node`.
- `data-testid` and `data-hud-zone` attributes are test hooks: keep them.

## Candidates to check in the baseline audit

Found by reading, not yet reproduced:

1. Missing `viewport-fit=cover`.
2. `vh` instead of `dvh` in ranked lists and two drawers.
3. News, alert and event drawers do not use `MapPanel`'s sheet, so mobile sheet behaviour differs.
4. Blur on large surfaces over the canvas.
5. Fixed pixel offsets for legend, dock, time bar and national banner (`top-[68px]`, `top-[122px]`, `bottom-[92px]`, `right-[436px]`) may collide with taller Bangla content.
