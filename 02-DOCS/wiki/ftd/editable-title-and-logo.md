# Editable project title and UniFC logo in the header

**Status:** ✅ Shipped (build, lint and tests green; visual check pending by the user)
**Branch:** `feat/editable-title-logo`
**Author:** Claude Code
**Date:** 2026-11-06

## Intent
The editor header showed the project title as plain text. The user wants to rename the project from there, the title and the "Open BIM Platform" line left-aligned, and a UniFC logo beside them.

## Scope
- `EditableTitle`: click the title to edit; Enter or leaving the field saves, Escape cancels.
- The title is the "Projektname" field of the project setup, so a rename is also the name of the downloaded `.ifc` and is written into the file on download. An emptied title falls back to the file name.
- Title and subtitle left-aligned in one column.
- `UniFCLogo`: inline SVG (isometric cube on a blue tile) to the left of both.
- `editTitle` tooltip key in `de`, `en`, `es`.

## Checklist
- ✅ `EditableTitle.tsx`, `UniFCLogo.tsx`
- ✅ Header wired in `IFCViewer.tsx`
- ✅ `editTitle` in the three locales
- ✅ `npm run build`, `npm run lint`, `npm test` (53/53)
- ⬜ Visual check in the browser (user)

## Notes
- The home screen keeps its text-only logo; the mark is only in the editor header for now.
