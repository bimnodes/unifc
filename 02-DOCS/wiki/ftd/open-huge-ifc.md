---
title: "Open IFC files over 512 MB (1.4 GB project)"
status: in-progress
created: 2026-11-11
author: bimnodes
branch: feature/cambios-sesion
---

# Open IFC files over 512 MB

## Intent
A 1.4 GB project opens in BIM Vision but not in UniFC. Console error:
`RangeError: Failed to execute 'decode' on 'TextDecoder': Buffer size exceeds maximum heap object size`,
thrown from the `useMemo` calls of the viewer (`readObjects`, `readStructure`, `readDocuments`).

## Cause
Those readers decode the whole file into one JS string; V8 caps a string at ~512 MB (0x1fffffe8 chars).

## Scope
- `stepCondense.ts`: decodes the bytes in 32 MB chunks and keeps only the statements the read-only panels use (spatial structure, types and their relations, documents, postal address, own property set). Geometry is dropped.
- `decodeForReading` (ifcSetup.ts): whole file up to 256 MB, condensed above; cached per file. Used by every read function.
- Writing (`writeProject`, `writeSetup`, `writeNative`) is NOT changed: it must keep every byte, so saving a file over 512 MB is still unsupported.

## Second round: tab crash ("Esta página se ha vuelto a cargar")
After the string fix the tab was killed by Chrome (out of memory). The file was copied ~5 times: buffer, Blob, fetch of the blob URL, WebAssembly heap, plus a second web-ifc parse in App.tsx whose heap is never returned.
- IFCViewer: `loader.parse(bytes.buffer)` instead of Blob + `loadIfcUrl` (no Blob, no fetch copy)
- App.tsx: the sanity-check `OpenModel` is skipped above 256 MB (its storey loop discarded its results)
- Remaining copies: JS bytes + web-ifc 0.0.39 heap (wasm32, 4 GB cap) + three.js geometry

## Third round: loading never ends
No more crash, but triangulating 1.4 GB in one thread of web-ifc (wasm) takes minutes and shows nothing (the user saw the "loading geometry" stage). Decision (user): panels without 3D.
- Above 256 MB the viewer is created but no geometry is parsed; the editor opens right after the panels are read
- Notice in the viewport (`hugeFileNoGeometry`, en/es/de): 3D off, file cannot be saved from here
- Later option: progressive 3D with web-ifc 0.0.78 `StreamAllMeshes`

## Non-Goals
- Saving huge files (needs byte-level editing without a string).
- Memory of the 3D viewer (web-ifc 0.0.39 inside web-ifc-viewer, 32-bit heap).

## Tasks
- [x] `condenseStep` + tests (tiny chunks, `;` inside strings, same result as the whole text)
- [x] Readers switched to `decodeForReading`
- [x] Synthetic 1.5 GB IFC: old way throws `Cannot create a string longer than 0x1fffffe8`, new way reads the structure in ~7 s (node)
- [x] `tsc -b` clean, 67 tests pass
- [x] Blob/fetch and double parse removed; `tsc -b` clean, 67 tests pass (not run with a real huge model: none available here)
- [ ] Checked by the user with the real 1.4 GB project in the browser (the 3D viewer part is unverified)
