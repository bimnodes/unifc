---
author: bimnodes
branch: sesion/2026-12-01_18-47
status: done
merged: 2026-12-01
pr: #144
---

# Concepto: pantallas de necesidades y elementos del Vorlage

**Status:** en curso (prototipo; solo con `npm run dev`, que activa `VITE_UNIFC_P2_ANLAGEN`)

## Intención
Tercera tarjeta «Concepto» en la pantalla principal. Abre un flujo para definir qué debe cubrir un proyecto y qué elementos del Vorlage HLS importar.

## Alcance
- **Pantalla 1 (necesidades):** una tarjeta por Kategorie, en el orden del Vorlage; selección múltiple; barra inferior con contador y «Continuar» (desactivado sin selección).
- **Pantalla 2 (elementos):** tabla de tres columnas (Categoría / Subgrupos / Objetos), cada una en caja redondeada. Los Untergruppen son marcables; si no está marcado, sus Objekte quedan bloqueados y se descartan. La página no hace scroll: las columnas rellenan el alto y hacen scroll dentro. Descripción: «Puedes cambiarlo en cualquier momento».
- **Pantalla 3:** Anlagenstruktur al 20 % (todo plegado, botones de nivel, buscador) y Projektstruktur al 80 % (Gelände > Gebäude > Ebene > Raum: se define interactivamente, Ebene con altura, Raum con número, clic en la fila pliega/despliega; los botones de nivel y «Übernehmen» van junto al título; «Übernehmen» vacía el 80 % y el botón «Projektstruktur» de la cabecera lo recupera). La estructura se guarda en el mismo IFC (`src/anlagen/spatialIfc.ts`: IFCSITE/IFCBUILDING/IFCBUILDINGSTOREY/IFCSPACE con IFCRELAGGREGATES) y se reabre desde «Konzept öffnen».
- Fuera de alcance: qué se hace con la selección (crear proyecto, exportar Vorlage…). No se ha decidido.
- Sin cambios en `vorlagen/Vorlage-Anlagenstruktur-HLS.ifc`: ya cubre las 12 Kategorien (regenerado: solo difiere el nombre en la cabecera).

## Dónde cambiar (traspaso a otro equipo)
- `src/concept/ConceptScreen.tsx`: los pasos (`'needs' | 'elements' | 'next'`) y el estado (`selected`, `picked`, `groupsOn`, `seen`). La pantalla 3 es la `VorlageView` con las Objekte elegidas (`pickedVorlage`), con «← Zurück», guardar, candado y X (pide confirmación si hay cambios sin guardar). `onContinue(picked)` ya recibe las claves de Objekte elegidas (`categoría/grupo/objeto`); App.tsx todavía no se lo pasa.
- `src/concept/ConceptElements.tsx`: las tres columnas.
- `src/concept/conceptData.ts`: lee `VORLAGE_TGA` (`src/anlagen/vorlageTga.ts`). Cambiar el Vorlage allí y regenerar el `.ifc` con `node scripts/make-vorlage-ifc.mjs`.
- `src/concept/ConceptScreen.css`: estilos de las tres pantallas.
- Textos: claves `homeKindConcept*` y `concept*` en `src/locales/{de,en,es}.json`.
- La tarjeta solo aparece si `App.tsx` pasa `onOpenConcept` (con la bandera del prototipo); `check:dist` rechaza el prototipo en producción.

## Checklist
- ✅ Tarjeta «Concepto» en la pantalla principal (de/en/es)
- ✅ Pantalla 1: selección múltiple, contador, «Continuar» desactivado sin selección
- ✅ Pantalla 2: tres columnas, Untergruppen marcables, Objekte bloqueados si el grupo está off
- ✅ Sin scroll de página en la pantalla 2 (1280×720: documento 720 = ventana, 28 px de margen sobre la barra)
- ✅ «Continuar» lleva a la pantalla 3 vacía; «← Volver» conserva la selección
- ☐ Revisión visual en móvil y en navegadores distintos de Chromium

## Evidence
- `tsc -b` + `vite build` + `check:dist`: limpio («none of 30 experimental markers»).
- `npm test`: 1304 pruebas, 1300 ok, 0 fallos, 4 omitidas (incluye 2 nuevas en `src/concept/conceptData.test.ts`).
- Playwright manual (Chromium 1280×720): doc 720 = ventana; desmarcar el primer Untergruppen bloquea sus 10 Objekte y el total baja de 245 a 235; flujo hasta la pantalla vacía y vuelta.
- `rsc risk`: tier 1 (clase default) → un revisor de contexto limpio. Halló 2 fallos reales (una Kategorie quitada y vuelta a marcar volvía vacía; el botón de cabecera decía «Volver al inicio» sin serlo) y 2 menores (ARIA, marcador en `check-dist`). Los 4 corregidos; también los textos «1 seleccionadas».
- Tras las correcciones: `tsc -b`, build y `check:dist` limpios («none of 31 experimental markers», con el marcador nuevo `concept-continue`); Playwright repetido con el mismo resultado.
- `npm test`: 1304, 1299 ok y 1 fallo en `src/projectFolder/experimental/versions.test.ts` (I-2 «Reconectar»), ajeno a este cambio; pasa 3 de 3 ejecutado solo y pasó en la ejecución completa anterior (inestable con carga). 4 omitidas.
- oxlint: sin avisos en `src/concept`; los avisos que hay son de otros ficheros ya existentes.

## Next
Fusionado en main el 2026-12-01 (30c945f).
