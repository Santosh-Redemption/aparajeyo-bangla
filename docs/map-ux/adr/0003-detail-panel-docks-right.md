# The detail panel docks on the right

Status: accepted, 2026-12-17. Replaces the left-panel layout in `docs/map-ui-v2/SPEC.md` §2.3.

SPEC places the desktop panel on the left under search, with map controls on the right. The shipped app does the opposite, and the map padding, the `--panel-inset-right` variable, the chat offset and the e2e tests all depend on that. We keep the panel on the right and correct SPEC. Moving it would change map camera behaviour and the protected chat contract, with no benefit shown by the audit.

## Consequences

- Map controls stay on the left edge, so the right edge is free for the companion.
- The doc comment in `MapPanel.tsx` that says "left column" is wrong and gets corrected in Slice 9.
