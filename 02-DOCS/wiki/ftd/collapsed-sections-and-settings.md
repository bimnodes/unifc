---
author: bimnodes
branch: feat/collapsed-sections-and-settings
status: done
merged: 2026-11-06
merged_by: bimnodes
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

- [x] Cambiar `openSection` inicial a `null` en PropertiesDock → todas las secciones cerradas al cargar
- [x] Añadir sección "Presentaciones" con id 'presentations' y icono svg → aparece en el panel
- [x] Añadir sección "Ajustes" con id 'settings' y icono svg → aparece en el panel
- [x] Añadir textos en locales/en.json: presentations.title, presentations.desc, settings.title, settings.desc
- [x] Añadir textos en locales/es.json: presentations.title, presentations.desc, settings.title, settings.desc
- [x] Añadir textos en locales/de.json: presentations.title, presentations.desc, settings.title, settings.desc

## Evidence

**Commit:** c653150 — todos los cambios implementados
- `src/projectSetup/PropertiesDock.tsx`: openSection inicial a `null`, añadidas dos nuevas secciones
- `src/locales/en.json`, `es.json`, `de.json`: textos añadidos para ambas secciones

Cambios verificados:
- Type system: SectionId actualizado con `'presentations' | 'settings'`
- Tanto secciones nuevas como antiguas muestran ComingSoonView
- Colores asignados: Presentaciones #d97706 (amber), Ajustes #8b5cf6 (purple)

## Next
Fusionado en main el 2026-11-06 (06be600).
