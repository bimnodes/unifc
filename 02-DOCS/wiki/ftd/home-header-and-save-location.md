# Home header like the editor, and saving next to the opened file

**Status:** ✅ Shipped and verified (PRs #30, #31, #32; user-verified 2026-11-06)
**Branch:** `feat/home-header-save-as`
**Author:** Claude Code
**Date:** 2026-11-06

## Intent
The home screen header should look like the editor's (logo left, texts left-aligned beside it). Downloading an opened file should go back to the folder it came from, asking before overwriting it.

## Scope
- Home header: `UniFCLogo` to the left of title and subtitle, which are left-aligned.
- Opening a file uses `showOpenFilePicker` and keeps the file handle (`fileAccess.ts`).
- Download with a handle: dialog "Overwrite / Save as… / Cancel". Overwrite writes straight into the file; Save as opens the "save as" window in the original folder. The chosen file becomes the new target.
- New project (no handle): the "save as" window opens directly.
- Firefox/Safari (no File System Access API): the old open input and plain download remain.
- Translations in `de`, `en`, `es`.

## Checklist
- ✅ `fileAccess.ts`, handle passed `HomeScreen` → `App` → `IFCViewer`
- ✅ Overwrite dialog and save-as flow
- ✅ Home header with logo
- ✅ `npm run build`, `npm run lint`, `npm test` (53/53)
- ✅ Check in Chrome/Edge: open, download, overwrite, save as (user-verified 2026-11-06)
- ✅ Follow-up: saving under another name reopens the saved file (see below)

## Notes
- A browser cannot show the full path; "same location" is done by starting the save window in the opened file's folder.
- Overwriting targets the opened file's name even if the title was renamed; "Save as…" proposes the title as file name.

## Follow-up: reopen after "Save as"
Saving an opened file under another name (or folder) now reopens the saved file, so the session, the title and later overwrites all point at it. The new file name is written as the project name so the reopened title matches. Branch `fix/reopen-after-save-as`.

## Follow-up: nothing is saved without changes
"Descargar IFC" does nothing but show "No changes to save" for 3 s when the setup equals what the file already holds. A new project that was never saved still saves the first time. Branch `fix/skip-save-without-changes`.
