---
author: bimnodes
branch: wip/2026-12-11-1136
status: done
merged: 2026-12-11
---

# Concepto: botón «Comprimir» en la ventana de geometría de un Objekt (prototipo)

## Intención
Un Objekt con una geometría pesada (decenas de miles de triángulos, muchas partes, elementos dentro de otros) debe poder aligerarse con un botón, quedando en **una sola parte** y viéndose igual que antes.

## Alcance
- Botón de icono (dos flechas hacia el centro, sin texto; tooltip «Comprimir» / «Compress» / «Komprimieren») junto a Cerrar en `GeometryPanel`. Solo con geometría, sin buscador abierto y sin solo lectura.
- Resultado = candidato como un borrado: queda una sola parte, aparece una nota «Comprimido: A → B triángulos…», Restaurar lo deshace y no se asigna al Objekt hasta Guardar.
- Algoritmo (`src/anlagen/geometry/compress.ts`, puro):
  1. Une los vértices y quita triángulos repetidos.
  2. Quita lo que no se ve desde fuera: 26 direcciones, z-buffer por software (800 px); un triángulo se queda si es la superficie más cercana en algún píxel (los menores que un píxel se prueban por su centro).
  3. Aligera lo que queda con colapso de aristas por error cuádrico (`decimate.ts`), hasta que el siguiente colapso movería la superficie más de `DECIMATE_TOLERANCE` (0,15 % de la diagonal). Esquinas y bordes pesan más y no se tocan; no se pliegan triángulos; no se borran piezas por tamaño.
- Tras Guardar, la parte fundida se recuerda en la sesión (`FUSED`, por `meshId`) y no se vuelve a cortar en piezas sueltas al reabrir.
- Fuera de alcance: persistir «fundida» en el IFC (al recargar la página la forma se vuelve a dividir en piezas sueltas); medir en un objeto real el ahorro; detalles visibles solo en ángulo muy rasante o cavidades cerradas de paredes finas pueden perderse.
- Aclarado: el IFC guarda un **tipo** con `IfcRepresentationMap` (+ `IfcTriangulatedFaceSet`), sin instancias ni colocación; el visor que dibuja la forma en su origen muestra la plantilla, no una pieza emplazada.

## Dónde cambiar (traspaso)
- `src/anlagen/geometry/compress.ts` (`compressMesh`, `COMPRESS_RESOLUTION`), `src/anlagen/geometry/decimate.ts` (`decimateMesh`, `DECIMATE_TOLERANCE`).
- `src/anlagen/GeometryPanel.tsx`: `compress`, `compressed`, `FUSED`, `Edit.fused`, botón.
- `src/anlagen/texts.ts`: `geomCompress`, `geomCompressed` (de/en/es).

## Checklist
- ✅ Una caja dentro de otra se elimina, dos cajas separadas se quedan, repetidos una vez, forma vacía — test
- ✅ Esfera de 16 200 triángulos → 5 798 sin que ningún punto se aleje del radio más de 0,01 — test
- ✅ Malla plana colapsa a sus esquinas; las esquinas de una caja no se redondean — test
- ✅ Una sola parte tras comprimir y tras Guardar (misma sesión)
- ✅ `tsc -b` limpio, `oxlint` sin avisos, `node --test "src/anlagen/**/*.test.ts"`: 103 de 103 (antes de los tests nuevos de decimate) y 7 de 7 en compress, `npm run build` y `check-dist` limpios
- ☐ Probar con el objeto real del usuario en el navegador y ajustar `DECIMATE_TOLERANCE`

## Evidence
- Primeros intentos descartados: mallado por rejilla + quitar partes pequeñas rompía el elemento (esquinas redondeadas, piezas perdidas); sustituido por colapso de aristas con tolerancia.
- Exportación comprobada con `writeVorlageIfc`: 0 `IFCLOCALPLACEMENT`, `IFCMAPPEDITEM`, `IFCPRODUCTDEFINITIONSHAPE` o instancias; el tipo apunta a `#17=IFCREPRESENTATIONMAP`.
- No se probó en el navegador con el objeto real.

## Next
Probar con el objeto real y, si se quiere, persistir «fundida» en el IFC.
