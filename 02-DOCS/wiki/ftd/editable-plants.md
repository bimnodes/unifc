---
author: bimnodes
branch: feature/editable-plants
status: done
merged: 2026-11-10
merged_by: bimnodes
---

# Feature: Editable Building Levels (Plants)

## Intent
Allow users to modify building level (floor) properties directly in the Structure view: name and elevation height. Users can click on level names or heights to edit them inline without leaving the hierarchical view.

## Scope
- **Inline editing in Structure**: Make level names and heights clickable to edit
- **Level name editing**: Click name to edit, press Enter to save or Escape to cancel
- **Level height editing**: Click height value to edit elevation, step by 0.5m
- **Visual feedback**: Hover effect shows clickable areas
- **All languages**: Translations in en, es, de

## Checklist
- [x] Add state management to StructureView for editing mode
- [x] Make IFCBUILDINGSTOREY names inline editable
- [x] Make IFCBUILDINGSTOREY elevation inline editable
- [x] Add CSS styles for editable elements and inputs
- [x] Add help text translations for all languages
- [x] Test keyboard shortcuts (Enter to save, Escape to cancel)
- [x] Verify layout responsive and accessible
- [x] **Add persistence**: Save changes to SetupValues
- [x] **Pass onChange callback**: Through PropertiesDock → StructureView
- [x] **Collect level changes**: Build map of all modified levels
- [x] **Store as JSON**: Under 'buildingLevels' key for recovery on reload

## Evidence
- StructureView shows levels with hover highlight on editable fields
- Click name to edit, press Enter/Escape or click away to confirm/cancel
- Click height value to edit, step by 0.5m increments
- All 3 language translations present and working
- Changes persist when navigating away and returning to Structure section
- Levels saved in SetupValues under 'buildingLevels' key
- Multiple level edits collected and saved together
- Commits:
  - ce84f7d: Inline editable building levels in Structure view
  - 147a3a8: Add persistence via onChange callback
  - 41ec6a4: Document persistence implementation
  - 390ec61: Add code comments for clarity
