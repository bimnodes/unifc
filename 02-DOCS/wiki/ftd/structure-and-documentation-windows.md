# Structure and Documentation windows in the properties panel

**Status:** ✅ Shipped (build, lint and tests green; browser check pending by the user)
**Branch:** `feat/structure-documentation-panels`
**Author:** Claude Code
**Date:** 2026-11-06

## Intent
The properties panel only had Project setup. It gets two more windows, each with its own icon: **Structure** (how the model is organised) and **Documentation** (which documents it refers to).

## How it is organised (BIM reasoning)
The repo has no BIM reference documents beyond its own specs, so the layout follows the IFC schema and ISO 19650 practice:
- **Structure** = the IFC spatial structure: `IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey > IfcSpace`, linked by `IfcRelAggregates`. It is the backbone every BIM tool navigates by. Each level shows its type, storeys show their elevation (ordered bottom to top) and every level shows how many elements it holds directly (`IfcRelContainedInSpatialStructure`).
- **Documentation** = `IfcDocumentInformation` (identifier, name, description, revision, status: the metadata ISO 19650 asks for in information containers) plus `IfcDocumentReference` entries that only point at a file or URL. Each document is a card.

## Scope
- Tabs under the panel header (icon + label; icons only when collapsed). The header icon and title follow the active window. Clicking a tab of the collapsed panel opens it there.
- `ifcStructure.ts` reads both lists from the file (fast `indexOf` scan, IFC2X3 and IFC4); `StructureView.tsx`, `DocumentsView.tsx` render them.
- Read-only for now; empty files show an explanatory message.
- Translations (`tab.*`, `structure.*`, `docs.*`) in `de`, `en`, `es`.

## Checklist
- ✅ Tabs with icons in `ProjectSetupPanel.tsx`
- ✅ Structure tree and document cards
- ✅ Reader with tests (3 new, 56/56 total)
- ✅ `npm run build`, `npm run lint`
- ⬜ Check in the browser with a real IFC (user)

## Next step
- Editing: add documents and rename levels, writing them back into the IFC (`IfcRelAssociatesDocument` to the project for documents).
- The windows show the file as opened; they do not refresh from unsaved panel edits.
