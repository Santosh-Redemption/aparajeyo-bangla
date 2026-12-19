# Map UI v2 — Revised Specification

## 2.1 Principles

1. **Calm by default, loud when it matters.** No motion or colour fills until something deserves attention.
2. **One lens at a time.** Overlays add context and never compete with the lens.
3. **One tap rule.** A district tap opens the district and a pin tap opens the place. Filters change only through explicit controls.
4. **Say what it does,** in plain English and plain Bangla.
5. **Thumb, keyboard and screen reader are first-class users.**
6. **Ship only what's real.** No stubs, and sample data is labelled.

## 2.2 Interaction model

```
lens:       'map' | 'food' | 'news'            // exactly one; 'map' = plain map
overlays:   { alerts: boolean, labels: 'auto' | 'off' }
selection:  null | district(slug) | place(id) | story(id)
panel:      { open, section: overview|alerts|news|food, detent: peek|half|full, source }
foodFilter: { groups[], categories[], videoOnly, districtPcode? }
theme:      'light' | 'dark'   // stored; light on first visit
lang:       'en' | 'bn'        // stored; drives <html lang> and numerals
```

| User action | Result |
| --- | --- |
| Choose a lens in the dock | The lens changes. A place or story from the old lens is cleared. An open district stays, and its section follows the new lens. |
| Tap a district (any lens) | Selects it and opens the district panel on the section that matches the context. |
| Tap a pin | Opens the place or story panel. Pins win over districts. |
| Tap an alert badge or a bell row | Alerts turn on and the district opens on **Alerts**. |
| "Show food in {district}" | Lens = Food, the district filter is set and the map fits the district. On mobile, the sheet drops to peek. |
| Escape | Closes the topmost temporary UI: menu, then search results, then panel. It never changes the lens. |
| Back (browser or Android) | Closes the panel or sheet before leaving the page. |

**Which section opens:** from an alert, Alerts. From a news pin, News. Otherwise it follows the lens: Map opens Overview, Food opens Food, News opens News.

## 2.3 Layout zones

Controls fall into two groups. **App controls** sit top-right: Alerts bell, language, theme. **Map controls** sit on the left edge: Layers, +, −, reset, my location. The detail panel docks on the right ([ADR-0003](../map-ux/adr/0003-detail-panel-docks-right.md)).

```
DESKTOP >=1024, nothing selected
+--------------------------------------------------------------------------+
| [Search districts or places...] [filters, lens only]     [Bell][EN][Sun] |
| [Alert / event banner]                                                   |
| [Lyr]                                                                    |
| [ + ]                                                                    |
| [ - ]                   PLAIN MAP OF BANGLADESH                          |
| [ o ]                   (64 tappable districts)                          |
| [loc]                                                                    |
|                                                                    [Ora] |
| [Map key]       [ Food | News | Travel | Weather | Alerts ](c) OSM CARTO |
+--------------------------------------------------------------------------+

DESKTOP >=1024, district open (panel docks on the right)
+--------------------------------------------------------------------------+
| [Search districts or places...] [filters, lens only]     [Bell][EN][Sun] |
| [Alert / event banner]                +--------------------------------+ |
| [Lyr]                                 | Dhaka  (BN name)         [^][x]| |
| [ + ]                                 | Dhaka Division                 | |
| [ - ]     MAP (padding keeps          | [3 alerts][5 news][320 food]>  | |
| [ o ]      Dhaka centred here)        | Overview | Alerts | News | >   | |
| [loc]                                 | [Show food in Dhaka]           | |
| [Map key]                      [Ora]  |                                | |
| [ Food | News | Travel | ... ]        +--------------------------------+ |
+--------------------------------------------------------------------------+

MOBILE <768                        MOBILE, sheet at peek
+-----------------------------+    +-----------------------------+
| [Search...]      [Bell][..] |    | [Search...]      [Bell][..] |
| [All][Restaurants][Street>> |    | [All][Restaurants][Street>> |
| [Alert headline, 2 lines][x]|    | [Alert headline, 2 lines][x]|
| [Lyr]                       |    | [Lyr]        MAP            |
| [ + ]        MAP            |    | [ o ]                       |
| [ - ]                       |    | [loc]                 [Ora] |
| [ o ]                       |    |----------- ===== -----------|
| [loc]                       |    | Dhaka                [^][x] |
| [Map key]             [Ora] |    | [3 alerts][5 news][320 fo>> |
| [Food|News|Travel|Wea.|Al.] |    | Overview | Alerts | News |>>|
+-----------------------------+    +-----------------------------+
                                     dock hidden while sheet open
```

`[Ora]` is the chat launcher. It sits at the right edge, above the dock or the peek sheet.

**Why the panel is on the right:**

- The shipped map padding, the `--panel-inset-right` variable, the chat offset and the tests all depend on it.
- The map controls keep the left edge, so the panel never covers them.
- Moving it left would change the map camera, and the audit showed no benefit.

**Stacking:** layers flow in two measured stacks, not at fixed offsets ([ADR-0001](../map-ux/adr/0001-measured-hud-stacks.md)).

- **Top, below the top bar:** critical alert, developing event, then national news (or the event stepper on mobile).
- **Bottom, from the screen edge up:** dock, time bar, then map key or hint.

**Responsive rules:**

- **≥ 1024 px:** the filter strip shares the search row. The panel is 400 px wide and starts under the top bar.
- **768–1023 px:** the filter strip drops below search. The panel is 360 px wide and starts under the search row. Filters and banners use the width beside it.
- **< 768 px:**
  - The panel becomes a bottom sheet with three detents: peek 30 dvh, half 60 dvh, full 92 dvh.
  - Peek shows the handle, title, summary chips and section tabs, with no body. If height runs out, the chips drop first, then the tabs. Choosing a chip or tab opens half.
  - News, alert and event drawers share the panel's look but have no detents and no handle: 78 dvh for news and alerts, 68 dvh for events ([ADR-0004](../map-ux/adr/0004-drawers-share-shell-not-mappanel.md)).
  - The dock hides while the sheet is open.
  - The map controls hide when the sheet is at half or full, or a drawer is open.
  - Alert and event headlines wrap to two lines and are the tap target. National news is a pill with a count.
  - Language and theme move into the ⋯ menu.
- **Dock labels:** every item shows its name. The label sits under the icon when the dock has less than 560 px, and beside it otherwise ([ADR-0002](../map-ux/adr/0002-labelled-dock-over-canvas-coverage.md)).
- **Height < 500 px:** the sheet stops at half and the dock shows icons only.
- **Everywhere:**
  - Use `dvh` units and `env(safe-area-inset-*)`.
  - Map padding equals the panel or sheet inset, so `flyTo` and `fitBounds` centre in the visible area.
  - Every zone carries `data-hud-zone` so collision tests can measure it.

## 2.4 Alert escalation ladder

| Highest active severity | Bell | Map, Alerts overlay off | Map, Alerts overlay on | Banner |
| --- | --- | --- | --- | --- |
| None | No badge | Nothing | Nothing | None |
| Advisory | Neutral count | Nothing | Slate outline + `i` badge | None |
| High | Amber dot + count | Nothing | Amber outline + `▲` badge | None |
| **Critical** | Crimson dot + count | **Affected districts outlined automatically** | Crimson outline + `!` badge | One static line under search: "{title} · {n} districts · View". Dismissible per alert and announced once (polite). |

**Never allowed:** pulsing, rotating text, or panels that open by themselves.

**Escalation sources:** only `live` alert sources can escalate. `sample` data never escalates.

## 2.5 Visual system

| Role | Light | Dark | Used only for |
| --- | --- | --- | --- |
| Brand / primary action | `#005a43` | `#10b981` | Primary buttons, focus ring, links |
| Food lens | `#047857` | `#34d399` | Food pins, clusters, active Food segment |
| News lens | `#4338ca` | `#818cf8` | News pins, active News segment |
| Travel lens (reserved) | `#7c3aed` | `#a78bfa` | Future |
| Alert: critical | `#d93829` | `#f87171` | Alerts only |
| Alert: high | `#d97706` | `#fbbf24` | Alerts only |
| Alert: advisory | `#475569` | `#94a3b8` | Alerts only |
| Selection | `#0f172a` ring + white halo | White ring + `#0f172a` halo | Selected pin or district |
| District border | slate-400 @ 70% | slate-500 @ 70% | Base geography |

All non-text colours need at least 3:1 contrast against both basemaps' land colour. Text needs at least 4.5:1 against the HUD surface. Adjust the dark-theme values if they fail.

**Pins**

- One hue per lens, with a 1.5 px white stroke.
- A white glyph per food group from z13 up: fork-and-knife, cup, sweet, coffee, dot.
- Video is shown with a small play badge (a shape, not a colour).
- A selected pin grows to 1.3× and gets the selection ring.
- Clusters use the lens hue with a white count, in three size steps.
- Clicks register within a 10 px tolerance box.

**Zoom hierarchy:** keep the original §4.3 bands. Raise the hover tint to a fill opacity of 0.10, because 0.08 disappears on Positron.

**Surfaces**

- HUD background: white at 92% (light) or slate-900 at 88% (dark), with a 1 px border, a soft shadow and a 12 px blur.
- No `backdrop-filter` on panels, sheets, drawers, mobile chat or full-screen backdrops. They are solid.
- Radii: 16 px for containers, 12 px for controls, full for chips.
- Z-index ladder: map 0, HUD 20, popover 30, panel 40, toast 50.

**Motion**

- HUD transitions take 150–200 ms with ease-out.
- The sheet follows the finger 1:1, settles in 200 ms, and can be caught while it settles.
- `flyTo` takes at most 800 ms.
- Nothing loops.
- With reduced motion: no transitions, and `jumpTo` replaces `flyTo`.

**Type**

- Bricolage Grotesque for EN headings. Anek Bangla for BN.
- HUD text aims for at least 14 px. Exceptions: 12 px for attribution and for dock labels that sit under their icon; 13 px for district tabs. Some secondary lines are still 10–12 px ([CLOSEOUT](../map-ux/CLOSEOUT.md#known-limits)).
- Bangla line height is at least 1.5.
- No `uppercase` or `tracking-*` on Bangla.
- Numerals are formatted with `Intl.NumberFormat('bn-BD' | 'en-US')`.

## 2.6 Copy (EN / BN)

All Bangla strings need native-speaker review before release. Avoid attaching Bangla case suffixes to district names in templates: `-র` / `-এর` depend on the name's final sound. Phrase strings so the name stands alone.

| Place | Old | English | বাংলা |
| --- | --- | --- | --- |
| Plain-map lens | ("Explore") | Map | মানচিত্র |
| Food lens | Food & Spots | Food | খাবার |
| News lens | News Density | News | খবর |
| Alerts overlay | Priority Issues | Alerts | সতর্কতা |
| Labels overlay | Civic Info (if it controls labels) | Place names | স্থানের নাম |
| Layers button | (none) | Layers | স্তর |
| Legend | Severity Legend | Map key | প্রতীক |
| Bell (accessible name) | 8 Alerts · National Broadcasts | Alerts, {n} active | সতর্কতা, {n}টি চলমান |
| Severity | (varied) | Critical · High · Advisory | জরুরি · উচ্চ · পরামর্শ |
| Critical banner | (none) | {title} · {n} districts · View | {title} · {n}টি জেলা · দেখুন |
| Panel sections | Alerts \| News Feed \| Civic Info | Overview · Alerts · News · Food | একনজরে · সতর্কতা · খবর · খাবার |
| Panel loading | Loading district intelligence… | Loading {district}… | {district} লোড হচ্ছে… |
| District food action | (none) | Show food in {district} | {district} — খাবার দেখুন |
| Food groups | 9 category chips | All · Restaurants · Street food & tea · Sweets & desserts · Cafés & fast food · More | সব · রেস্তোরাঁ · স্ট্রিট ফুড ও চা · মিষ্টি ও ডেজার্ট · ক্যাফে ও ফাস্ট ফুড · আরও |
| Video filter | Has Video | Video reviews | ভিডিও রিভিউ |
| District chip | BD3026 | Dhaka ✕ | ঢাকা ✕ |
| Stale data | Showing saved data | Showing earlier results · Retry | আগের তথ্য দেখানো হচ্ছে · আবার চেষ্টা করুন |
| Truncated | Zoom in for more places | Showing {shown} of {total} · Zoom in for more | {total}টির মধ্যে {shown}টি দেখানো হচ্ছে · আরও দেখতে জুম করুন |
| Empty | (none) | No food spots match. Zoom out or clear filters. | মিলছে এমন কোনো খাবারের জায়গা নেই। জুম আউট করুন বা ফিল্টার সরান। |
| Search placeholder (Map / Food / News) | Search… | Search districts or places / Search food spots or districts / Search news or districts | জেলা বা জায়গা খুঁজুন / খাবারের জায়গা বা জেলা খুঁজুন / খবর বা জেলা খুঁজুন |
| Sample data tag | (none) | Sample data | নমুনা তথ্য |
| Place actions | (none) | Share · Directions · Copy coordinates · More nearby | শেয়ার · দিকনির্দেশ · স্থানাঙ্ক কপি · আশেপাশে আরও |
| First-run hint | (none) | Tap any district to learn about it | যেকোনো জেলায় ট্যাপ করে বিস্তারিত দেখুন |

## 2.7 Panels

**District panel**

- Header: the name in the current language, the other language as secondary text, the division, and a close button.
- Summary chips: alerts, stories and food counts. Each chip switches the section. Hidden sources are omitted and sample sources are tagged.
- Sections: Overview \| Alerts \| News \| Food.
- Overview shows only the facts and helplines that exist in the data, never invented values.
- Food shows the count, the top 3 groups and the primary action "Show food in {district}".
- Loading state: skeletons, not spinners.

**Place panel**

- Hero photo, or a placeholder for the group.
- Title, group chip, and a breadcrumb of upazila · district.
- Action row:
  - **Share:** Web Share API, falling back to copy-link plus a toast.
  - **Directions:** a `geo:` link on touch devices, "Copy coordinates" elsewhere.
  - **More nearby:** sets the district filter.
- A details accordion for hours, phone and website.
- Video reviews and credits stay exactly as they are today.

## 2.8 Search

- Built as a WAI-ARIA combobox.
- Grouped results: districts, food places and news, with up to 4 per group. The group order follows the lens.
- Matches English and Bangla names regardless of the UI language.
- Selecting a result switches the lens if needed, flies there and opens the panel.
- Search is the **keyboard equivalent** of tapping the canvas, so it must reach every district and every loaded food place.

## 2.9 URL and navigation

Example: `/?lens=food&g=street_tea,sweets&v=1&fd=sylhet&place=8812&ll=24.89,91.87&z=13`

- Opening a selection **pushes** a history entry.
- Lens, filter and viewport changes **replace** the current entry.
- Back closes the panel first.
- Theme and language stay in local storage, not the URL.
- Unrelated parameters, such as `ui`, are preserved.

## 2.10 Accessibility (WCAG 2.2 AA)

- **Keyboard:** every HUD control is reachable, and search covers everything on the canvas.
- **Panels:**
  - Non-modal landmarks.
  - Focus moves to the panel heading on open and returns to the trigger on close.
  - Only the full-height sheet is modal.
- **Sheet (2.5.7):** the detents can be changed without dragging; the handle is a button.
- **Focus not obscured (2.4.11):** HUD elements never cover the focused element; use scroll padding.
- **Colour (1.4.1, 1.4.11):** severity is shown by glyph, word and colour together. Outlines and pins have at least 3:1 contrast.
- **Target size:** 44 px house standard, above the 24 px AA minimum.
- **Language:** `<html lang>` stays in sync, and numerals follow the language.
- **Live regions:** the critical banner is announced once, and search announces the result count.
- **Other:** reduced motion is respected and tooltip content is escaped.

## 2.11 Success measures and validation

| Measure | Target | How it's measured |
| --- | --- | --- |
| Unobstructed canvas on first load | ≥ 90% at 1440×900, ≥ 80% at 390×844, for default HUD chrome without transient event banners | 1 − (union of `[data-hud-zone]` boxes ÷ viewport), Playwright |
| HUD collisions | 0 at 375/768/1024/1440 × EN/BN × panel open/closed | Bounding-box intersection test |
| Back to the plain map | 1 action from any state | e2e |
| "Open a street-food place in Sylhet" | ≤ 4 actions; median < 20 s in testing | e2e + usability test |
| "Are there alerts in Khulna?" | ≤ 3 actions | e2e + usability test |
| Comprehension | ≥ 4 of 5 participants predict what each dock and Layers item does before tapping it | 5-second test |
| Accessibility | 0 serious or critical axe issues; full keyboard-only pass | axe + manual |
| Performance | JS for `/` grows ≤ 10%; no LCP regression on a mid-range Android profile | Build stats + Lighthouse mobile |

**Usability study:** 5–6 participants per round, a mix of BN-first and EN-first, with at least 4 on Android phones. Run once on v1 as a baseline and once on v2 behind the flag.

**Analytics events:**

- `lens_changed`
- `overlay_toggled`
- `district_opened{source}`
- `place_opened{source}`
- `search_selected{type}`
- `sheet_detent_changed`
- `alert_banner_shown` / `alert_banner_clicked`
- `ui_version`

**Canvas coverage as measured on 2026-12-17** (labelled dock, first load, hint showing; [ADR-0002](../map-ux/adr/0002-labelled-dock-over-canvas-coverage.md)):

| HUD state | 390×844 | 1440×900 |
| --- | --- | --- |
| Default chrome, no transient event banner (the gate) | 81.23% | 93.98% |
| Sample developing-event banner showing | 75.38% | 90.05% |

The first row is a build with the News API URL set and no server answering. The second is a build without the URL, which shows the sample banner and has one dock item fewer; dismissing its banner gives 81.38% and 94.61%. The labelled dock itself costs 1.7–2.6 points at 390×844. The dismissible event banner accounts for most of the difference between the rows. The 390×844 target was 85% before the dock was labelled.
