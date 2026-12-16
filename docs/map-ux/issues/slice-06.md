# Slice 06: Chat placement and focus

**Goal:** chat never covers the dock, has one tiger instead of two, and handles focus properly. Fixes P2-2, P2-3 and the chat part of P2-1.

**Depends on:** Slices 03–05. **Decisions:** PRD 11–14.

## Files allowed

- `src/components/hud/MapHudV2.tsx` (chat wrapper and its focus handling)
- `src/components/companion/CompanionDock.tsx`
- `e2e/map-ux.spec.ts`

## Work

1. Place desktop chat above the bottom stack. Its height is the smaller of 600px and the space left below the top bar. On very short windows it may cover the time bar.
2. Hide the launcher while chat is open. Remove positioning code that only served the open state. Keep the `?debugCompanion=1` development tool working.
3. On open, move focus to the chat wrapper (`tabIndex={-1}`, `focus:outline-none`, with an accessible name if it needs one). Do not focus the text box.
4. On close by × or Escape, return focus to the launcher, or to search if the launcher is hidden. If a chat link opened a panel, leave focus in the panel.
5. On mobile, give the wrapper an opaque `#FFFDF9` / `#120D09` background and pass `!backdrop-blur-none` with the existing `rounded-none`.

## Protected invariants checked

- **`<ChatPanel>` contract:** `z-[35]`, below drawers, `--panel-inset-right` desktop offset, same props, mounted only while open, no `router.push`.
- Nothing in `src/features/chatbot/**` changes.
- Escape order: popover, search, panel, then chat.

## Skill

`impeccable` `polish` and `harden`, then Playwright MCP for visual QA.

## Verification gate

- G1–G7.
- New e2e test: chat and dock do not overlap at `1440×900` and `768×1024`, with the panel open and closed.
- New e2e test: focus enters the wrapper on open and returns to the launcher on close.
- Mobile: no map shows through the chat, in light and dark.
- At `1440×900` without a time bar, chat keeps its 600px height.

**`e2e/` assertions expected to change:** none. No existing test covers the companion while chat is open.
