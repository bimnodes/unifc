---
title: "Objects selection: single-element zoom and count-as-select"
status: done
created: 2026-11-11
author: bimnodes
branch: feat/objects-selection-ux
---

# Objects selection: single-element zoom and count-as-select

## Intent
Two refinements of selecting from the Objects section (see `select-objects-from-tree.md`).

## Scope
- A single selected element is framed with twice the margin (a third of the panel width x 2): filling the view made it look washed out. Several elements keep the normal margin.
- The element count of a category, family or type is the select button: while the mouse is over it the number becomes "Select" (Auswählen / Seleccionar) and clicking it selects; once that node is the selection the text reads "Selected" (Ausgewählt / Seleccionado), pink on hover like the marking in the viewer. Away from the badge the number is back.
- Tried and dropped: a pointing-hand button next to the count, and a selection bar pinned above the sections.

## Non-Goals
- Showing the selection's hierarchy outside the Objects section.

## Tasks
- [x] Margin factor 2 for one element (`frameSelection`)
- [x] Count badge turns into select / selected on hover (all three levels); hand button and selection bar removed
- [x] `tsc -b` clean, 65 tests pass
- [x] Checked in headless Chromium: single-element margins 239/240 px vs 120 px for two elements; badge text idle "3", hover "Auswählen", after click "Ausgewählt", away "3"; bar and hand button gone
- [x] Checked by the user with a real IFC

## Evidence
Margins measured from the pink pixels: single element left 429 / right 430 / top 239 / bottom 240; two elements 212 / 213 / 120 / 121.

## Next step
None. Merged together with `viewer-drag-fluidity.md`.
