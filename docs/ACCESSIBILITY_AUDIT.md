# Accessibility, keyboard, touch and offline audit (V3)

*By Claude, 2026-11-25. Script: `prototype/audit-a11y.mjs`. Raw report: `test-results-v3/screenshots/a11y-report.json`.*

**Limits of this audit:** axe-core, Lighthouse and screen readers are not available offline, and no real phone was used. These are scripted checks in headless Chromium, with touch emulation for phone views. A manual pass with TalkBack (Android) and VoiceOver is still required.

## Results after fixes
| Check | Method | Result |
|---|---|---|
| Accessible name on every control (both tabs, desktop + phone) | aria-label, label[for], wrapping label, text | **0 missing** |
| Every control reachable with Tab | Tab through the page, compare against all visible controls | **0 unreachable** |
| Visible focus indicator on Tab | computed outline on the focused element (SVG: highlight fill) | **0 without** |
| Text contrast (WCAG 1.4.3) | computed colour vs blended background, 4.5:1 (3:1 for large text) | **0 failures** |
| Reflow at 320 px (WCAG 1.4.10) | document scrollWidth | **320 (no sideways scroll)** |
| Target size, mouse views (WCAG 2.5.8 AA, ≥ 24 px) | bounding boxes | **0 under 24 px**; 38 are 24–43 px (compact by design) |
| Target size, touch views (2.5.5 enhanced, ≥ 44 px) | coarse-pointer emulation | **0 under 44 px** |
| Landmarks, h1, lang, live regions | DOM | header, main, 1 h1, `lang=en`; verdict, recognition progress and errors are live regions |
| Reduced motion | `prefers-reduced-motion` emulation | probe and loading animations off (e2e v2) |

## Problems found and fixed in this session
1. **Ground selector was 21 px tall.** Now 40 px with a mouse and 44 px on touch.
2. **Schematic part tap areas were 29×36 px on a phone at fit.** Hit areas now scale with zoom to at least 46 screen px. That exposed a new bug: an Infinity size when the SVG measures 0 px wide, now guarded.
3. **Many controls were 24–43 px** (zoom, segments, chips, scope knobs, editor fields). The first audit counted 41 across both views; touch-only counts weren't separated then. A `pointer: coarse` rule now raises them all to 44 px on touch, and the re-audit finds 0 under 44 px on the phone.
4. **The parts editor widened the phone page to 601 px.** A visually hidden table header was positioned relative to the page; fixed by making `.scroll` the containing block.
5. **A confirmed reading still showed only "52% sure".** It now adds "confirmed by you", so the state isn't conveyed only by the halo disappearing.

## Keyboard map
- **Tab / Shift+Tab** move through all controls; schematic parts and wires are focusable.
- **Enter / Space** select a part or attach or remove a probe.
- **Escape** deselects; **Ctrl/⌘+Z** undoes.
- **On the scope:** ← / → move cursor A (Shift for big steps), **B** places cursor B, **+ / −** zoom time.

## Offline behaviour (e2e v3, Chromium with the network disabled)
- The page loads, simulates and grades with no network.
- The mock recognition flow completes.
- **Zero network requests at runtime.**
- Google Fonts fail silently and system fonts are used.
- There's no service worker yet, so a hosted deployment needs one network fetch on first load (see the Kiro checklist).

## Still to do (needs devices or tools)
- A TalkBack pass on Android: canvas announcements and verdict live-region timing.
- A screen-reader alternative for the schematic. The Parts list tab is the text equivalent and should be linked from the canvas.
- 200% browser zoom on desktop, and forced-colours (Windows high contrast) mode.
