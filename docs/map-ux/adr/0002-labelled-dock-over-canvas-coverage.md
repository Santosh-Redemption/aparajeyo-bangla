# A labelled dock matters more than canvas coverage

Status: accepted, 2026-12-17

The dock showed five unlabelled icons at every width, so people had to guess each mode. We label every item, which makes the mobile dock larger and conflicts with two rules in `docs/map-ui-v2/SPEC.md`: at least 85% clear canvas at `390×844`, and at least 14px HUD text. Labels win. If measurement requires it, the mobile coverage target drops to 80%. Dock items with the icon above the label may use 12px text.

## Considered options

- **Icons only.** Keeps the coverage target and leaves the recognition problem.
- **Label only the active item.** Does not help someone choosing a mode for the first time.

## Consequences

- The layout follows the dock's available width, not the viewport: icon over label below about 560px. A 768px tablet with a panel open therefore uses the stacked form.
- Below 500px viewport height, the dock stays icon-only.
- The 12px exception covers these dock items only. District tabs stay at 13–14px.
- Slice 5 measures coverage before changing the test. The baseline may already be below 85%.

## Outcome (2026-12-17)

The mobile target is now 80%, for default HUD chrome without transient event banners. At `390×844` the labelled dock measures 81.23% there and 75.38% with the sample developing-event banner showing. The dock costs 1.7–2.6 points; the dismissible banner accounts for most of the rest. Full numbers are in `docs/map-ui-v2/SPEC.md` §2.11.
