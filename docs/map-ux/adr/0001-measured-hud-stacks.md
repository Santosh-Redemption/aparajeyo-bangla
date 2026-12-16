# HUD layers flow in measured stacks

Status: accepted, 2026-12-17

Banners, the time bar, the legend, the hint, the companion and chat each used their own fixed pixel offset, so any change in content height (two-line Bangla, an extra filter row) caused overlaps. We place them in two measured stacks instead: a top column below the top bar and a bottom stack above the dock. Their sizes are published as CSS variables on the HUD root, next to the existing `--panel-top-offset`.

## Considered options

- **Correct the fixed offsets.** Smaller change, but it breaks again with the next new element or longer string.
- **Let national news keep its own top-right position on desktop.** Rejected: it keeps a second positioning rule for one element.

## Consequences

- New HUD elements must join a stack and carry `data-hud-zone`, so the overlap tests can see them. Do not add new `top-[Npx]` or `bottom-[Npx]` positions that depend on another layer's height.
- Desktop chat height depends on the bottom stack.
