---
author: bimnodes
branch: worktree-sidebar-sections
status: in_progress
---

# Nuevas secciones en el panel lateral: Conectar con y Exportar

## Intent

Extender el panel lateral (PropertiesDock) con dos nuevas secciones para mejorar las capacidades de integración y salida de datos:
- **Exportar**: para exportar datos del proyecto en varios formatos
- **Conectar con**: para conectar/sincronizar con otros servicios o plataformas

Ambas secciones se posicionan antes de "Ajustes", con Exportar encima de Conectar con.

## Scope

**Dentro:**
- Agregar sección "Exportar" con ComingSoonView (placeholder)
- Agregar sección "Conectar con" con ComingSoonView (placeholder)
- Posicionar ambas justo antes de "Ajustes" en el orden de secciones
- Crear iconos SVG para ambas secciones
- Asignar colores de acento únicos a cada sección

**Fuera:**
- Implementar funcionalidad real de exportación (futura)
- Implementar funcionalidad real de conexión con servicios (futura)
- Cambios en CSS más allá de lo necesario para las nuevas secciones

## Checklist

- [ ] Definir iconos SVG para Exportar
- [ ] Definir iconos SVG para Conectar con
- [ ] Agregar sección "Exportar" a la lista de sections en PropertiesDock
- [ ] Agregar sección "Conectar con" a la lista de sections
- [ ] Asignar colores de acento únicos a ambas secciones
- [ ] Agregar claves de traducción en locales (en.json, es.json, de.json)
- [ ] Verificar que el orden sea: ..., presentations, exportar, conectar, settings
- [ ] Testear en navegador - iconos visibles, colores correctos, secciones collapsables

## Evidence

(Será actualizado después de implementación)

## Status

⏳ En progreso
