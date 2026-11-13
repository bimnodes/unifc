---
title: "3D geometry for huge IFC files (progressive)"
status: in-progress
created: 2026-11-12
author: bimnodes
branch: feature/big-ifc-geometry
---

# 3D geometry for huge IFC files

## Intent
Files over 256 MB opened with the panels but without 3D (see `open-huge-ifc.md`). The user wants to see the geometry.

## Scope
- `src/bigGeometry/geometryWorker.ts`: Web Worker with web-ifc 0.0.78. The file is read from disk by byte ranges (`OpenModelFromCallback` + `FileReaderSync`), so it is never held in memory. Elements stream out (`StreamAllMeshesWithTypes`, spaces/openings skipped), are moved to world space, grouped by colour and posted in ~400k-vertex batches (transferred, not copied).
- `src/bigGeometry/loadBigGeometry.ts`: one three.js mesh per batch, added to the viewer scene as it arrives; camera frames on the first batch and at the end. `mesh.userData.pieces` keeps [expressId, firstIndex, indexCount] for a later "select in 3D".
- App: above 256 MB `condenseForReading(file)` reads the File in 32 MB chunks; `ifcBytes` is then only what the panels read, and `hugeFile` carries the File. Saving is blocked for these files (it would write a truncated IFC).
- Banner in the viewport: progress while building, then "too large to save, 3D read-only" (en/es/de).

## Second round: selection and fluidity
- Where the time goes: web-ifc triangulating in one wasm thread (~80 % in a synthetic profile); more workers would each hold the model's tape, too much memory for 1.4 GB. Not pursued.
- **Selection** (click, shift/ctrl to add, Escape or click on nothing to clear, double click reveals in Objects, selection from the Objects tree): GPU picking. The worker gives every vertex its element's express id as 4 bytes (`pickIds`); a click draws the model once for one pixel into a 1x1 target and reads it back. No CPU raycast over millions of triangles. The marking is a copy of the picked triangles (pink, like the viewer's).
- Type and name of the element come from the model the worker keeps open (`describe`), available when the build is done.
- **Fluidity while moving the camera**: pieces are sorted biggest first inside each batch; `controlstart` draws only the first 30 % of each index buffer, `controlend` draws all.

## Non-Goals
- Hover preview in 3D for huge files, saving huge files, using several workers.

## Tasks
- [x] `condenseFile` (async, from a Blob) + test
- [x] Worker + loader + viewer integration + save guard
- [x] Headless Chromium with a synthetic 302 MB IFC (6000 extruded walls + padding): panels in 4 s, 3D complete in ~5 s, banner switches to read-only
- [x] Small file (4 MB) still loads through the old path, no banner
- [x] `tsc -b` clean, lint 0 errors, 68 tests pass
- [x] Chromium, synthetic 302 MB / 6000 walls: click selects "Wall 4836" (type + name), marking drawn, Escape clears; while dragging ~34 % of the pixels are drawn, all after release
- [x] Lint 0 errors, 68 tests pass; 4 MB file unaffected
- [ ] Checked by the user with the real 1.4 GB project (speed and memory of the real geometry are unknown)
