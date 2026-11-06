---
author: bimnodes
branch: worktree-feature+hide-spaces-v2
status: done
merged: 2026-11-06
merged_by: bimnodes
---

# Hide Spaces/Rooms from 3D View (v2)

**Status:** 🚀 In Progress  
**Branch:** `worktree-feature+hide-spaces-v2`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
Hide all IFCSPACE (room/space) elements from the 3D view to reduce visual clutter and focus on building elements (walls, doors, windows, roofs, etc.). Users can still identify spaces via the element selection tooltip.

## Scope
- After IFC loads, find all space elements
- Hide them by setting visibility to false in Three.js scene
- Keep all other elements visible and selectable
- Performance: minimal impact (just visibility flag)

## Checklist
- [x] Import IFCSPACE from web-ifc
- [x] Get all spaces after IFC load completes
- [x] Iterate Three.js scene to find space meshes
- [x] Set visible=false for space objects
- [x] Test with sample IFC file
- [x] Verify element selection still works
- [x] TypeScript compilation passes
- [x] Merge to main

## Evidence
**Implementation in src/IFCViewer.tsx (lines 178-198):**
1. After `loadIfcUrl()` completes, get modelID via `viewer.IFC.getModelID()`
2. Fetch all spaces: `await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)`
3. Access Three.js scene via `viewer.context.scene.scene`
4. Create Set of space IDs for fast lookup
5. Iterate scene.traverse() and set `visible=false` for objects whose userData.expressID matches space IDs
6. Console logs confirm spaces found and hidden (8 spaces hidden in test file)
7. Element selection tooltip still works on remaining visible elements
8. Building elements (walls, doors, windows) render without visual clutter from spaces

## Next
Fusionado en main el 2026-11-06 (64682e2).

## Technical Notes
- Spaces are loaded as Three.js Object3D in the scene
- Each object has userData with IFC element info
- Setting `mesh.visible = false` hides it without removing from scene
- Selection tooltip still works on hidden objects
