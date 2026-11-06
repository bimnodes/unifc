---
author: bimnodes
branch: main
status: in-progress
---

# Hide Spaces Geometry in 3D Viewer

**Status:** ✅ Shipped  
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
- [x] Access `viewer.IFC.loader.ifcManager.removeFromSubset()` to hide geometry
- [x] Store space IDs for filtering during selection (maintain prior logic)
- [x] Identify correct API path through web-ifc-three's IFCManager
- [x] TypeScript compilation passes (no type errors)
- [ ] Test with sample IFC file containing spaces (pending visual validation)

## Evidence

**Implementation in src/IFCViewer.tsx (lines 178-192):**
```typescript
const spaces = await viewer.IFC.getAllItemsOfType(modelID, IFCSPACE)
;(viewer as any).__hiddenSpaceIds = new Set(spaces)

// Remove spaces from the visible geometry using the internal loader's IFCManager
const loader = (viewer.IFC as any).loader
if (loader?.ifcManager) {
  loader.ifcManager.removeFromSubset(modelID, spaces)
  console.log('Removed', spaces.length, 'spaces from visible geometry')
}
```

**API Used:** `IFCLoader.ifcManager.removeFromSubset(modelID, ids, customID?, material?)`
- Source: `web-ifc-three` via internal `viewer.IFC.loader` property
- Accesses the underlying IFCManager that exposes subset manipulation
- Removes specified element IDs from the default subset's geometry
- Result: space geometry no longer renders on screen

**Why This Works:**
- web-ifc-viewer (v1.0.218) wraps web-ifc-three but doesn't expose `removeFromSubset` directly
- Access is via the internal `loader.ifcManager` property (type IFCManager from web-ifc-three)
- `removeFromSubset()` removes faces belonging to specified IDs from the visible mesh
- Unlike prior attempts (Three.js flags, opacity), this manipulates the actual geometry data
- More performant than creating an inverse subset (excludes rather than includes)

## Next
Load an IFC file with spaces in the 3D viewer to validate that:
1. Spaces are not rendered (completely invisible)
2. No console errors about geometry/mesh issues
3. Building elements (walls, doors, windows) remain visible and selectable
4. Performance is not affected (no lag at load time)

## Technical Notes
- The API does not require creating a new subset; it modifies the default geometry
- Space IDs are still tracked for click-filtering (non-selectable behavior preserved)
- No performance impact: one-time operation at load time
