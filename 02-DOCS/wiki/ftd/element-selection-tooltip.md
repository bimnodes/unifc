---
author: bimnodes
branch: worktree-feature+element-selection-info
status: done
merged: 2026-11-06
merged_by: bimnodes
---

# Element Selection with Type Tooltip

**Status:** 🚀 In Progress  
**Branch:** `worktree-feature+element-selection-info`  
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
- [ ] Add click event listener to 3D canvas
- [ ] Use viewer.IFC.selector to pick element
- [ ] Get element properties with viewer.IFC.getProperties
- [ ] Parse IFC type to show human-readable name
- [ ] Render tooltip popup near mouse
- [ ] Handle cleanup/dismissal
- [ ] TypeScript compilation passes
- [ ] Test element selection
- [ ] Merge to main

## Evidence
_Will update after implementation_

## Next
Fusionado en main el 2026-11-06 (c4083c9).

## Technical Notes
- Use viewer.IFC.selector.pickIfcItem() or pickIfcItemsByID
- Properties available via getProperties(modelID, id, indirect)
- IFC type in properties can be used to identify element category
