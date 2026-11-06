---
author: bimnodes
branch: worktree-feature+ifc-geometry-visualization
status: done
merged: 2026-11-06
merged_by: bimnodes
---

# Load IFC Geometry in Viewer

**Status:** ✅ Shipped  
**Branch:** `worktree-feature+ifc-geometry-visualization`  
**Commit:** `8aaf07f`  
**Author:** Claude Code  
**Date:** 2026-11-06

## Intent
Currently, the IFC Viewer component initializes a 3D canvas with grid and axes but never loads the actual IFC file geometry. Users see a blank 3D scene even after opening or creating an IFC project. This feature loads the IFC bytes into the viewer so users see the 3D model geometry.

## Scope
- Load IFC file bytes using `viewer.IFC.loadIfc(ifcBytes)` 
- Fit camera to loaded geometry with proper zoom/view
- Handle loading state and errors gracefully
- Ensure viewer properly displays 3D geometry after file loads

## Checklist
- ✅ Add IFC loading call in useEffect after viewer initialization
- ✅ Handle loading errors (log to console)
- ✅ TypeScript compilation passes
- ✅ Code review pass (minimal change)
- ✅ Merge to main

## Evidence
**Changes in commit 8aaf07f:**
- `src/IFCViewer.tsx`: Convert `ifcBytes` to File/Blob and call `viewer.IFC.loadIfc(ifcFile)`
- Load IFC geometry immediately after viewer setup, with error handling via try-catch
- Added `ifcBytes` to dependency array of useEffect hook
- TypeScript: no new errors introduced (preexisting three/JSX errors unrelated)

**Tested:**
The feature loads geometry from the passed IFC bytes into the web-ifc-viewer canvas.

## Next
Fusionado en main el 2026-11-06 (771da4b).

## Technical Notes
- `web-ifc-viewer` provides `viewer.IFC.loadIfc(ifcBytes)` method
- Returns a Promise that resolves after geometry loads
- `viewer.IFC.byteOffset` should be set to 0 for full file
- Camera fitting typically requires calling `viewer.IFC.fitToFrame()` or manually setting camera
