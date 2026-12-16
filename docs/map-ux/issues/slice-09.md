# Slice 09: Drawers, blur and viewport

**Goal:** drawers look like one family, large surfaces stop blurring the map, and sizes follow the real viewport. Fixes P2-1 and items 1–4 in [CONTEXT.md](../CONTEXT.md).

**Depends on:** Slice 08. **Decisions:** PRD 23–25. [ADR 0003](../adr/0003-detail-panel-docks-right.md), [ADR 0004](../adr/0004-drawers-share-shell-not-mappanel.md).

## Files allowed

- `src/components/drawer/drawerShell.ts` (new)
- `src/components/drawer/NewsPinDrawer.tsx`
- `src/components/drawer/AlertDetailDrawer.tsx`
- `src/components/drawer/DevelopingEventDrawer.tsx`
- `src/components/hud/MapPanel.tsx`
- `src/components/map/FoodRankedList.tsx`
- `src/components/map/TravelRankedList.tsx`
- `src/app/page.tsx` (add the `viewport` export only)
- `src/app/MapPageClient.tsx`
- `src/app/globals.css` (map attribution only)
- `e2e/map-ux.spec.ts`

## Work

1. Put shared drawer classes in `drawerShell.ts`: radius, surface, border, safe-area padding, header spacing and 44px close button. Heights: news and alert `78dvh`, event `68dvh`.
2. Remove blur from `MapPanel`, the three drawers and all full-screen backdrops. Make the surfaces near-opaque.
3. Export `viewport` with `viewportFit: 'cover'` from `page.tsx`. First read the Next.js guide in `node_modules/next/dist/docs/`, as `AGENTS.md` requires.
4. Pad the map attribution for the safe area and give its toggle a 44px hit area on mobile.
5. Change `vh` to `dvh` in the ranked lists and loading screen.
6. Correct the "left column" comment in `MapPanel.tsx`.

## Protected invariants checked

- **SEO on `/`:** the `sr-only` `<h1>`, summary, links, `metadata` and JSON-LD are unchanged, and the page still has 2 font preloads.
- Drawer content, focus, Escape and Back behaviour.
- Other routes keep their current viewport tag.

## Skill

`impeccable` `polish` and `harden`, then Playwright MCP for visual QA. Use `emilkowalski/skills` if a drawer transition has to change.

## Verification gate

- G1–G7.
- Computed `backdrop-filter` is `none` on the panel, drawers and their backdrops.
- Text contrast on the new surfaces is at least 4.5:1.
- The HTML of `/` before and after differs only in the viewport tag and expected class names. `/home` is unchanged.
- Safe-area insets: emulate them if Chromium allows it. Either way, record **not verified on iOS**.

**`e2e/` assertions expected to change:** none. `sheet-modal-backdrop` must still exist at full height.
