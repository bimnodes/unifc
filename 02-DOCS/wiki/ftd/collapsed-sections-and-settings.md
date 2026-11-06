---
author: bimnodes
branch: feat/collapsed-sections-and-settings
status: in-progress
---

# Panel lateral: secciones contraídas por defecto + Presentaciones y Ajustes

## Intent

Por defecto, todas las secciones del panel lateral deben estar contraídas (ninguna abierta). Esto da más espacio visual al visor 3D y permite al usuario explorar las secciones solo cuando las necesita. Además, añadir dos nuevas secciones: "Presentaciones" (para gestionar presentaciones/vistas guardadas) y "Ajustes" (para configuraciones generales de la app).

## Scope

**Dentro:**
- Cambiar estado inicial de `openSection` en PropertiesDock a `null` (contraído)
- Añadir sección "Presentaciones" (presentations) con icono y color
- Añadir sección "Ajustes" (settings) con icono y color
- Añadir textos traducidos (en, es, de) para las nuevas secciones
- Mostrar ComingSoonView en ambas nuevas secciones (igual que Calc, Objects, Plans)

**Fuera:**
- Cambiar la lógica del acordeón
- Implementar funcionalidad real de presentaciones o ajustes
- Cambiar estilos CSS del panel

## Checklist

- [ ] Cambiar `openSection` inicial a `null` en PropertiesDock → todas las secciones cerradas al cargar
- [ ] Añadir sección "Presentaciones" con id 'presentations' y icono svg → aparece en el panel
- [ ] Añadir sección "Ajustes" con id 'settings' y icono svg → aparece en el panel
- [ ] Añadir textos en locales/en.json: presentations.title, presentations.desc, settings.title, settings.desc
- [ ] Añadir textos en locales/es.json: presentations.title, presentations.desc, settings.title, settings.desc
- [ ] Añadir textos en locales/de.json: presentations.title, presentations.desc, settings.title, settings.desc
- [ ] Verificar en navegador: todas las secciones contraídas al cargar
- [ ] Verificar en navegador: las dos nuevas secciones aparecen en el panel

## Evidence

(Se completa durante la implementación)

## Next

Modificar PropertiesDock.tsx para cambiar el estado inicial y añadir las dos nuevas secciones.
