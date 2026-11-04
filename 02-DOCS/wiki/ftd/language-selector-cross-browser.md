# Language selector: flags in every browser

**Status:** ✅ Shipped (pending manual check and Cloudflare deploy)
**Branch:** `fix/language-selector-cross-browser`
**Author:** Claude Code
**Date:** 2026-11-04

## Intent
The selector used emoji flags (🇩🇪 🇬🇧 🇪🇸) inside a native `<select>`. Windows has no flag emoji glyphs, so Chrome on Windows showed the letters ("de Deutsch", "es Español") while Safari on macOS showed the flags.

## Scope
- New `LanguageSelector` component with inline SVG flags (Germany, UK, Spain), used in `HomeScreen`.
- Custom listbox instead of native `<select>` (a native select cannot render images).
- Accessibility: button with `aria-haspopup="listbox"`, `role="listbox"` / `option`, `aria-activedescendant`, keyboard (arrows, Home/End, Enter/Space, Escape, Tab), click outside closes.
- Emoji flag map removed from `HomeScreen`; language state still comes from `LanguageProvider`.

## Checklist
- ✅ `LanguageSelector.tsx` + `LanguageSelector.css`
- ✅ SVG flags: DE, ES, GB (Union Jack with unique clip id per instance)
- ✅ Replace the `<select>` in `HomeScreen.tsx`
- ✅ Keyboard and outside-click handling
- ✅ `npm run build` and `oxlint` pass on changed files
- ⏳ Manual check: Chrome (Windows), Safari (macOS), mobile width: flags visible in button and list, selection persists
- ⏳ Cloudflare redeploy confirmed

## Notes
- The dropdown looks the same everywhere, but it is custom: it does not use the OS-native list (on mobile, no native picker).
- The Spanish flag omits the coat of arms on purpose (unreadable at 24 px).
