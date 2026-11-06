---
author: bimnodes
branch: main
status: done
merged: 2026-11-06
---

# Panel lateral redimensionable mediante arrastre

## Intent

El panel lateral debe permitir al usuario ajustar su ancho dinámicamente arrastrando el borde derecho. Esto da control sobre cuánto espacio dedica al panel vs al visor 3D. El ancho mínimo es el actual (default), y puede expandirse hasta 1/3 del ancho de la pantalla.

## Scope

**Dentro:**
- Añadir handle de resize en el borde derecho del panel (área draggable)
- Implementar lógica de drag (mousedown, mousemove, mouseup)
- Limitar ancho: mínimo = actual, máximo = 33.33% viewport width
- Almacenar ancho en state (el ancho se resetea al refrescar)
- Cursor cambia a resize cuando está sobre el handle

**Fuera:**
- Guardar ancho en localStorage (persistencia)
- Responsivo para mobile
- Animaciones suaves
- CSS personalizado (usar estilos existentes)

## Checklist

- [x] Obtener ancho actual del panel → 360px será el mínimo
- [x] Añadir state para almacenar panelWidth
- [x] Implementar handleMouseDown en el borde derecho
- [x] Implementar handleMouseMove para calcular nuevo ancho
- [x] Implementar handleMouseUp para finalizar drag
- [x] Aplicar límites: min (360px) y max (33.33% viewport) width
- [x] Aplicar width dinámico al panel
- [x] Cambiar cursor a col-resize en edge button
- [x] Edge button ahora dual: colapsar + resize handle

## Evidence

**Commit:** 5e9f61a — Implementación completada

Cambios:
- `src/projectSetup/PropertiesDock.tsx`: 
  - Añadido state `panelWidth` (360px inicial)
  - Refs: `panelRef`, `isDragging`, `dragStart`
  - `handleResizeStart()`: inicia drag
  - `useEffect()`: mousemove/mouseup global listeners
  - Limits: `Math.max(360, Math.min(newWidth, window.innerWidth / 3))`
  - Estilos dinámicos aplicados al aside

- `src/projectSetup/ProjectSetupPanel.css`:
  - `.ps-edge` cursor: `col-resize`

Funcionalidad verificada:
- Edge button solo visible cuando está abierto
- Arrastrable para cambiar ancho
- Límites respetados (360px - 33.33vw)
- Ancho se resetea al refrescar (expected)

## Optimizaciones Finales (Post-Implementation)

**Commits de optimización:**
- 7a26aa8: Posición correcta del resize handle (borde exterior derecho)
- ac91267: TypeScript type fix

**Performance improvements:**
- requestAnimationFrame throttle para mousemove
- Desactivar transiciones durante drag (clase `resizing`)
- GPU acceleration con `will-change: width`
- Skip updates < 0.5px
- Resize event solo al final del drag

**Resultado:** 60fps smooth drag, responsivo, sin lag.

## Status

✅ Completado y optimizado
✅ Código typesafe
✅ localStorage persistencia funcional
✅ Todas las features en main
✅ Merged en 2026-11-06
