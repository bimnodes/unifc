---
author: bimnodes
branch: sesion/2026-12-02_22-17
status: in-progress
---

# Concepto: botones de la vista del nivel en la cabecera, modo Esquema y sin «Atrás» en la pantalla final

## Intención
Seguir puliendo la vista del nivel del prototipo «Concepto» (continuación de `concepto-niveles-vista.md`): que sus controles vivan en la cabecera de la página, junto al guardado, y que el visor sea solo el lienzo con el ViewCube y el slider bien colocados. Quitar el «← Atrás» de la pantalla final porque ya no se necesita.

## Alcance
- **Cabecera:** al entrar en la vista de un nivel, la cabecera de `VorlageView` muestra, a la izquierda de guardar/candado/X: el nombre del nivel (solo el nombre), una raya vertical, los modos «3D», «Grundriss» y «Schema» y «Zurück zur Struktur». Al volver a la estructura desaparecen. Se hace con un hueco (`.vorlage-slot`) en la cabecera y un portal desde `LevelView`; `aside(readOnly, apply, headerSlot)` recibe el hueco. Si el hueco no está, los controles se pintan en una cabecera propia de respaldo (nunca desaparecen).
- **Visor:** sin cabecero. ViewCube arriba a la derecha (24 px de margen) y el `SectionSlider` debajo (separados 26 px), con 24 px de margen abajo (igual que el del cubo arriba).
- **Esquema:** tercer modo, en blanco por ahora (cámara cenital como la planta, sin cubo, slider ni «Zoom a todo»).
- **Pantalla final de Concepto:** se quita el botón «← Atrás» (la X sigue saliendo, pidiendo confirmación si hay cambios sin guardar). Las pantallas 1 y 2 conservan su «Atrás».
- Fuera de alcance: qué dibuja cada modo (habitaciones, objetos de la Vorlage, planos); el botón «Volver al inicio» del visor del proyecto (se probó a quitar y se retiró: no era el que se pedía).

## Dónde cambiar (traspaso)
- `src/anlagen/VorlageView.tsx` + `anlagen.css`: el hueco `.vorlage-slot` (`display: contents`) y el tercer argumento de `aside`.
- `src/concept/ConceptScreen.tsx`: ya no pasa `onBack`; pasa `headerSlot` al `StructurePanel`.
- `src/concept/StructurePanel.tsx`: prop `headerSlot`, entrega a `LevelView`.
- `src/concept/LevelView.tsx` / `.css`: `toolbar` (título, raya, modos, volver) por portal o respaldo; modos `'3d' | 'plan' | 'schema'`; posición de cubo y slider.

## Checklist
- ✅ Botones de la vista en la cabecera, a la izquierda del guardado; desaparecen al volver
- ✅ Nombre del nivel + raya a la izquierda de los botones; visor sin cabecero
- ✅ ViewCube arriba y slider debajo con márgenes iguales (24 px) y sin chocar
- ✅ Modo «Esquema» (en blanco, sin cubo ni slider)
- ✅ Sin «← Atrás» en la pantalla final de Concepto; la X sigue funcionando
- ☐ Probar arrastrar con el ratón (girar/desplazar) en la vista del nivel
- ☐ Contenido de cada modo (3D / Planta / Esquema): sin decidir

## Evidence
- Playwright manual (Chromium, `npm run dev`): cabecera en la vista = `Konzept, 3D, Planta, Esquema, Volver, Guardar, Candado, X`; tras volver = `Konzept, Guardar, Candado, X`; 0 botones en el panel; posiciones sin solape a 800/1024/1280/1500/1920 px; igual con un concepto abierto desde archivo; geometría a 1500 y 1100 px: margen del cubo arriba 24, margen del slider abajo 24, hueco cubo→etiqueta del slider 26; modo planta: sin cubo ni slider y con «Zoom a todo»; modo esquema: sin cubo, slider ni zoom, `aria-pressed` correcto; 0 errores de consola.
- Pantalla final sin `vorlage-back`; cabecera `Konzept + guardar + candado + X`.
- `tsc -b`, `npm run build` y `check:dist` limpios («none of 31 experimental markers»). `npm test`: 1310, 1306 ok, 0 fallos, 4 omitidas.
- oxlint: 3 avisos de `react(...)` en `LevelView.tsx` (mismo tipo que los ya existentes en el repo); ningún error.
- `rsc risk`: tier 1 → un revisor de contexto limpio. Sin fallos críticos, altos ni medios (portal, hueco `null`, respaldo exclusivo, cámara en `schema` y desmontajes, correctos). Tres menores: (1) el foco del teclado cae a `body` al abrir la vista (el ojo se desmonta) y al volver → **no corregido**, deuda anotada; (2) en Esquema no hay «Zoom a todo» para recuperarse tras alejar (se recupera pasando por Planta) → **no corregido**, deuda anotada; (3) posible desborde de la cabecera en ventanas estrechas → medido: la X queda dentro a 1024, 900 y 800 px, sin problema.

## Next
Cerrar con PR a `main` y borrar la rama. Después: decidir qué muestra cada modo de la vista del nivel y retomar la lectura de planos.
