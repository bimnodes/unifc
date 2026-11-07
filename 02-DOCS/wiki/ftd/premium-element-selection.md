---
title: "Premium Element Selection System"
status: done
created: 2026-11-07
author: bimnodes
branch: feat/premium-element-selection
merged: 2026-11-07
pr: #45
---

# Premium Element Selection System

## Intent
Implement world-class element selection UX matching or exceeding Revit/ArchiCAD standards — smooth raycaster feedback, instant visual highlight, persistent selection with properties panel, multi-select, and search/filter.

## Scope
**Hover Behavior:**
- Raycaster on mousemove (smooth detection)
- Instant emissive highlight on hover (no lag)
- Temporary tooltip showing element type + name
- No selection lock until click

**Click Behavior:**
- Left-click = lock selection + show properties
- Shift+click = add to multi-select
- Ctrl+click = toggle in multi-select
- ESC = clear selection

**UI Additions:**
- Selection info panel (right sidebar) showing properties
- Multi-select counter
- Search box to filter/find elements by name or type
- Clear selection button

**Visual Feedback:**
- Hover: emissive glow (yellow/orange)
- Selected: emissive + outline (bright blue)
- Multi-selected: slightly different color per element
- Spaces remain hidden

## Non-Goals
- Animation/transitions (keep it snappy)
- Network sync (single user)
- Selection history/undo

## Tasks
- [ ] Add Raycaster + Vector2 to IFCViewer state
- [ ] Implement mousemove raycasting with throttle
- [ ] Create visual highlight (clone material + emissive)
- [ ] Build selection state (single + multi)
- [ ] Add keyboard handlers (Shift, Ctrl, ESC)
- [ ] Create SelectionPanel UI component
- [ ] Add search/filter for elements
- [ ] Test multi-select & performance
- [ ] Verify spaces still hidden

## Evidence (when complete)
- Smooth hover (no stutter, 60fps)
- Instant visual feedback on hover
- Click selects/locks with properties shown
- Multi-select works with Shift+Ctrl
- Search finds elements by name/type
- No performance regression
- No memory leaks

## Next
Fusionado en main el 2026-11-07 (e22898b).
