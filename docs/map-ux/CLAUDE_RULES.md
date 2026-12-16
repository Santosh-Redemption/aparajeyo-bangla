# Map UX polish: binding rules

These rules bind every Map UX session (mobile, tablet, desktop). Read them, then [CONTEXT.md](CONTEXT.md), before doing anything.

## 1. Scope: cosmetic and UX layout only

Allowed changes are strictly:

- visual hierarchy, spacing, typography rhythm
- responsive layout, safe-area and viewport sizing (`100dvh`)
- touch targets (`>=44px`)
- mobile bottom-sheet and desktop side-panel ergonomics
- z-index coordination
- keyboard focus and accessibility
- CSS and micro-interaction transitions that respect `prefers-reduced-motion`

## 2. No functional or data-flow changes

Never change API calls, endpoints, query params, store schemas or state logic, MapLibre data layers, sources or filtering behaviour, deep-link parsing or navigation, or review, community or chatbot logic.

Never unmount or remount the MapLibre canvas across breakpoints.

## 3. Off-limits files (never edit)

- `src/features/food/**`
- `src/features/chatbot/**`
- `.github/workflows/**`
- `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/seo.tsx`, `src/app/opengraph-image.tsx`, `public/googledbdd33dc19a396b6.html`
- `src/lib/mapUrlState.ts`, `src/store/**`, and any API or service files
- `package.json` and `bun.lock`: no new dependencies without the user's explicit approval during `/grill-with-docs`

## 4. Protected invariants (must pass every slice)

- **`<ChatPanel>` mount contract:** `z-[35]`, below the drawers; `--panel-inset-right` desktop offset; `isMobile` behaviour; no `router.push`.
- **`<DistrictFoodCommunity>` mount contract** inside `DistrictPanelV2.tsx`: one clean scroll container, full `360px–400px` mobile width, zero horizontal overflow.
- **SEO on `/`:** the `sr-only` `<h1>`, summary and crawlable links stay; all URL query params stay intact (the brief says 12; the parser reads more, and all of them are protected, see CONTEXT.md); zero new web fonts (keep the 2-preload `Anek Bangla` budget).
- **Bangla-first layout:** `Anek Bangla` labels fit cleanly in light and dark at `360×800`, `390×844`, `768×1024` and `1440×900`.
- **WebGL performance:** no large-area heavy `backdrop-filter: blur()` over the MapLibre canvas.
- **No binaries in git:** no screenshots or binary assets are committed. Save all visual audit files in `C:\dev\CloudCamp\map-ux-audit\`.

## 5. Skill governance (one role each, no conflicting calls)

| Skill | Only role |
| --- | --- |
| `mattpocock/skills` (`/grill-with-docs`, vertical-slice tickets in `docs/map-ux/issues/`) | Architecture and plan lock before any UI code edit |
| `impeccable` | `critique` / `audit` for baseline diagnosis; `polish` / `harden` for existing components |
| `emilkowalski/skills` | Motion curves; interruptible sheet, drawer and popover transitions; touch gestures |
| `taste-skill` (`design-taste-frontend`) | Spacing and visual-hierarchy sanity check only. **Strictly forbidden** to introduce marketing sections, shaders, stock photos or external fonts |
| Playwright MCP | Mandatory visual verification gate before any slice is marked complete: `360×800`, `390×844`, `768×1024`, `1440×900`, Bangla and English, light and dark |

## 6. Git and QA gates

- Stay on `main`. Never create or switch branches.
- **Local commits only. Never push.** The user pushes once all slices are complete.
- Every UI slice must pass:
  - `bunx eslint --max-warnings=0` on touched files
  - `bun run test:unit` with all existing tests green
  - zero console errors in Playwright
  - explicit before/after visual verification
