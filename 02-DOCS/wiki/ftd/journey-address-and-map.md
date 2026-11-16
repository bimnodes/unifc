---
author: bimnodes
branch: feature/journey-address-and-map
status: shipped
merged: 2026-11-16
merged_by: bimnodes
---

# «Crear proyecto»: dirección en la primera pantalla y mapa de Google Maps

## Intent
La pantalla «Lugar» (la 6) pasa a la primera página, con las casillas separadas (más profesional), y la vista previa de la derecha muestra el mapa del lugar en vez del edificio mientras se rellena esa pantalla.

## Scope
- La primera pantalla pide: nombre, y debajo «¿Dónde se construye?»: Straße + Hausnummer, Postleitzahl + Ort, Bundesland + Land, y un enlace de Google Maps (opcional). El paso «place» desaparece: el recorrido tiene 8 pasos con archivos (7 sin ellos).
- Cada pareja se une al guardar en el mismo campo de siempre del panel de datos del proyecto (`street` = «Calle 12», `postalCity` = «28001 Madrid», `stateCountry` = «Provincia, País»); la lógica está en `src/newProject/address.ts` (con tests).
- «Gemarkung / Flur / Flurstück» ya no se pide en el recorrido (sigue existiendo en el panel de datos del proyecto del editor).
- Mapa (`MapPreview.tsx`): el embed público de Google Maps (sin clave). Sin datos muestra Alemania. Según se escribe, se acerca más (calle 17, localidad 13, provincia 8, país 6) y se mueve al pausar 0,7 s. Un enlace válido de Google Maps pegado manda sobre lo escrito: se leen `!3d..!4d..` (el pin), `@lat,lng,zoom`, `q=`/`ll=`, `/place/Nombre` y `/search/texto`, y coordenadas sueltas «lat, lng».
- Los enlaces cortos (`maps.app.goo.gl`, `goo.gl/maps`) no se pueden abrir desde el navegador: avisa de pegar el enlace completo. Un texto que no es de Google Maps avisa también.
- Desde la segunda pantalla sigue el edificio 3D igual que antes.

## Checklist
- [x] Tests de `address.ts` (12) y del estado; `npx tsc -b`, lint sin errores, `npm test` (175) verdes
- [x] Medido en el navegador: el mapa sigue a la dirección y al enlace, aviso del enlace corto, resumen con la dirección unida
- [x] Guiones e2e de las fases 1, 2 y 3 actualizados (pasos nuevos, plantas bloqueadas con IFC, nombres completos) y verdes; sin ejecutar el caso del IFC gigante (`big-linked`)
- [x] `E2E_BROWSER_CHANNEL=msedge` permite ejecutar los guiones con el Edge del sistema cuando falta el navegador de Playwright

## Notas
- El mapa necesita conexión y Google recibe el lugar que se pide (solo lo escrito en esa pantalla).
- «Ubicación actual» se interpretó como el lugar que se va escribiendo; no se pide la ubicación del navegador. Sin datos, el mapa enseña Alemania.
- Quitar el modelo vinculado devuelve las 3 plantas por defecto (no las del modelo): el guion e2e `linked-only-model` esperaba 5 y se corrigió.

## Next step
Ninguno.
