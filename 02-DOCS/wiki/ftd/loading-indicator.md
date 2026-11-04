# Loading indicator for lazy-loaded viewer

**Status:** ✅ Shipped and verified
**Branch:** `feat/loading-indicator`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
After lazy-loading `IFCViewer` and `web-ifc` (see `lazy-load-ifc-viewer.md`), creating/opening a project showed a blank or frozen screen while the chunks downloaded.

## Scope
- New `LoadingScreen` component (CSS spinner, `role="status"`, translated text).
- Shown while `createProject` / `openProject` run, and as the `Suspense` fallback for the viewer chunk.
- `loading` translation key in `de`, `en`, `es`.
- `web-ifc` import moved inside `try` so a failed download cannot leave the spinner stuck.

## Checklist
- ✅ `LoadingScreen.tsx` + `LoadingScreen.css`
- ✅ `loading` key in the three locales
- ✅ Wire into `App.tsx` (loading state + Suspense fallback)
- ✅ Spinner always cleared in `finally`
- ✅ `npm run build` passes
- ✅ Manual check in browser (Slow 3G, Chrome and Safari): spinner shown and cleared (user-verified 2026-11-04)
- ✅ Cloudflare redeploy confirmed green (user-verified 2026-11-04)

## Notes
- Language is local to `HomeScreen`, so the loading text uses the default (`de`), like `IFCViewer` does today. Lifting language state would fix it for both.
