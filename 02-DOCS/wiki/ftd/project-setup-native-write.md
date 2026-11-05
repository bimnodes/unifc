# Project setup written to the IFC's standard places (phases 3b/3c)

**Status:** 🟡 In review
**Branch:** `feature/project-setup-native-write`
**Spec:** [`asdd/project-setup-native-write.md`](../asdd/project-setup-native-write.md)
**Author:** Claude Code
**Date:** 2026-11-05

## Intent
The panel values lived only in `Pset_UniFC_ProjectSetup`, so other IFC programs did not show them. On "Download IFC" they are now also written to the standard places (project, building, site, postal address). The own property set is still written.

## Scope
- New `src/projectSetup/ifcNativeWrite.ts` (`writeNative`), called from `IFCViewer.downloadIfc` before `writeSetup`.
- `ifcNative.ts`: `splitArgRanges` and `findEntity` (positions of arguments/entities) so attributes can be replaced in place; `readNativeFromText` exported.
- `ifcSetup.ts`: `encodeText` exported.
- 12 new tests (43 in total).

## Behaviour
- Only changed attributes are touched; an unchanged file comes out identical; empty values never erase file data.
- With a `LongName` (Revit): name → `LongName`, number → `Name`. A building `LongName` that repeated the name follows it.
- Coordinates → compound angles; address reuses the referenced `IfcPostalAddress` (Revit's shifted slots end up in order) or creates one on the site.
- Units, geometry and CRS are never touched. Any mapping error returns the original file.

## Checklist
- ✅ Round trip of every field, negative and equator coordinates
- ✅ Unchanged / empty / foreign files untouched
- ✅ `npm run build`, `oxlint`, `npm test` green
- ✅ Run in memory on a real Revit 26 IFC: values land in the right attributes, original not modified
- ⬜ `/code-review medium`
- ⬜ Manual check: download from the preview and open in another IFC program
- ⬜ Merge to `main` (human review)
