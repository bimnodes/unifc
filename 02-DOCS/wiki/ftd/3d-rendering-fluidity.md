---
title: "3D Rendering Fluidity & Element Selection"
status: in-progress
created: 2026-11-07
---

# 3D Rendering Fluidity & Element Selection

## Intent
Eliminate flickering/stuttering in the IFC 3D viewer during mouse movements and implement smooth element selection with visual feedback.

## Scope
- **Fix rendering stutters**: Prevent frame skips when mouse moves (parpadeos/parpadeante)
- **Enable element selection**: Allow picking/selecting 3D elements with visual feedback
- **Smooth interaction**: Ensure both mouse movement and selection are fluid, no lag
- **NO changes**: Spaces remain hidden (do not alter space visibility logic)

## What's broken
1. **Flickering during mouse drag**: Viewer shows rendering artifacts when rotating/moving with mouse
2. **No selection**: Cannot select elements in the 3D view
3. **Selection feedback**: Need visual indication of selected element

## Tasks
- [ ] Read IFCViewer.tsx to understand current render loop
- [ ] Investigate Three.js render optimization (frame timing, debouncing)
- [ ] Add raycaster for element picking
- [ ] Implement selection highlight/feedback
- [ ] Test fluidity under various mouse speeds
- [ ] Verify spaces remain hidden

## Evidence (when complete)
- Smooth mouse movement without flicker
- Can select elements with click
- Selected element highlights visually
- No performance regression

## Next
Implement in IFCViewer.tsx, test locally before PR.
