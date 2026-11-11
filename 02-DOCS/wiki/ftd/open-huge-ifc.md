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

## Non-Goals
- Saving huge files (needs byte-level editing without a string).
- Memory of the 3D viewer (web-ifc 0.0.39 inside web-ifc-viewer, 32-bit heap).

## Tasks
- [x] `condenseStep` + tests (tiny chunks, `;` inside strings, same result as the whole text)
- [x] Readers switched to `decodeForReading`
- [x] Synthetic 1.5 GB IFC: old way throws `Cannot create a string longer than 0x1fffffe8`, new way reads the structure in ~7 s (node)
- [x] `tsc -b` clean, 67 tests pass
- [ ] Checked by the user with the real 1.4 GB project in the browser (the 3D viewer part is unverified)
