---
author: Claude
branch: feat/pdf-resolucion-adaptativa
status: done
merged: 2026-11-18
pr: "#75"
created: 2026-11-18
---

# FTD — PDFs más nítidos: resolución adaptativa

## Intent

Los planos PDF se veían muy borrosos al acercar, sobre todo las hojas grandes de CAD. La causa: cada página se convertía en una imagen de **1600 px por el lado largo** sin importar el tamaño de la hoja. Una hoja de 3496×7057 pt quedaba en 793×1600 px, es decir 0,23 píxeles por punto.

Objetivo: que la imagen siga el tamaño de la hoja, sin disparar la memoria ni el tiempo de dibujado, y sin tocar nada más del plano (escala, posición, guardado, snap).

## Alcance (dentro)

- Resolución por página: `pdfRenderScale(ancho, alto)` en `src/newProject/underlay/pdfResolution.ts`. Lado largo máximo **4096 px** (lo soporta cualquier tarjeta gráfica), área máxima **12 millones de píxeles** (~48 MB) y nunca más de **4 px por punto** (una página pequeña no lo necesita).
- Caché por archivo con presupuesto de píxeles (40 millones): las hojas nítidas pesan más, así que se guardan menos de las 6 de antes si son grandes; la más reciente siempre se conserva.
- Filtrado anisotrópico (8) en la textura del plano, para que las líneas sigan legibles en vistas en perspectiva inclinadas.

## Fuera del alcance

- **Renderizado por zoom o por teselas** (volver a pintar la parte visible al acercar). Daría nitidez total, pero es bastante más complejo. Con esta FTD el detalle máximo está limitado a lo que cabe en la imagen; en acercamientos muy profundos de una hoja enorme sigue notándose suave.
- DXF/DWG: se dibujan como líneas vectoriales y no usan esta imagen en 3D.
- PDF escaneados: ganan resolución, pero no son vectoriales.

## Checklist

- [x] Una hoja CAD grande se dibuja con más del doble de detalle que antes. _Verificado: 4800_ARC pasa de 793×1600 a 2030×4096 px (2,6 veces); el texto pequeño pasa de bloques ilegibles a legible ("Hebebühne", "Schachtgrube") con el mismo zoom._
- [x] Límites de lado, área y memoria respetados para hojas pequeñas, grandes, muy anchas y cuadradas. _Verificado: `pdfResolution.test.ts` (5 tests)._
- [x] El tiempo de dibujado no empeora de forma apreciable. _Verificado en navegador con `renderPlan`: 514 vs 497 ms, 446 vs 470 ms y 307 vs 294 ms; un escaneado de 28 MB tarda ~8,6 s antes y después (lo domina decodificar la imagen)._
- [x] No se rompe nada existente. _Verificado: 279 tests, build, lint (13 avisos, los mismos de `main`) y E2E de la fase 3 del recorrido (planes, escala, reapertura) en verde._
- [x] Probado a mano en el navegador por el usuario con sus PDF. _Confirmado por el usuario antes del merge._

## Evidence

Medido el 2026-11-18 con PDF reales de CAD del usuario, Chromium de Playwright, aplicación en modo desarrollo.

| PDF (hoja) | Antes | Después | Dibujado antes → después |
|---|---|---|---|
| 4800_ARC (3496×7057 pt) | 793×1600 · 5 MB | 2030×4096 · 33 MB | 497 → 514 ms |
| Koordination -1. UG (2384×3370 pt) | 1132×1600 · 7 MB | 2898×4096 · 47 MB | 470 → 446 ms |
| A.5.20-1 H (595×842 pt) | 1132×1600 · 7 MB | 2382×3368 · 32 MB | 294 → 307 ms |
| ELT und MSR (escaneado, 28 MB) | 1132×1600 · 7 MB | 2898×4096 · 47 MB | 8606 → 8659 ms |

La memoria por página sube de 5–7 MB a 32–47 MB; por eso la caché pasa a presupuesto de píxeles. Las capturas comparativas muestran un plano real del usuario y no se han guardado en el repositorio.

## Limitaciones conocidas

- Con zoom muy profundo en hojas muy grandes el dibujo sigue siendo suave (el detalle máximo es 0,58 px/pt en una hoja de 7057 pt). La solución completa es renderizar por zoom (otra FTD).
- Cada página abierta ocupa hasta ~48 MB de memoria de imagen (más la copia en la tarjeta gráfica).

## Next

Cerrada el 2026-11-18 (PR #75): el usuario la probó con sus PDF y funciona bien. Si el zoom profundo sigue siendo un problema, abrir una FTD de renderizado por zoom.
