# Project setup side panel

**Status:** ✅ Shipped (PR #16 merged 2026-11-05)
**Branch:** `feature/project-setup-panel`
**Spec:** [`asdd/project-setup-panel.md`](../asdd/project-setup-panel.md) (written afterwards, 2026-11-06)
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
Let the user enter and read the project's master data (BIM project information) without leaving the 3D viewer. The panel works like a properties window: simple, modern, same visual language as the home cards (blue/green gradients, rounded surfaces).

## Context
- A first attempt (a full-screen "Project setup" page reached from the home screen) was discarded by the owner and the branch deleted. This feature replaces it.
- The 11 groups (A–K) and their fields come from the owner's BIM project-information list (German field names, Spanish descriptions). German names are kept as the base labels; English and Spanish were added.

## Scope
- `ProjectSetupPanel` to the left of the viewer, collapsible. Collapsed it is a 56 px rail; the icon (or the arrow, when open) toggles it.
- 11 accordion groups, one open at a time, each with a `filled/total` counter. The panel scrolls; groups never shrink.
- 146 fields (`src/projectSetup/fields.ts`): text, textarea, date and select. Selects: Projektart, Gebäudenutzung, Projektstatus, Projektsprache, HOAI-Leistungsphase, IFC-Version, Revit-Version, Längen-/Flächen-/Volumeneinheit.
- Shown for **every** project. New project: *Allgemeine Projektinformationen* open. Opened IFC: all groups collapsed.
- Values auto-save to `localStorage` (`unifc.projectSetup`, 400 ms debounce, flushed on leaving the editor). A single global set, **not per project**.
- Values are cleared when a project is **successfully** created or opened, so every project starts blank (owner requirement). A failed load keeps the previous values.
- All text in `de`/`en`/`es` (367 keys per file, identical). Panel title: "Projekt-Setup" / "Project setup" / "Configuración del proyecto".
- Also fixed: two hardcoded Spanish strings ("Nuevo Proyecto", "Abrir →") now translated.

## Checklist
- ✅ Panel, accordion, collapse, scroll
- ✅ Groups A–K with fields and translations (key parity verified by script; every field has label + hint in all three languages)
- ✅ New project → group A open; opened project → all collapsed
- ✅ Blank start for each project; cleared only after a successful load
- ✅ Left-aligned labels and inputs
- ✅ `npm run build` passes, `oxlint` 0 warnings
- ✅ `/code-review medium` run, 7 findings: 3 fixed (see Audit), 4 recorded below
- ✅ Manual check on the branch preview: works correctly (user-verified 2026-11-05)
- ✅ Cloudflare preview green (`eef9182`)
- ✅ Merged to `main` (PR #16)
- ✅ Production redeploy confirmed on unifc.bimnodes.app (user-verified 2026-11-06)

## Audit (`/code-review medium`, 2026-11-04)
**Fixed**
- Edits made within 400 ms of leaving the editor were lost → flushed on unmount.
- A failed load wiped the saved setup (cleared before the load succeeded) → cleared only after success.
- Two identical toggle buttons announced twice to screen readers → the arrow is now decorative (`aria-hidden`, not focusable); the icon button is the accessible toggle.

**Known limits (not changed)**
- Data is not tied to a project and is not stored in the IFC; it is wiped on each create/open. Persisting per project needs a decision (write into the IFC, or export/import a file).
- New-project name in the header is translated once at creation and does not follow later language changes; the "Projektname" field is not linked to the header title.
- The viewer is nudged via a synthetic window `resize` 260 ms after toggling (matches the CSS transition). A `ResizeObserver` would be sturdier.
- Native date inputs follow the browser's locale, not the app language.
- Data sits unencrypted in `localStorage`; fine for now, revisit before storing anything sensitive.
- Pre-existing, not touched: `IFCViewer`'s init effect depends on `t`.

## Notes
- Update 2026-11-05: per-project data, header title and `localStorage` limits are addressed in [`project-setup-persistence.md`](project-setup-persistence.md).
- Adding a group or field: edit `fields.ts` and add `setup.group.<id>`, `setup.field.<id>`, `setup.hint.<id>` (and `setup.option.<field>.<value>` for selects) to the three locale files.
- On narrow screens (≤768 px) the panel floats over the viewer.
