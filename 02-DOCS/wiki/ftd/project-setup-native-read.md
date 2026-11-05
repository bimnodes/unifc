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
- `npm test` now picks up every `*.test.ts` (27 tests).

## Checklist
- ✅ Standard-place reading incl. negative coordinates, nested/quoted args
- ✅ Own set wins; placeholders ignored; unreadable files read as empty; reading never changes the file
- ✅ `npm run build`, `oxlint` 0 warnings, `npm test` green
- ✅ `/code-review medium` run: 7 findings, 5 fixed, 2 recorded (see Audit)
- ✅ Real Revit 26 IFC (German, 17 MB) read in 0.5 s; user opened two IFCs on the preview (2026-11-05) and reported only project name, coordinates and building name filled → follow-up below
- ⬜ Merge to `main` (human review)

## Audit (`/code-review medium`, 2026-11-05)
**Fixed**
- A site on the equator or prime meridian lost its coordinates (angle 0 was treated as missing) → only a missing value is "no data".
- Address was only looked up on the site → also read from `IfcBuilding.BuildingAddress`.
- The default-name filter hit every field (a town called "Gebäude" vanished) → applied to names only.
- The whole file was decoded twice per open → decoded once, shared by both readers.
- `\X4\` (characters outside the BMP) was not decoded → supported.
- Only the first match is searched instead of materialising all sites/buildings.

**Known limits (not changed)**
- STEP `/* … */` comments containing `;`, `'` or `)` can break statement boundaries. Rare in practice.
- `\S\` (ISO 8859 shift) escapes from very old exporters are not decoded.
- A project name the user cleared on purpose is not stored (empty values are never written), so a native name fills it again on reopening.
- Only the first project/site/building is read; the file is still scanned a few times per open (acceptable until a large real file shows otherwise).

## Follow-up from real Revit files (2026-11-05)
Reading a real Revit file showed: `IfcProject.Name` holds the project **number** and `LongName` the project name; unset values are written as "Nicht definiert"; the postal address comes with shifted slots (street in `Town`, postal code in `Region`, city in `PostalCode`). Fixed: Name → Projektnummer when a LongName exists; "Nicht definiert" ignored everywhere. Also fixed: when `Region` is a 4–5 digit postal code and `PostalCode` is not numeric, the address is read as Revit's shifted layout (street = Town, postal code = Region, city = PostalCode); the state is then left empty because the file does not carry it. Normal addresses are untouched.
Most other panel fields simply do not exist in that file (the only property sets on site and building are `Pset_SiteCommon.Reference` and `Pset_BuildingCommon`).

## Notes
- Units of an existing IFC are never touched (changing them changes the geometry). Writing into native entities (3b/3c) and CRS (`IfcMapConversion`, IFC4 only) are separate, later steps.
- Name rule is an assumption: `LongName`, else `Name`. Programs differ in how they fill them; validate with real files.
- A file that carries a project name now gets that name as header title and as download name (existing rule: *Projektname* beats the file name).
