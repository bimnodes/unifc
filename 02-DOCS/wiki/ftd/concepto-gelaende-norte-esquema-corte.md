---
author: bimnodes
branch: rama/2026-12-03_13-45
status: done
merged: 2026-12-03
pr: #151
---

# Concepto: altura y norte verdadero del Gelände, vista de Gelände y Gebäude (3D y Esquema), Esquema en corte a escala (prototipo)

## Intención
Completar la Projektstruktur del prototipo «Concepto» con los datos de situación del Gelände (altura sobre el nivel del mar y norte verdadero), dar al Gelände su propia vista y convertir el modo «Esquema» de Gebäude y Gelände en un corte a escala del edificio.

## Alcance
- **Gelände:** `Gelände | 112,7 m üNN | ↑ N`. Cuadro de texto siempre visible (sin borde, ajustado a su contenido, como la altura de las Ebenen); unidad por idioma: `m üNN` (de), `m ASL` (en), `m s. n. m.` (es); decimales según el idioma. Se guarda en `IfcSite.RefElevation` (metros).
- **Norte verdadero:** flecha y «N» tras otro separador; al pulsar, popup con una roseta de 8 posiciones (0°–315°), campo de grados y «Zurücksetzen». Se guarda estándar en `IfcGeometricRepresentationContext.TrueNorth` (un `IfcDirection` en el plano de los planos: norte = (sen, cos) del ángulo; 0° = el norte apunta arriba). El fichero tiene un solo norte: se escribe el del primer Gelände que lo tenga y al leer se asigna al primero.
- **Vista de Gelände y de Gebäude:** el Gelände tiene el mismo botón de vista (ojo) y un contador de edificios. En ambas vistas solo hay «3D» y «Schema» (sin Grundriss); el clip de adjuntar solo abre un selector de `.ifc` (sin escalar ni punto cero) y carga el archivo en el 3D. La vista de Ebene no cambia.
- **Esquema de Gebäude y Gelände (solo en estas dos vistas):**
  - Todas las Ebenas tan anchas como la más ancha; etiqueta solo con el nombre (en Gelände, «Edificio · Ebene»).
  - Dos líneas verticales continuas, una por lado, de la Ebene más baja a la más alta; solo una línea entre Ebenas (el suelo de la de arriba es el techo de la de abajo); sin espacio entre ellas.
  - Altura a escala: 90 px por metro, de un suelo al siguiente del mismo edificio (3 m la última); las Räume ocupan de suelo a techo con el mismo margen arriba que abajo (28 px). Una Ebene nunca es menor que lo que necesitan sus Räume.
  - Contorno de las Räume en línea larga, punto, línea larga.
  - Losa de 150 mm a escala bajo cada Ebene, rayada como hormigón (diagonales: una entera y la siguiente a trozos); losa del tejado sobre la última Ebene con la última cota, alineada con las demás.
- Fuera de alcance: dibujar la orientación en el 3D, usar el `.ifc` adjunto para algo más que verlo, varios nortes por proyecto, `IfcMapConversion` (aparcado a propósito, ver backlog de CRS).

## Dónde cambiar (traspaso)
- `src/anlagen/spatialIfc.ts` (+ test): `SpatialRow.elevation` también en Gelände (`RefElevation`) y `orientation` (`TrueNorth` del contexto; reescribe el contexto existente).
- `src/concept/StructurePanel.tsx` / `.css`: campo `altitude`, `Arrow`, popup de la roseta, botón de vista y contador del Gelände, cálculo de `span`/`ceiling` de cada Ebene para el Esquema.
- `src/concept/LevelView.tsx` / `.css`: prop `kind` (`simple` = Gebäude o Gelände), `SCHEMA_PX_PER_METRE`, `SLAB_MM`, losas, contorno de Räume, marco y cota del tejado.

## Checklist
- ✅ Altura del Gelände con unidad por idioma, guardada y leída en el IFC
- ✅ Norte verdadero con roseta, guardado en `TrueNorth` y leído de vuelta
- ✅ Vista del Gelände (3D y Schema), contador de edificios
- ✅ Gebäude y Gelände sin Grundriss; adjuntar solo `.ifc`
- ✅ Esquema: ancho común, líneas laterales, una línea entre Ebenas, altura a escala, Räume suelo-techo, contorno punto-raya, losas y tejado con cota
- ✅ `tsc -b`, `npm run build` y `check:dist` limpios
- ✅ `npm test`: 1310 de 1310
- ☐ Revisión visual en navegador de los últimos cambios del Esquema (se hicieron por CSS sin captura)
- ☐ Probar la carga de un `.ifc` real desde el clip (ruta del wasm, varios archivos)
- ☐ Decidir qué ve el Esquema de un Gelände con varios edificios (hoy: una columna por altura, no por posición)

## Evidence
- `npm test`: 1310 ejecutadas, 1310 correctas, 0 fallos. El test de ida y vuelta de `spatialIfc` incluye un Gelände con 112,7 m y 30° de norte.
- `tsc -b` limpio (un error de tipos en `kind` apareció solo con `-b`, no con `--noEmit`, y se corrigió), `npm run build` y `check:dist` limpios.
- Sin comprobación en navegador de esta tanda: los ajustes visuales se hicieron a ciegas, pendiente de la revisión del autor.

## Next
Fusionado en main el 2026-12-03 (298ef70). Queda revisar a ojo el Esquema (losas, cotas, proporciones) y la carga del `.ifc` adjunto.
