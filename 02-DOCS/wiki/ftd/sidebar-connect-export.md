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

**Parte 1 - Secciones principales:**
- [x] Agregar sección "Exportar" al panel lateral
- [x] Agregar sección "Conectar con" al panel lateral
- [x] Posicionar ambas justo antes de "Ajustes"
- [x] Crear iconos SVG para ambas secciones
- [x] Asignar colores de acento únicos

**Parte 2 - Subsecciones de Exportar:**
- [x] Crear componente ExportView con 5 formatos
- [x] Implementar botones para: PDF, CSV, DWG, DXF, Paquete
- [x] Agregar iconos emoji para cada formato
- [x] Agregar estilos CSS para grid y botones
- [x] Agregar claves de traducción para descriptions

**Fuera:**
- Implementar funcionalidad real de exportación (futura)
- Implementar funcionalidad real de conexión con servicios (futura)

## Checklist

### Secciones principales
- [x] Definir iconos SVG para Exportar
- [x] Definir iconos SVG para Conectar con
- [x] Agregar ambas secciones a PropertiesDock
- [x] Asignar colores de acento únicos
- [x] Verificar orden: presentations → export → connect → settings

### Subsecciones de Exportación
- [x] Crear componente ExportView.tsx
- [x] Implementar 5 formatos: PDF, CSV, DWG, DXF, Package
- [x] Agregar iconos emoji únicos para cada formato
- [x] Agregar estilos CSS para grid 2-column
- [x] Agregar estilos para botones con hover/focus/active
- [x] Agregar claves de traducción para todas las descripciones
- [x] Traducir descripciones a 3 idiomas (en, es, de)
- [x] Integrar ExportView en sección "export"

## Evidence

### Parte 1: Secciones principales
**Commits:** dbb13ee, e67531a

**Cambios en PropertiesDock.tsx:**
- Actualizada type `SectionId` con 'export' y 'connect'
- Agregadas 2 nuevas secciones con iconos SVG y colores únicos
- Colores: Export (cyan: #06b6d4, #0891b2), Connect (teal: #14b8a6, #0d9488)
- Orden: presentations → export → connect → settings

**Traducciones agregadas en 3 idiomas:**
- `export.title`, `export.desc`, `connect.title`, `connect.desc`

### Parte 2: Subsecciones de Exportación
**Commit:** bdd0051

**Nuevos archivos:**
- `src/projectSetup/ExportView.tsx`: Componente con 5 botones de exportación

**Cambios en PropertiesDock.tsx:**
- Import de ExportView
- Sección "export" usa ExportView en lugar de ComingSoonView
- handleExport callback ready para implementación futura

**Nuevos estilos en ProjectSetupPanel.css:**
- `.ps-export`: Contenedor flex
- `.ps-export-grid`: Grid 2-column con gap de 8px
- `.ps-export-btn`: Botón con hover/focus/active effects
- `.ps-export-label`, `.ps-export-icon`: Estilos para texto e icono

**Formatos de exportación (5 opciones):**
1. PDF 📄 - Document export
2. CSV 📊 - Spreadsheet export
3. DWG 🏗️ - AutoCAD drawing
4. DXF 🎨 - AutoCAD interchange
5. Package 📦 - Complete project package

**Traducciones agregadas (15 nuevas claves):**
- `export.format.{pdf,csv,dwg,dxf,package}.desc`
- `export.format.package`: "Package" (en inglés)
- Igual en español e alemán

## Status

✅ Completado en 2 fases
✅ Secciones principales (fase 1) - merged
✅ Subsecciones de exportación (fase 2) - merged
✅ Código verificado - sin errores TypeScript
✅ Traducciones en 3 idiomas (en, es, de)
✅ Estilos responsive y accesibles
✅ Ready for testing and future implementation

### Diseño - Iteración 2
**Commit:** 02dfdfe

**Cambios en layout:**
- Grid: 2-column → single-column full-width
- Botones: vertical (icon-label) → horizontal (icon | label)
- Icon posición: bottom → left
- Icon tamaño: 20px → 24px
- Padding optimizado: 12px 8px → 12px 14px
- Transición suave: `translateX(2px)` en hover
- Alineación: `flex-start` para mejor composición

**Resultado:**
- Botones más prominentes y accesibles
- Layout moderno pero simple
- Consistente con estilos del proyecto (ps-head pattern)
- Mejor aprovechamiento del ancho disponible

## Next
Listo para que el usuario pruebe en navegador (npm run dev). La funcionalidad real de exportación está lista para ser implementada en el callback handleExport().
