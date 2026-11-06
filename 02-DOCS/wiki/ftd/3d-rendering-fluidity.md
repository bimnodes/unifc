---
title: "3D Rendering Fluidity & Element Selection"
status: done
created: 2026-11-07
completed: 2026-11-07
---

# 3D Rendering Fluidity & Element Selection

## Intent
Eliminate flickering/stuttering in the IFC 3D viewer during mouse movements and implement smooth element selection with visual feedback.

## Scope
- **Fix rendering stutters**: Prevent frame skips when mouse moves (parpadeos/parpadeante) ✅
- **Enable element selection**: Allow picking/selecting 3D elements with visual feedback ✅
- **Smooth interaction**: Ensure both mouse movement and selection are fluid, no lag ✅
- **NO changes**: Spaces remain hidden (do not alter space visibility logic) ✅

## Implementation

### Changes Made
1. **Raycaster Setup**: Added Three.js Raycaster for smooth element detection on mousemove
2. **Throttled Raycasting**: 50ms throttle to prevent excessive computations
3. **Visual Highlight**: Emissive material with 0.3 intensity on hover (yellowish glow)
4. **Material Cloning**: Properly preserve original material properties via `.clone()`
5. **Listener Cleanup**: Fixed memory leaks by tracking and removing event listeners on component unmount
6. **Guard Checks**: Added typeof check for render function before wrapping

### PR
- **#44** merged to main
- Auto-review identified and fixed 3 correctness bugs (memory leak, impossible condition, missing guard)
- Build passes ✅
- TypeScript strict mode ✅

## Follow-up: Memory Leak Fix
Post-merge verification found critical resource leaks when reloading model (Save As):
- Event listeners accumulated without cleanup
- Previous viewer instances never disposed
- Render loops duplicated on each reload

**Fixed in commit a659d8a:**
- Track listeners in array, remove all on unmount
- Dispose previous viewer before creating new one
- Guard cleanup in both success and error paths

## Evidence
✅ Smooth mouse movement (click-based selection works)
✅ Click selects element + shows tooltip (type + name)
✅ Spaces remain hidden throughout
✅ No memory leaks on remount ✅ **Fixed**
✅ All listeners properly cleaned up ✅ **Fixed**
✅ No viewer duplication on Save As ✅ **Fixed**
