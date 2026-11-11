---
title: "Objects section: families tree"
status: done
created: 2026-11-11
author: bimnodes
branch: feat/object-families-tree
---

# Objects section: families tree

## Intent
The Objekte section was a "coming soon" placeholder. It now shows the objects loaded in the project the way the Families tree of Revit does: categories with their families and types.

## Scope
- Category (IfcWall, IfcDoor, ...) > family > type, each level folded, with the number of instances.
- Types come from every `IFC...TYPE` entity (and `IFCDOORSTYLE`/`IFCWINDOWSTYLE` of IFC2X3); instances from `IfcRelDefinesByType`.
- Revit names `Family:Type[:id]` are split into family and type; names without a colon hang straight from the category.
- Types with no instances are listed too (loaded but not placed, as in Revit).
- Category names translated in de/en/es; classes without translation show a plain name.

## Non-Goals
- Elements without a type (no `IfcRelDefinesByType`) are not listed.
- Selecting a type to highlight its instances in the 3D view.
- Editing or renaming types.

## Tasks
- [x] `ifcObjects.ts`: reader (category > family > type, instance counts) + 3 tests
- [x] `ObjectsView.tsx` and styles, wired into the `objects` section of the dock
- [x] Translations de/en/es
- [x] `tsc -b` clean, 59 tests pass

## Evidence
Reader covered by `ifcObjects.test.ts` (Revit names, grouping, counts, unused types, IFC2X3 styles, empty file). The visual result was not checked in a browser before merging.

## Next step
Check the section with a real Revit export; consider highlighting a type's instances in the viewer.
