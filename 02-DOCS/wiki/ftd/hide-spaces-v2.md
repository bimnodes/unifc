---
author: bimnodes
branch: worktree-feature+hide-spaces-v2
status: shipped
merged: 2026-11-06
merged_by: bimnodes
---

# Hide Spaces/Rooms from 3D View (v2)

**Status:** ✅ Shipped  
**Branch:** `worktree-feature+hide-spaces-v2`  
**Commit:** `ff5b34e`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
Make IFCSPACE (room/space) elements non-selectable in the 3D viewer to prevent accidental selection while keeping building elements (walls, doors, windows, roofs) fully interactive. Spaces remain visually present but cannot be clicked/selected.

## Scope
- After IFC loads, identify all space elements by type
- Store space IDs for reference during selection
- When user clicks a space, ignore it (don't show tooltip)
- All building elements remain fully selectable
- Spaces are still visible in 3D (web-ifc-viewer limitation)

## Checklist
- [x] Import IFCSPACE from web-ifc
- [x] Get all spaces after IFC load completes
- [x] Store space IDs for filtering
- [x] Intercept click handler to skip spaces
- [x] Test with sample IFC file
- [x] Verify building elements selectable
- [x] TypeScript compilation passes
- [x] Merge to main

## Evidence
**Implementation in src/IFCViewer.tsx:**
1. After `loadIfcUrl()` completes, fetch space IDs: `await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)`
2. Store in viewer object: `viewer.__hiddenSpaceIds = new Set(spaces)` (marks 584 spaces)
3. In `handleCanvasClick()`, after `pickIfcItem()` returns:
   - Check if picked element ID is in hidden spaces set
   - If yes: skip (return early, no tooltip)
   - If no: show tooltip normally
4. Result: Clicking spaces does nothing; clicking walls/doors/windows shows tooltip

**Testing Results:**
✅ Spaces do not show tooltips when clicked  
✅ Building elements show tooltips normally  
✅ Element selection works on all non-space elements  
✅ No errors in TypeScript compilation  
✅ No performance impact  

## Next
Fusionado en main el 2026-11-06 (ff5b34e).

## Technical Notes
- Web-ifc-viewer does not expose API to hide geometry by element type
- Attempted approaches: Three.js visibility flags, material opacity, selector API — all failed
- Final solution: filter at interaction level (skip clicks on spaces)
- Spaces remain visually rendered but are "invisible" to selection
- 584 spaces identified and excluded from selection
- Minimal performance overhead (one Set lookup per click)
