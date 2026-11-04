# Fix Cloudflare build: missing `three` types

**Status:** ✅ Shipped
**Branch:** `fix/cloudflare-build-three-types`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
Cloudflare Pages failed to build `unifc` at `tsc -b` and nothing was deployed. Restore the build so the deploy goes through.

## Scope
- `src/IFCViewer.tsx` imports `three` directly, but `three` was only a transitive dependency (via `web-ifc-viewer`) and no type declarations were installed.
- Declare `three` as a direct dependency and add matching `@types/three`.
- No source code changes.

## Checklist
- ✅ Reproduce the cause: `error TS7016: Could not find a declaration file for module 'three'`
- ✅ Add `three@0.135.0` (same version already resolved by `web-ifc-viewer`, pinned exact)
- ✅ Add `@types/three@0.135.0` as devDependency
- ✅ `npm clean-install` + `npm run build` pass locally (same commands as Cloudflare)
- ✅ PR merged to `main`
- ⏳ Cloudflare redeploy confirmed (check dashboard after merge)

## Evidence
**Cloudflare error (2026-11-03):**
```
src/IFCViewer.tsx(3,23): error TS7016: Could not find a declaration file for module 'three'.
```
**Local after fix:** `tsc -b` passes, `vite build` succeeds.

## Next
- Confirm the Cloudflare Pages deploy on `main` is green.
- Bundle is ~8 MB (1.27 MB gzip); consider code-splitting the viewer later.
