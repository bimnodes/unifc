---
title: "Open IFC in Chrome"
status: done
created: 2026-11-11
author: bimnodes
branch: fix/chrome-open-ifc
---

# Open IFC in Chrome

## Intent
Opening an .ifc from the home screen did nothing in one Chrome install (worked in Edge and Safari, same code).

## Scope
- Home screen "open project" always uses `<input type="file" accept=".ifc">`.
- `showOpenFilePicker` is no longer used to open; saving still uses the File System Access API.

## Non-Goals
- Saving back into the original folder after opening (the handle is now `null` on open; saving falls back to the save dialog).
- Root-causing the Chrome profile issue (reproduced in incognito, so not an extension or site data).

## Tasks
- [x] Reproduce: picker selected a file, nothing loaded, no error screen
- [x] Force the `<input>` path and confirm it opens in Chrome
- [x] Remove the picker from the open flow
- [x] `tsc -b` clean

## Evidence
User confirmed in Chrome that opening works with the `<input>` path.

## Next step
None.
