# Code review hardening (2026-11-04 changes)

**Status:** ✅ Shipped (pending manual check and Cloudflare deploy)
**Branch:** `fix/code-review-hardening`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
A `/code-review` pass (medium) over `80f0dd0..main` (build fix, lazy-load, loading indicator, shared language, language selector) found 9 issues. Fix the real and cheap ones; record the rest.

## Scope
**Fixed**
- Failed `IFCViewer` chunk (e.g. after a redeploy) left a blank screen → `LoadErrorBoundary` + `LoadError` screen with a reload button.
- Failed `web-ifc` import/init only logged to console → `loadFailed` state shows `LoadError`.
- Selector: Space selected on keydown and the keyup could reopen the list → select on keyup.
- Selector: Tab left focus on an unmounted list → close refocuses the button, then Tab moves on.
- Selector: `aria-labelledby` hid the current language from screen readers → label + button content.
- Browser-derived language was saved as a user choice → persist only on explicit `setLanguage`; `navigator.language` lowercased.
- Union Jack clip id came from `useId` (may contain `:`) → fixed static id.
- 4 `oxlint` warnings in `App.tsx` (no-op expressions) → `void` (behaviour kept: `GetLine` still validates storeys).
- New keys `loadError`, `reload` in `de`, `en`, `es`.

**Not changed (decision)**
- `three` pinned at 0.135.0 vs peer `three@0.149`: left as is until a real runtime problem appears (owner decision).
- Re-entry guard / stale `projectName` on failed load: low risk, home screen is unmounted while loading.

## Checklist
- ✅ `LoadError.tsx` (screen + error boundary)
- ✅ Error handling in `createProject` / `openProject`
- ✅ Selector keyboard and aria fixes
- ✅ `LanguageProvider` persistence fix
- ✅ `npm run build` passes, `oxlint` reports 0 warnings
- ⏳ Manual check: selector with keyboard (Space, Enter, Tab, Escape); first visit with a non-saved browser language; error screen (DevTools: block `IFCViewer-*.js` or go Offline before Create)
- ⏳ Cloudflare redeploy confirmed

## Notes
- The error screen offers **Reload**, not retry: a failed dynamic `import()` stays cached in the module map, so retrying without a reload fails again.
- Error screen text uses the shared language (see `shared-language-context.md`).
