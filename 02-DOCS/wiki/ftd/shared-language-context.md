# Shared language state (LanguageProvider)

**Status:** ✅ Shipped (pending manual check and Cloudflare deploy)
**Branch:** `fix/shared-language-context`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
`useLanguage` created its own `useState('de')` in every component, so the language picked in `HomeScreen` was not seen by `LoadingScreen` or `IFCViewer`, and was lost when returning home.

## Scope
- `LanguageProvider` (React context) mounted once in `main.tsx`; `useLanguage` now reads from it, so no component call sites change.
- Initial language: saved choice in `localStorage` (`unifc.language`) → browser language if `de`/`en`/`es` → `de`.
- `t` is memoized (`useCallback`), so its identity only changes with the language.

## Checklist
- ✅ `src/hooks/LanguageProvider.tsx` (provider, persistence, `document.lang`)
- ✅ `src/hooks/useLanguage.ts` (context + hook, throws outside provider)
- ✅ Wrap `<App />` in `main.tsx`
- ✅ `localStorage` access wrapped in try/catch
- ✅ `npm run build` passes
- ⏳ Manual check: pick Español, create project → spinner and editor in Spanish; back to home keeps Español; reload keeps it
- ⏳ Cloudflare redeploy confirmed

## Notes
- First-time visitors now get their browser language instead of always German.
- `IFCViewer` effect depends on `t`; it is now stable, so it no longer re-runs on unrelated re-renders.
