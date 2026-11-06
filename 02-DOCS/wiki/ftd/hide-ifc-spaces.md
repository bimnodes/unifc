---
author: bimnodes
branch: worktree-feature+hide-spaces
status: done
merged: 2026-11-06
merged_by: bimnodes
---

# Hide IFC Spaces/Rooms from 3D View

**Status:** 🚀 In Progress  
**Branch:** `worktree-feature+hide-spaces`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
IFC files include space/room elements (IfcSpace) that are typically invisible in CAD applications but render as visible meshes in web-ifc-viewer, cluttering the 3D view. This feature hides all space elements so only building elements (walls, doors, windows, etc.) are visible.

## Scope
- Hide all IFCSPACE elements after loading IFC
- Keep all other elements visible
- Maintain performance (no unnecessary re-renders)
- Work with any IFC file structure

## Checklist
- [ ] Import web-ifc types for IFCSPACE constant
- [ ] Get all space elements by type after load
- [ ] Hide spaces by setting material opacity or visibility
- [ ] Test with sample IFC file
- [ ] TypeScript compilation passes
- [ ] Code review pass
- [ ] Merge to main

## Evidence
_Will update after implementation_

## Next
Fusionado en main el 2026-11-06 (5131d63).

## Technical Notes
- IFCSPACE type ID in web-ifc needs to be imported
- Can use `viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)`
- Hide via Three.js mesh visibility or material opacity
