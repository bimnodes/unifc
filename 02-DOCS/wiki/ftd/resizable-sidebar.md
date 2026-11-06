---
author: bimnodes
branch: main
status: in-progress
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

- [ ] Obtener ancho actual del panel → sera el mínimo
- [ ] Añadir state para almacenar panelWidth
- [ ] Implementar handleMouseDown en el borde derecho
- [ ] Implementar handleMouseMove para calcular nuevo ancho
- [ ] Implementar handleMouseUp para finalizar drag
- [ ] Aplicar límites: min y max width
- [ ] Aplicar width dinámico al panel
- [ ] Verificar en navegador: panel redimensionable al arrastrar

## Evidence

(Se completa durante la implementación)

## Next

Revisar el CSS actual para entender el ancho actual del panel y luego implementar la lógica de drag en PropertiesDock.tsx.
