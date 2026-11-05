# Project setup saved inside the IFC

**Status:** ✅ Shipped and verified (PR #18 merged 2026-11-05)
**Branch:** `feature/project-setup-persistence`
**Spec:** [`asdd/project-setup-persistence.md`](../asdd/project-setup-persistence.md)
**Author:** Claude Code
**Date:** 2026-11-05

## Intent
The Project setup values used to live in `localStorage`: one global set, wiped on every create/open. Now they travel **inside the IFC**, so each project keeps its own data and any copy of the file carries it.

## Scope
- **Download IFC** button in the viewer header (de/en/es). The file is the original model plus one `IfcPropertySet` named `Pset_UniFC_ProjectSetup` attached to the `IfcProject`, with one `IfcPropertySingleValue(IfcText)` per filled field (name = field id, so it does not depend on the UI language; selects store their code).
- **Opening** an IFC that has that set fills the panel from it. An IFC without it (e.g. from Revit) opens empty. A new project starts empty.
- **Title = file name.** The header title (above "Open BIM Platform") is the *Projektname* field when filled, else the opened file's name without `.ifc`, else "Neues Projekt / New project / Nuevo proyecto". The download is named `<title>.ifc`, made safe for any OS (`safeFileName`).
- Removed: `localStorage` persistence (`useProjectSetup`), the "Guardado ✓" indicator and the clear-on-entry logic. State lives in memory; the IFC is the single source of truth.
- Unsaved-changes guard: `beforeunload` prompt and a confirm on "Back" when the panel differs from what was last downloaded/opened.
- Shared `src/ifcGuid.ts` (moved out of `App.tsx`).
- `npm test` (`node --test`, no new dependency) with 12 tests for the write/read cycle.

## Design decision: edit the STEP text, not web-ifc
`web-ifc` can write (`CreateIfcEntity`, `WriteLine`, `SaveModel`) but `SaveModel` re-serialises the whole model and may alter or drop data. Editing the text appends three kinds of lines before the last `ENDSEC;` and touches nothing else. Same lines are valid in IFC2x3 and IFC4; it is testable without WASM. Bytes ↔ text are mapped one-to-one (not `TextDecoder('latin1')`, which is windows-1252 and corrupts bytes 0x80–0x9F). Non-ASCII values are written as `\X2\…\X0\`.

## Checklist
- ✅ Write, read, replace-on-resave, clear, CRLF, owner-history fallback, raw-byte preservation, file-name safety (12 tests)
- ✅ Download button, title logic, three languages (368 keys per file, identical)
- ✅ `npm run build`, `oxlint` 0 warnings, `npm test` green
- ✅ `/code-review medium` run: 7 findings, 5 fixed (see Audit), 2 recorded
- ✅ Manual check on the branch preview: fill panel → download → open that file → values restored; unsaved-changes guard (user-verified 2026-11-05)
- ✅ Downloaded file opened in BIMvision: model loads and the `Pset_UniFC_ProjectSetup` parameters are visible (user-verified 2026-11-05)
- ✅ Merged to `main` (PR #18)

## Audit (`/code-review medium`, 2026-11-05)
**Fixed**
- Byte round trip corrupted raw bytes 0x80–0x9F (`latin1` = windows-1252) → manual one-to-one decode; test added.
- Blob URL revoked right after `click()` could cancel the download in Firefox/Safari → revoked after 10 s.
- Old-set removal regexes could match mid-token → anchored to statement starts.
- IFC2x3 project with `$` owner produced entities without OwnerHistory → borrows the file's `IfcOwnerHistory`.
- File name: `.`, `..`, trailing dots/spaces, control characters, reserved Windows names → `safeFileName`.
- Original bytes were duplicated with `slice()` → the single buffer is kept.

**Known limits (not changed)**
- Old-set removal still scans the whole text; on very large IFCs saving takes noticeable time. Acceptable for now.
- Reading only understands the property format this app writes (`IfcText`); a set written by another tool with other value types is ignored for those entries.
- A file with several `IfcProject`s uses the first.
- No real Revit files available: reading validated with synthetic IFC2x3/IFC4 only. Writing validated in BIMvision with a generated IFC4 project; other viewers (Solibri, Revit) not yet checked.
- Edits are only kept if the IFC is downloaded. Unsaved changes trigger the browser's generic prompt on closing/reloading the tab and a translated confirm on "Back" (the browser does not allow custom text in the first).

## Notes
- Phase 3 (not started): map fields with a native IFC home (project name/description, address, units) so other tools read them without knowing our set.
- Supersedes the "Known limits" about per-project data, title and `localStorage` in [`project-setup-panel.md`](project-setup-panel.md).
