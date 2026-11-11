---
title: "Viewer fluidity while orbiting and panning"
status: in-progress
created: 2026-11-11
author: bimnodes
branch: fix/viewer-drag-fluidity
---

# Viewer fluidity while orbiting and panning

## Intent
With an element selected, moving the view with the right mouse button was less fluid than before.

## Scope
The hover code runs on every `mousemove`, which arrives continuously while dragging. It now:
- does nothing while a mouse button is down (orbit and pan move the scene under the cursor on every frame, so every event meant a new raycast and a new preselection subset);
- does one raycast per move instead of two (the preselection layer is fed with the hit already found);
- runs one hover update at a time, dropping the moves that arrive meanwhile;
- skips the element property lookup used only by the hover tooltip when something is selected (the tooltip is hidden then).

## Non-Goals
- Changing how selections are drawn or the framing.

## Tasks
- [x] Reduce the hover work as above
- [x] `tsc -b` clean; hover, click, double click, tree selection, drag and Escape still behave (headless Chromium)
- [ ] Checked by the user: right-button drag with an element selected

## Evidence
No GPU in the test browser, so fluidity itself could not be measured; the work per mouse move was reduced by reading the code (before: 2 raycasts + preselection subset + property lookup per move, also while dragging).

## Next step
User check on a real model, then merge.
