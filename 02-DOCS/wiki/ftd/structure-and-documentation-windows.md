# Structure and Documentation panels

**Status:** ✅ Shipped and verified (PRs #33–#41; user-reviewed in the browser step by step, 2026-11-06)
**Branch:** `feat/structure-documentation-panels`
**Author:** Claude Code
**Date:** 2026-11-06

## Intent
The editor only had the Project setup panel. It gets two more panels of the same kind, each with its own icon: **Structure** (how the model is organised) and **Documentation** (which documents it refers to). They are separate windows below Project setup (each with its own header button), not groups or tabs inside it.

## How it is organised (BIM reasoning)
The repo has no BIM reference documents beyond its own specs, so the layout follows the IFC schema and ISO 19650 practice:
- **Structure** = the IFC spatial structure: `IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey > IfcSpace`, linked by `IfcRelAggregates`. It is the backbone every BIM tool navigates by. Each level shows its type, storeys show their elevation (ordered bottom to top) and every level shows how many elements it holds directly (`IfcRelContainedInSpatialStructure`).
- **Documentation** = `IfcDocumentInformation` (identifier, name, description, revision, status: the metadata ISO 19650 asks for in information containers) plus `IfcDocumentReference` entries that only point at a file or URL. Each document is a card.

## Scope
- `PropertiesDock`: one column next to the viewer with three stacked sections, each with a header button (icon, title, fold arrow). Project setup starts open, Structure and Documentation start folded. It is an accordion: opening a section closes the open one (applies to every section of `sections`, present and future). A bar along the whole right edge of the column (chevron) collapses it to an icon strip and opens it again; an icon in the strip reopens it on that section.
- `ifcStructure.ts` reads both lists from the file (fast `indexOf` scan, IFC2X3 and IFC4); `StructureView.tsx`, `DocumentsView.tsx` render them.
- Read-only for now; empty files show an explanatory message.
- Translations (`structure.*`, `docs.*`) in `de`, `en`, `es`.

## Structure rows and scrollbars
- Only levels (storeys) get a box: name and level number (1 = lowest of its building, from the elevations) on top, and under them height and number of rooms (`IfcSpace` below that level, counted in `ifcStructure.ts`). Every other row (project, site, building, rooms) is plain text. Long names wrap instead of being cut.
- The scrollbar of every section is hidden (`.ps-body`); wheel, touch and keyboard scrolling work as before.

## Selected section goes first
With a section selected the column shows only two headers: the selected section on top with its body filling the column, and the next section's header at the very bottom. If the selected one is the last section, the previous section's header (folded) is above it and the body runs to the bottom of the screen. The other sections are hidden; clicking the selected header folds it and shows every header again, which is how to reach a section that is not adjacent. Implemented as `visible` in `PropertiesDock.tsx`, so new sections follow it.

## More sections and language check
- Added **Calculations**, **Objects** and **Plans** (icons, own colours violet / rose / lime). Their bodies are a "coming soon" card with a one-line description until each gets its spec.
- Language audit of `de`/`en`/`es`: all 391+ keys exist in the three; `setup.panelTitle` was still English in `es` and `de` ("Configuración del proyecto" / "Projekteinstellungen"), the `workStatus` hint too; stray `\r` characters at the end of many values were removed.

## Section colours
Every section has its own accent (`accent` in `PropertiesDock.tsx`; required, so new sections must pick one): Project setup blue `#2563eb`, Structure teal `#0d9488`, Documentation orange `#ea580c`. The accent re-points `--primary*` inside the section, so the icon, header tint, left bar, focus rings and counters all follow it, in light and dark mode.

## Checklist
- ✅ `PropertiesDock` with the three stacked sections (first version used tabs, the second put the panels side by side; both replaced)
- ✅ Structure tree and document cards
- ✅ Reader with tests (3 new, 56/56 total)
- ✅ `npm run build`, `npm run lint`
- ✅ Check in the browser (user, each iteration)

## Audit (2026-11-06)
- No open PRs and no merge conflicts; every feature branch of this work was squash-merged and deleted (remote has only `main`).
- `npm run build`, `npm run lint`, `npm test` (56/56) green on `main`.
- Languages: `de`, `en`, `es` have the same keys; every key used in code exists. Unused leftovers: `buildingLevels` (older than this work). The `calc`/`objects`/`plans` sections are placeholders ("coming soon") until each has a spec.
- Known limits: the Structure and Documentation windows read the file as opened (not unsaved edits); the entity scan assumes upper-case `#id=IFCTYPE(` formatting, like the rest of the file reading.

## Next step
- Editing: add documents and rename levels, writing them back into the IFC (`IfcRelAssociatesDocument` to the project for documents).
- The windows show the file as opened; they do not refresh from unsaved panel edits.
