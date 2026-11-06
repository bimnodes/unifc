# Project setup: clearing data and large files

**Status:** ✅ Shipped (PR #24, verified on the preview)
**Branch:** `feature/project-setup-clear-and-speed`
**Spec:** [`asdd/project-setup-clear-and-speed.md`](../asdd/project-setup-clear-and-speed.md)
**Author:** Claude Code
**Date:** 2026-11-06

## Intent
Two limits left by [phases 3b/3c](project-setup-native-write.md): emptying a panel field did not erase the value in the IFC, and big files (hundreds of MB) froze the tab for seconds on open and download.

## Scope
- `ifcNativeWrite.ts`: emptied fields are written as `$` (Revit `LongName` as `''`); edits are collected and applied in one pass; new `writeProject` (decode once → standard places → own set → encode once) returning `{ data, native }`.
- `stepText.ts` (new): `findEntity` fast path with `indexOf`, `splitArgs`, `statementEnd`; regex only for unusual formatting.
- `ifcSetup.ts`: native `windows-1252` decoding with 0x80–0x9F restored; `writeSetupText`; fast set lookup/removal (one regex for all properties, loop over relations).
- `ifcNative.ts`: `readProjectValues` returns `{}` for a file too big to decode.
- `IFCViewer.tsx` + 3 locales: `downloadPartial` notice when only the own property set could be written.
- Tests: 53 in total (+10).

## Measured (258 MB, Node 24)
Open 6.9 s → 0.17 s; download 14.7 s → 2.2 s (two saves).

## Checklist
- ✅ Clearing, Revit number kept, partial address clearing
- ✅ Byte round trip 0x00–0xFF; spaced layout; several relations; `IFCBUILDINGSTOREY` not mistaken for `IFCBUILDING`
- ✅ `npm run build`, `oxlint`, `npm test` green
- ✅ Real Revit IFC: open, edit + clear, re-save verified in memory
- ✅ `/code-review medium`: 8 findings, 5 fixed, 3 recorded (see Audit)
- ✅ Manual check on the preview: cleared fields stay cleared after reopening
- ✅ Merged to `main` (PR #24)

## Audit (`/code-review medium`, 2026-11-06)
**Fixed**
- Only the last relation to the old set was removed → all are removed.
- A native write failure was silent → the user is told (`downloadPartial`).
- `findEntity` could regex-scan a huge file because `IFCBUILDING` is a prefix of `IFCBUILDINGSTOREY` → the presence check looks for `TYPE(` / `TYPE `.
- No test for the new decoding and fallbacks → added.
- A shadowed variable name in the address code.

**Known limits (not changed)**
- Files above ~512 MB cannot be held as text: panel stays empty on open and the download reports an error.
- A key present with an empty value is read as "emptied by the user"; the panel only produces that when the user empties a field.
- No Web Worker: the tab still blocks while a big file is processed (now fractions of a second to a few seconds).

## Backlog — to review in the future
**Coordinate reference system (`IfcMapConversion`, IFC4 only).** Deliberately left out. Details and the condition to resume it are in the spec (last section).
