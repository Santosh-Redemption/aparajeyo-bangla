# Slice 00: Test baseline

**Goal:** know what already passes, fails and measures today, and make the e2e suite safe to run. No app code changes.

**Depends on:** nothing.

## Files allowed

- `e2e/qa-v2.spec.ts`
- `e2e/hud-v2.spec.ts`
- `e2e/map-ux.spec.ts` (new)
- `docs/map-ux/BASELINE.md` (new)

## Work

1. **Redirect QA screenshots first, before running the suite.** `qa-v2.spec.ts` writes to `docs/map-ui-v2/qa/`, where 40 PNGs are tracked. Read `MAP_QA_OUT_DIR` instead, and fall back to a folder under `test-results/`. Do not commit a machine-specific path.
2. **Set up the session.** Node is installed but not on PATH, and `playwright.config.ts` starts the server with `node`. In PowerShell:

   ```powershell
   $env:Path = "C:\Program Files\nodejs;$env:Path"
   $env:NEXT_PUBLIC_E2E = "1"
   $env:MAP_QA_OUT_DIR = "C:\dev\CloudCamp\map-ux-audit\slice-00"
   npx playwright install chromium
   bun run build
   bun run test:e2e
   ```

   The build needs `NEXT_PUBLIC_E2E=1`, or the test map handle is missing. If `node` cannot be used, start the server on port 3100 with Bun (Playwright reuses a running server) and record that the runner itself is then untested on Bun.
3. **Run the suite before any other test edit** and record every result.
4. **Fix nested-zone false positives.** Banner zones sit inside the `banners` zone, so `findCollisions` in both files would report an overlap whenever a banner shows. Skip pairs where one element contains the other.
5. **Add `map-ux.spec.ts`** with mocked API responses for a critical alert, a developing event with others, and national news, plus an overlap helper. Follow the mocking in `developing-events.spec.ts`. Commit only assertions that pass today; each later slice adds its own.
6. **Write `BASELINE.md`:** pass and fail list, canvas coverage at both sizes, and tool versions.

## Protected invariants checked

- No `src/**` change.
- The 40 tracked PNGs are unchanged.
- `package.json` and `bun.lock` are unchanged.

## Skill

None. Use Playwright (test runner) only.

## Verification gate

- G1, G2, G6 and G7 from the [PRD](../PRD.md#measurable-gates). G6 is recorded, not enforced.
- `git status docs/map-ui-v2/qa` is clean after a full run.
- The full suite is run twice, so flaky tests can be told apart from real failures.

**`e2e/` assertions expected to change:** no existing assertion gets weaker. Only the screenshot path and the nested-zone rule change.
