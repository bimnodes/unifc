# Project setup written to the IFC's standard places (phases 3b/3c)

**Status:** ✅ Shipped (PR #22, verified in another IFC program)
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
- 15 new tests (46 in total).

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
- ✅ `/code-review medium`: 7 findings, 4 fixed, 3 recorded (see Audit)
- ✅ Manual check: downloaded from the preview and opened in another IFC program
- ✅ Merged to `main` (PR #22)

## Audit (`/code-review medium`, 2026-11-05)
**Fixed**
- Editing one address part rewrote the others from their combined text (e.g. "1012 AB Amsterdam" re-split wrongly, multi-line street collapsed, region moved into country) → an existing address now only gets the parts the user changed; Revit's shifted layout is the only case rewritten whole.
- A single state/country value now goes to the slot the file already uses.
- Coordinates with decimal comma and `;` ("52,52; 13,40") were silently ignored → understood.
- Building statement parsed twice and a misleading variable name → parsed once.

**Known limits (not changed)**
- Clearing a field does not erase the native value (by design, same rule as reading); it reappears on reopening.
- A project number without a `LongName` goes only to the own property set.
- Very large files (hundreds of MB): the download scans the text several times and may freeze the tab for a few seconds.
