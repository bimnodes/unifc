---
author: bimnodes
branch: work/2026-11-27
status: done
merged: 2026-11-28
pr: #137
---

# Vorlage de la Anlagenstruktur (DIN 276 HLS) y tarjetas divididas

**Status:** ✅ Shipped (prototipo; solo con `npm run dev:p2`)
**Branch:** `work/2026-11-27`
**Author:** Claude Code
**Date:** 2026-11-27

## Intención
Poder crear, abrir y guardar una **Vorlage**: una plantilla de Anlagenstruktur con Kategorie > Untergruppe > Objekt (sin nivel Anlage), como archivo `.ifc`. Las dos tarjetas de la pantalla principal se dividen en dos mitades.

## Alcance
- Pantalla principal: «Neues Projekt» → Neues Projekt / Neue Vorlage; «Öffnen» → Bestehendes Projekt / Vorlage. Las mitades de abrir abren directamente el selector de archivos. Un `.ifc` normal o una Vorlage se reconocen por contenido. Sin fondo parpadeante (`pointer-events:none` en el brillo).
- `VorlageView` (80 % del ancho): filtro por Kategorie, desplegar/replegar todo (grises claros cuando no hacen nada), botones cuadrados Guardar y Cerrar, sin semáforos ni leyenda.
- `vorlageIfc.ts`: escritor y lector IFC4 (IfcGroup + tipos + relaciones, GUID deterministas). `vorlageTga.ts`: contenido DIN 276 KG 410, 420, 430 y Aussparungen. `vorlagen/Vorlage-Anlagenstruktur-HLS.ifc` generado con `scripts/make-vorlage-ifc.mjs`.
- Guardar sobrescribe el mismo archivo (File System Access, escritura atómica, solo si se relee igual). Sin esa API (Safari, Firefox) descarga con el mismo nombre y avisa.
- Modelo: modo `levels:'flat'`, `store` con estado en memoria por vista; todo tras la bandera del prototipo (no entra en el build de producción).

## Checklist
- ✅ Tarjetas divididas sin parpadeo (muestreo de color por fotograma)
- ✅ Vorlage nueva vacía y abierta desde archivo; guardar sobrescribe (disco simulado en Playwright)
- ✅ Ida y vuelta del IFC (6 pruebas nuevas; el archivo del repo coincide con el script; validado con web-ifc)
- ✅ `tsc -b`, oxlint, `npm run build` (check:dist rechaza el prototipo, F15 incluido)
- ✅ Suite completa en secuencial: 1263 pruebas, 1259 ok, 0 fallos, 4 omitidas
- ☐ Sobrescritura real en Chrome/Edge sin simular
- ☐ Safari: no puede sobrescribir (sin `showSaveFilePicker`); descarga con el mismo nombre y el navegador añade sufijo

## Decisiones
- Safari no tiene arreglo desde la web. Opciones propuestas: usar Chrome/Edge, o una biblioteca interna (OPFS/IndexedDB) con exportación. Sin decidir.
- Se quitaron Elektro y Gebäudeautomation de la Vorlage.

## Pendiente de verificar
- Título exacto de KG 430 y KG de Aussparungen/Durchbrüche en DIN 276:2018-12 (marcados en la cabecera de `vorlageTga.ts`).
- ¿Quitar el contador «0» de Exemplare en cada Objekt de la Vorlage?

## Próximo paso
Fusionado en main el 2026-11-28 (ccb39d4).
