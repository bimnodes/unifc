# Pantalla principal: «abrir un proyecto» se divide en dos

**Status:** ✅ Shipped and verified (revisado en el navegador por la persona usuaria, 2026-11-27)
**Branch:** `feat/2026-11-27`
**Author:** Claude Code
**Date:** 2026-11-27

## Intención
La tarjeta «Bestehendes Projekt öffnen» de la pantalla principal pregunta qué se quiere abrir: **un proyecto existente** (un IFC) o **la Vorlage** (plantilla). La tarjeta se divide en dos mitades en el mismo sitio, sin ventana aparte.

## Alcance
- `HomeScreen.tsx`: la tarjeta se divide **al pasar el ratón** (se cierra al sacarlo) y **al hacer clic / Enter / tocar** (se mantiene hasta Escape o un clic fuera). Mitad «Bestehendes Projekt» → selector de archivos IFC; mitad «Vorlage» → recorrido de nuevo proyecto con plantilla (`onCreateProject`).
- `HomeScreen.css`: la tarjeta dividida ocupa el mismo hueco que la sencilla (no cambia de tamaño, sin parpadeo) y solo se resalta la mitad bajo el puntero.
- Textos `openExisting*` / `openTemplate*` en `de`, `en` y `es` (en español «Proyecto existente» / «Plantilla»; en inglés «Existing project» / «Template»).

## Checklist
- ✅ Se divide al pasar el ratón y vuelve a una sola tarjeta al salir (de, en, es)
- ✅ Con teclado (Enter) se divide y se queda abierta; Escape y clic fuera la cierran
- ✅ «Bestehendes Projekt» abre el selector de archivos; «Vorlage» arranca el recorrido
- ✅ Mismo tamaño de tarjeta abierta y cerrada (medido)
- ✅ `npx tsc --noEmit` limpio; `npm test` 1254/1254
- ☐ Sin probar en pantalla táctil (usa el mismo camino que el clic)

## Decisiones
- «Vorlage» arranca el recorrido de nuevo proyecto, que es lo único con plantillas hoy; hace lo mismo que la tarjeta «Neues Projekt erstellen».
- Con ratón, el puntero siempre pasa antes por encima, así que el clic cae directamente sobre una de las mitades.

## Próximo paso
- Si «Vorlage» debe abrir un archivo de plantilla o elegir entre varias, definirlo y cambiar solo esa mitad.
