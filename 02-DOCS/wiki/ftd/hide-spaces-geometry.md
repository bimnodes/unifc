---
author: bimnodes
branch: main
status: in-progress
---

# Hide Spaces Geometry in 3D Viewer

**Status:** 🔄 In Progress  
**Branch:** `main`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
Make IFCSPACE (room/space) elements completely invisible in the 3D viewer. Spaces should not be rendered at all, showing only building elements (walls, doors, windows, roofs, etc.).

## Scope
- After IFC loads, identify all space elements by type
- Use web-ifc-three's `removeFromSubset()` API to remove space geometry from the visible model
- Spaces remain non-selectable (prior implementation)
- All building elements remain fully selectable and visible
- Implementation is visual only (does not modify the IFC file)

## Checklist
- [x] Import IFCSPACE from web-ifc
- [x] Get all spaces after IFC load completes
- [x] Call `viewer.IFC.removeFromSubset(modelID, spaces)` to hide geometry
- [x] Store space IDs for filtering during selection (maintain prior logic)
- [ ] Test with sample IFC file containing spaces
- [ ] Verify no geometry errors in console
- [ ] Verify building elements remain selectable
- [ ] TypeScript compilation passes

## Evidence

**Implementation in src/IFCViewer.tsx (lines 178-188):**
```typescript
const spaces = await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)
;(viewer as any).__hiddenSpaceIds = new Set(spaces)

// Remove spaces from the visible geometry
viewer.IFC.removeFromSubset(modelID, spaces)
console.log('Removed', spaces.length, 'spaces from visible geometry')
```

**API Used:** `IfcManager.removeFromSubset(modelID, ids, customID?, material?)`
- Source: `web-ifc-three/IFC/components/IFCManager`
- Removes specified element IDs from the default subset's geometry
- Result: space geometry no longer renders on screen

**Why This Works:**
- web-ifc-viewer renders all IFC geometry through a subset system
- `removeFromSubset()` removes faces belonging to specified IDs from the visible mesh
- Unlike prior attempts (Three.js flags, opacity), this manipulates the actual geometry data
- More performant than creating an inverse subset (excludes rather than includes)

## Next
Pending visual validation with a sample IFC containing multiple spaces.

## Technical Notes
- The API does not require creating a new subset; it modifies the default geometry
- Space IDs are still tracked for click-filtering (non-selectable behavior preserved)
- No performance impact: one-time operation at load time
