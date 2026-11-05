# Project setup pre-filled from the IFC (phase 3a)

**Status:** 🟡 In review (PR open, pending manual check with a real IFC)
**Branch:** `feature/project-setup-native-read`
**Spec:** [`asdd/project-setup-native-read.md`](../asdd/project-setup-native-read.md)
**Author:** Claude Code
**Date:** 2026-11-05

## Intent
Opening an IFC from another program (Revit…) left the Project setup panel empty even though the file already carries name, address and coordinates in the standard IFC places. Now the panel fills itself from them. Read-only: the file is never modified.

## Scope
- `src/projectSetup/ifcNative.ts`: `readNative` (project, building, site, postal address) and `readProjectValues` (native values, with the app's own saved set winning).
- `App.tsx` uses `readProjectValues` when opening a file; a new project still starts empty.
- Fields filled: Projektname, Projektbeschreibung, Gebäudename, Grundstücksnummer, Geografische Koordinaten (decimal degrees), Straße, PLZ/Ort, Bundesland/Land.
- Ignored as "nobody filled this in": empty, `$`, `UniFC Project`, `Grundstück`, `Gebäude`, `Project Name`.
- Text decoding: STEP escapes, raw UTF-8 and Latin-1 files.
- `npm test` now picks up every `*.test.ts` (22 tests).

## Checklist
- ✅ Standard-place reading incl. negative coordinates, nested/quoted args
- ✅ Own set wins; placeholders ignored; unreadable files read as empty; reading never changes the file
- ✅ `npm run build`, `oxlint` 0 warnings, `npm test` green
- ⬜ Audit (`/code-review`) recorded below
- ⬜ Manual check on the branch preview with a real Revit IFC (none available yet)
- ⬜ Merge to `main` (human review)

## Notes
- Units of an existing IFC are never touched (changing them changes the geometry). Writing into native entities (3b/3c) and CRS (`IfcMapConversion`, IFC4 only) are separate, later steps.
- Name rule is an assumption: `LongName`, else `Name`. Programs differ in how they fill them; validate with real files.
- A file that carries a project name now gets that name as header title and as download name (existing rule: *Projektname* beats the file name).
