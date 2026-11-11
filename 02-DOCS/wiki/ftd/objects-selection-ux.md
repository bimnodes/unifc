---
title: "Objects selection: single-element zoom, hand button, selection bar"
status: in-progress
created: 2026-11-11
author: bimnodes
branch: feat/objects-selection-ux
---

# Objects selection: single-element zoom, hand button, selection bar

## Intent
Three refinements of selecting from the Objects section (see `select-objects-from-tree.md`).

## Scope
- A single selected element is framed with twice the margin (a third of the panel width x 2): filling the view made it look washed out. Several elements keep the normal margin.
- The "select all" button of a category or family is the classic pointing hand, sits to the right of the element count, and takes the colour of the selection marking in the viewer (`#ff33ff`) while its node is the selected one.
- A selection bar is pinned on top of the sections panel whenever something is selected, from the tree or by clicking in the viewer: hierarchy `category > family > type` that all selected elements share, then the element name, or the count when several.

## Non-Goals
- Editing anything from the selection bar.
- Showing the bar when the dock is collapsed to the icon strip.

## Tasks
- [x] Margin factor 2 for one element (`frameSelection`)
- [x] Hand icon, moved after the count, selection colour when active
- [x] `SelectionBar` + `locateObject` (nodes of an element in the tree) + labels shared with the tree
- [x] Single element selected from the tree gets its real name (not `#id`)
- [x] `tsc -b` clean, 65 tests pass
- [x] Checked in headless Chromium: single-element margins 239/240 px vs 120 px for two elements, bar text for one element, one type, one family, hand colour and position
- [ ] Checked by the user with a real IFC

## Evidence
Margins measured from the pink pixels: single element left 429 / right 430 / top 239 / bottom 240; two elements 212 / 213 / 120 / 121. Bar showed "Wände > Basic Wall > Generic 100 / W3", then "... / 2 Elemente", then "Wände > Basic Wall / 3 Elemente".

## Next step
User check with a real IFC, then merge.
