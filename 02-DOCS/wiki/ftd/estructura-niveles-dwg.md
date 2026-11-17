---
author: bimnodes
branch: trabajo/nueva-sesion
status: in-progress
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
- [x] Snap — función pura con tests (`snap.test.ts`); el cuadradito en pantalla no lo he visto yo ni el usuario lo ha confirmado explícitamente
- [x] Escala automática del DWG — `dxfShapes.test.ts` + 2 DWG reales (0,0254 y 0,001)
- [x] Usuario confirma que el DWG se ve («ahora sí se ve»)
- [ ] e2e de `scripts/e2e/` — no ejecutados; su DWG de prueba es falso y puede fallar ahora que un DWG se dibuja

## Evidence
- `npx tsc -p tsconfig.app.json --noEmit` limpio; `npm run build` OK.
- `npm test`: 272 pasan, 0 fallan.
- `npx oxlint`: solo avisos que ya existían.
- `rsc risk`: tier 1, un revisor.
- Licencia: la librería de DWG es GPL-3.0 y el repo no declara licencia; decisión pendiente del usuario.

## Next
Cerrar la rama con PR y merge a `main`; después decidir la licencia y revisar los e2e.
