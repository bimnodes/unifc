---
title: "Select objects from the Objects tree"
status: done
created: 2026-11-11
merged: 2026-11-11
pr: #49
author: bimnodes
branch: feat/select-objects-from-tree
---

# Select objects from the Objects tree

## Intent
The Objects tree (category > family > type) was read-only. Its entries now select the matching elements in the 3D view.

## Scope
- Click a type: marks all its instances in the viewer in the viewer's own pink (the rest of the model stays gray, unfaded) and frames them: same view direction, selection centred in the viewer area, always at the same zoom (see Framing).
- Arrow button on a family or category: selects every instance below it.
- The selected node stays marked in the tree; the viewer's selection panel lists the selected elements.
- Types with no instances are disabled. Rooms (IfcSpace) are not selectable: they are hidden in the 3D view.

## Persistence and reverse reveal
- A selection made from the tree stays until the user makes another selection (in the tree or by clicking an element in the viewer), presses Escape or uses "Clear". Clicking empty space or pressing other keys no longer clears it (before, any key cleared the selection).
- Clearing also removes the marking in the viewer and the marked node in the tree.
- Double-clicking an element in the 3D view opens the Objects section, folds every other list, unfolds category and family and marks the element's type, scrolled into view. Elements without a type are not listed, so nothing is revealed for them. A single click only selects. Double-clicking empty space deselects, even a selection made from the tree. The tree's open branches and marked node live in `PropertiesDock`, so they survive switching sections.

## Why the selection was not staying
The viewer's hover code called `selector.pickIfcItem()` on every mouse move, which really selects the element under the cursor (and replaces the current selection). Now:
- Hover uses the separate preselection layer (`prePickIfcItem`) and a raycast that does not select.
- Click finds the element with the raycast and selects by id (`pickIfcItemsByID`); `pickIfcItem` also returned null for an already-selected face, which was read as a click on empty space.
- A drag (orbit) that ends in a click is ignored.

## Framing
- Independent of the current zoom: the camera distance only depends on the selection's box, the view direction, the field of view and the viewer size (`fitCamera.ts`, with tests).
- The free margin to the edges of the viewer area is a third of the width of the sections panel (120 px at the default 360 px). The side that limits the fit gets exactly that margin; the other axis is centred.
- Perspective is accounted for by projecting the box corners and centring the silhouette, not the box centre.
- The box is measured from the subset's indexed vertices only (a subset shares the vertices of the whole model).

## Non-Goals
- Selecting in the 3D view and highlighting the node in the tree (the other direction).
- Isolating or hiding elements.

## Tasks
- [x] Reader returns the express ids of each type, family and category (test added)
- [x] `ObjectsView` selects through `onSelect`, wired through `PropertiesDock` to `IFCViewer.selectObjects` (`selector.pickIfcItemsByID`)
- [x] Styles and "select all" translation in de/en/es
- [x] `tsc -b` clean, 59 tests pass
- [x] Fix: no zoom/rotation on select (camera and target shift by the same offset), selection colour turquoise like a click
- [x] Root cause of "nothing happens": `IFC.getModelID()` is the model under the mouse cursor (null over the dock); now the loaded model's id is used
- [x] Checked in a headless Chromium with a 3-wall IFC: turquoise marking, view centred, same orientation
- [x] Framing: measured in headless Chromium with a 3-wall IFC; same margins (left 328 / right 329, top 120 / bottom 121 px) from the full view and from a zoomed-in view
- [x] Pink colour restored (the turquoise override was removed)
- [x] Checked in headless Chromium with real mouse events (hover, click, double click, tree select, empty click, drag, Escape)
- [x] Approved by the user with a real IFC (colour, persistence, double-click reveal); the last tweaks (double click on empty space deselects, reveal folds other lists) checked in headless Chromium

## Evidence
Id collection covered by `ifcObjects.test.ts`. The selection itself (viewer highlight and camera framing) was checked in headless Chromium with a small synthetic IFC (3 typed walls).

## Next step
None.
