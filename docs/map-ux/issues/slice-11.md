# Slice 11: Close-out

**Goal:** prove the whole result against the baseline, and leave the docs matching the app.

**Depends on:** Slices 00–10.

## Files allowed

- `docs/map-ux/**`
- `docs/map-ui-v2/SPEC.md`

Any code problem found here goes back to the slice that owns it, as a separate reviewed fix.

## Work

1. Run the full suite and the full screenshot matrix. Compare with Slice 00 and the original audit.
2. List every finding as fixed, partly fixed or deferred, with evidence.
3. Update `CONTEXT.md`: component tree, z-index table, CSS variables, breakpoints and resolved candidates.
4. Update SPEC: right-side panel and its diagram, dock labels, peek content, blur rule, and text-size exception.
5. Finish `TEAMMATE_NOTE.md`.
6. Write the push summary for the owner: commits, known limits, and the "not verified on iOS" note.

## Protected invariants checked

All of `CLAUDE_RULES.md` §4, over the full range of commits from Slice 00 onward.

## Skill

`impeccable` `critique` and `audit`, scored the same way as the baseline (12/20 and 21/36). Playwright MCP for the matrix.

## Verification gate

- G1–G7 over the full commit range.
- Every outcome target in the [PRD](../PRD.md#outcome-targets) is reported with its measured value.
- No off-limits path and no binary appears anywhere in the commit range.
- No serious or critical `axe` issue that was not in the baseline.

**`e2e/` assertions expected to change:** none.
