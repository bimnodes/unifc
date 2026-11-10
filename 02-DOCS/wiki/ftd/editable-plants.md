---
author: bimnodes
branch: feature/editable-plants
status: done
merged: 2026-11-10
merged_by: bimnodes
---

# Feature: Editable Building Levels (Plants)

## Intent
Allow users to modify building level (floor) properties: name and elevation height. Currently levels are hardcoded; users need interactive UI to customize per-project.

## Scope
- **Add section** to PropertiesDock for "Plans" (currently Coming Soon)
- **Level editor UI**: table/list showing all levels with inline editable name & height fields
- **Add/delete levels**: buttons to add new levels or remove existing ones
- **Persist changes**: store modified levels in SetupValues (project metadata)
- **Read from IFC** on load: extract BuildingStorey entities if available

## Checklist
- [ ] Create PlanView component to replace ComingSoonView in "plans" section
- [ ] Render levels as editable rows (name and elevation inputs)
- [ ] Add buttons: "Add Level", "Delete Level"
- [ ] Integrate with SetupValues to persist changes
- [ ] Test in browser: add/edit/delete levels, verify they appear in structure
- [ ] Verify layout responsive and accessible
- [ ] Merge to main

## Evidence
- PlanView component renders and allows editing
- SetupValues can store and retrieve modified levels
- Changes persist across app reload
- UI integrates cleanly with existing PropertiesDock

## Next Step
Fusionado en main el 2026-11-10 (68a40dd).
