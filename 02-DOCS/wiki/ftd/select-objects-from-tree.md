---
title: "Select objects from the Objects tree"
status: in-progress
created: 2026-11-11
author: bimnodes
branch: feat/select-objects-from-tree
---

# Select objects from the Objects tree

## Intent
The Objects tree (category > family > type) was read-only. Its entries now select the matching elements in the 3D view.

## Scope
- Click a type: marks all its instances in the viewer in turquoise (the rest of the model stays gray, unfaded) and moves the camera over them keeping direction and zoom.
- Arrow button on a family or category: selects every instance below it.
- The selected node stays marked in the tree; the viewer's selection panel lists the selected elements.
- Types with no instances are disabled. Rooms (IfcSpace) are not selectable: they are hidden in the 3D view.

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
- [ ] Checked by the user with a real IFC

## Evidence
Id collection covered by `ifcObjects.test.ts`. The selection itself (viewer highlight and camera framing) was checked in headless Chromium with a small synthetic IFC (3 typed walls).

## Next step
User check with a real IFC, then merge.
