---
author: bimnodes
branch: trabajo/nueva-sesion
status: done
merged: 2026-11-17
pr: #71
---

# Estructura editable, DWG como plano, snap y zoom a todo

## Intent
Una tanda iterada en vivo sobre el editor: añadir y eliminar niveles en Estructura (con todo lo asociado), offset de 5 cm del slider, cubo y slider solo en vistas 3D, y poder empezar un proyecto cargando un `.dwg` como se carga un PDF (dibujado como vectores, a su escala, con snap a puntos de referencia y botón «Zoom Alles»).

## Scope
Dentro:
- Estructura: botón «Añadir nivel» (nombre + cota, propone +3 m) y papelera por nivel; borrar quita el nivel, sus habitaciones, elementos y planos adjuntos; el cambio cuenta como «sin guardar» y se escribe al guardar.
- Slider de nivel y habitación: 5 cm de offset por abajo y por arriba.
- ViewCube y slider fuera de las vistas de planta (visibles en 3D).
- DWG: lectura con `@mlightcad/libredwg-web` (WASM, carga perezosa); se dibuja como plano de su nivel igual que PDF/DXF; DXF y DWG como líneas vectoriales (nítidas a cualquier zoom); escala inicial por la unidad del archivo (INSUNITS) o estimada por tamaño.
- Snap: al escalar con dos puntos, cuadradito sobre el vértice más cercano (14 px) y el clic toma ese punto.
- Botón «Zoom Alles» arriba a la derecha de las vistas de planta; aviso rojo si un plano no se puede dibujar.
Fuera:
- Borrado de la geometría huérfana del IFC al quitar un nivel (queda sin referenciar).
- Snap a puntos medios, centros o intersecciones; texto, rayados y cotas del DWG.
- Tecla `F` para centrar; recorte de elementos muy lejanos del DWG.
- Estructura editable cuando viene de un modelo vinculado o en archivos enormes.

## Checklist
- [x] Añadir/eliminar niveles (texto STEP) con tests — `ifcStructureWrite.test.ts`
- [x] UI en Estructura + guardado — compila; no probado a mano por mí
- [x] Offset 5 cm y cubo/slider en 3D — constantes y condición de render
- [x] Lectura DWG real en Node y en navegador (4 lecturas seguidas) — `dwgShapes.test.ts`
- [x] DXF/DWG vectoriales en WebGL — 1229 px oscuros en escena de prueba
- [x] Snap — función pura con tests (`snap.test.ts`); el cuadradito en pantalla lo confirma el usuario (2026-11-17)
- [x] Escala automática del DWG — `dxfShapes.test.ts` + 2 DWG reales (0,0254 y 0,001)
- [x] Usuario confirma que el DWG se ve («ahora sí se ve»); con su DWG real (AutoCAD 2013, 949 trazos, mm → escala 0,001) todo el recorrido, el plano y el cuadradito funcionan en localhost (2026-11-17)
- [x] Revisión independiente (tier 1): corregidos id máximo con bucle (fallaba en IFC grandes), análisis de borrado solo de lo necesario, un único módulo WASM, aviso solo de la vista actual, escala sugerida sin pisar la manual, cm en la estimación y cuenta de bloques anidados
- [x] e2e de `scripts/e2e/` (fases 1, 2 y 3): todos OK tras actualizar dos pruebas desfasadas — los DWG ahora son planos (no adjuntos) y el aviso del modelo vinculado desaparece al cargarlo (cambio llegado en #69); el DWG de prueba sigue siendo falso, un DWG real lo ejercitaría de verdad

## Evidence
- `npx tsc -p tsconfig.app.json --noEmit` limpio; `npm run build` OK.
- e2e `node scripts/e2e/new-project-journey.mjs --phase all`: OK.
- `npm test`: 272 pasan, 0 fallan.
- `npx oxlint`: solo avisos que ya existían.
- `rsc risk`: tier 1, un revisor; sus hallazgos 1, 2, 4, 5, 6, 7 y 8 corregidos, con tests nuevos (274 pasan).
- Pendientes que dejó el revisor, sin corregir: recorte de la sección de habitación tras recargar el modelo al borrar un nivel (3), rendimiento del snap con planos enormes (9), tinte del plano vectorial seleccionado y etiqueta «Vertical cut» sin traducir (10), y el visor que no se libera al salir del editor (ya existía).
- Licencia: la librería de DWG es GPL-3.0 y el repo no declara licencia. Decisión del usuario (2026-11-17): uso interno y privado por ahora; será comercial en el futuro, así que habrá que sustituir o relicenciar la lectura de DWG antes de distribuir (aislada en `dwgShapes.ts`).

## Next
Fusionado en main el 2026-11-17 (3ebb0e5).
