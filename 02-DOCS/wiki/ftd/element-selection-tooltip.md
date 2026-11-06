---
author: bimnodes
branch: worktree-feature+element-selection-info
status: done
merged: 2026-11-06
merged_by: bimnodes
---

# Element Selection with Type Tooltip

**Status:** ✅ Shipped  
**Branch:** `worktree-feature+element-selection-info`  
**Commit:** `b06e56f`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
Users need to understand what type of building element they're looking at in the 3D view. Clicking an element should show a tooltip/popup displaying the element type (Wall, Door, Window, etc.) and potentially other identifying info.

## Scope
- Click detection on 3D elements
- Fetch element properties from IFC
- Show tooltip near cursor with element type
- Display element name if available
- Dismiss on click elsewhere or timeout

## Checklist
- ✅ Add click event listener to 3D canvas
- ✅ Use viewer.IFC.selector.pickIfcItem() to pick element
- ✅ Get element properties with viewer.IFC.getProperties
- ✅ Show element type and name from properties
- ✅ Render tooltip popup near cursor with fixed timeout
- ✅ Auto-dismiss after 3 seconds
- ✅ TypeScript compilation passes
- ✅ Merge to main

## Evidence
**Changes in commit b06e56f:**
- `src/IFCViewer.tsx`: Added selectedElement state
- Canvas click listener attached to viewer context
- On click: calls pickIfcItem() → getProperties → shows tooltip
- Tooltip displays element type and name near cursor
- Auto-dismisses after 3 seconds via setTimeout

## Next
Fusionado en main el 2026-11-06 (c4083c9).

## Technical Notes
- Use viewer.IFC.selector.pickIfcItem() or pickIfcItemsByID
- Properties available via getProperties(modelID, id, indirect)
- IFC type in properties can be used to identify element category
