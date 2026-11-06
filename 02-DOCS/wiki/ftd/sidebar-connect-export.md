---
author: bimnodes
branch: worktree-sidebar-sections
status: done
merged: 2026-11-06
merged_by: bimnodes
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

- [x] Definir iconos SVG para Exportar
- [x] Definir iconos SVG para Conectar con
- [x] Agregar sección "Exportar" a la lista de sections en PropertiesDock
- [x] Agregar sección "Conectar con" a la lista de sections
- [x] Asignar colores de acento únicos a ambas secciones
- [x] Agregar claves de traducción en locales (en.json, es.json, de.json)
- [x] Verificar que el orden sea: ..., presentations, exportar, conectar, settings
- [x] Testear en navegador - iconos visibles, colores correctos, secciones collapsables

## Evidence

**Commit:** dbb13ee — Implementación completada

Cambios realizados:
- `src/projectSetup/PropertiesDock.tsx`:
  - Actualizada la type `SectionId` para incluir 'export' y 'connect'
  - Agregada sección "export" con icon de descarga e iconos SVG personalizados
  - Agregada sección "connect" con icon de conexión e iconos SVG personalizados
  - Colores de acento: Export (cyan: #06b6d4, #0891b2), Connect (teal: #14b8a6, #0d9488)
  - Ambas usan ComingSoonView como placeholder
  - Orden verificado: presentations → export → connect → settings

- `src/locales/en.json`:
  - `export.title`: "Export"
  - `export.desc`: "Export project data in various formats."
  - `connect.title`: "Connect with"
  - `connect.desc`: "Connect and synchronize with external services."

- `src/locales/es.json`:
  - `export.title`: "Exportar"
  - `export.desc`: "Exporta datos del proyecto en varios formatos."
  - `connect.title`: "Conectar con"
  - `connect.desc`: "Conecta y sincroniza con servicios externos."

- `src/locales/de.json`:
  - `export.title`: "Exportieren"
  - `export.desc`: "Exportieren Sie Projektdaten in verschiedenen Formaten."
  - `connect.title`: "Verbindung herstellen mit"
  - `connect.desc`: "Verbinden und synchronisieren Sie mit externen Diensten."

## Status

✅ Completado
✅ Código verificado
✅ Traducciones en 3 idiomas (en, es, de)
✅ Iconos SVG definidos
✅ Listo para mergear

## Next
Fusionado en main el 2026-11-06 (e67531a).
