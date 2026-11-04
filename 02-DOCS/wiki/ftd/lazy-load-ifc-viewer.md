# Lazy-load IFC viewer and web-ifc (bundle size)

**Status:** ✅ Shipped and verified
**Branch:** `perf/lazy-load-ifc-viewer`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
`vite build` produced a single ~8.3 MB JS bundle (1.27 MB gzip), so the home screen waited for `three`, `web-ifc-viewer` and `web-ifc` it does not use.

## Scope
- `src/App.tsx` only: `IFCViewer` via `React.lazy` + `Suspense`, `web-ifc` via dynamic `import()` inside `createProject` / `openProject`.
- No behaviour change; the peer-dependency warning on `three@0.149` is out of scope.

## Checklist
- ✅ Lazy-load `IFCViewer` (named export mapped to default)
- ✅ Dynamic import of `web-ifc` where the IFC API is used
- ✅ `npm run build` passes (tsc + vite)
- ✅ Manual check: create project and open .ifc file in the browser (user-verified 2026-11-04)
- ✅ Cloudflare redeploy confirmed green (user-verified 2026-11-04)

## Evidence
| Chunk | Before | After |
|---|---|---|
| Initial `index` JS | 8,294 kB (1,269 kB gz) | 229 kB (72 kB gz) |
| `web-ifc-api` | in main | 3,539 kB, on demand |
| `IFCViewer` | in main | 4,549 kB, on demand |

## Next
- Verified in browser and Cloudflare; feature complete.
- Optional: split `three` / `web-ifc-viewer` into separate vendor chunks.
