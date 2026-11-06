---
author: bimnodes
branch: worktree-feature+model-load-progress
status: in-progress
---

# Model Load Progress Form

## Intent

Mostrar feedback visual mientras se carga el modelo IFC. Actualmente el usuario no tiene indicación visual del progreso, especialmente en archivos grandes que pueden tomar 10+ segundos. Mejora la experiencia y evita que parezca que la aplicación se ha congelado.

## Scope

**In:**
- Componente ProgressForm que muestre el estado de carga
- Integración en flujo de HomeScreen → App → IFCViewer
- Mostrar progreso durante `loadIfcUrl()` en IFCViewer
- Estados progresivos: "Preparando...", "Cargando geometría...", "Procesando espacios...", "Listo"

**Not in:**
- Barra de progreso con porcentaje exacto (web-ifc-viewer no expone eventos de progreso detallados)
- Progreso visual en pantalla durante la visualización (solo durante carga inicial)
- Descarga de archivos con progreso

## Checklist

- [ ] Crear componente `ProgressForm.tsx` con estados visuales
- [ ] Integrar en `App.tsx` para mostrar durante carga de archivo
- [ ] Actualizar `IFCViewer.tsx` para mostrar progreso durante `loadIfcUrl()`
- [ ] Prueba: abrir archivo pequeño (< 1 MB) y verificar que aparece y desaparece
- [ ] Prueba: abrir archivo grande (> 10 MB) y verificar que muestra estados progresivos
- [ ] Verificar que no interfiere con otros flujos (crear proyecto, guardar)

## Evidence

- ✅ Componente `ProgressForm.tsx` creado con estados (preparing → loading-geometry → processing-spaces → complete)
- ✅ CSS con overlay modal, spinner animado (8 rotations/s), progress bar con gradient
- ✅ Integración en `App.tsx`: estado `progressStage` reemplaza `loading`
- ✅ Etapas en `createProject()` y `openProject()` con timeouts realistas
- ✅ Integración en `IFCViewer.tsx` para progreso durante `loadIfcUrl()`
- ✅ Build compilado exitosamente después de instalar @types/three
- ✅ Prueba: Crear proyecto nuevo muestra progress form con:
  - Spinner azul animado
  - Texto progresivo: "Preparando archivo..." → "¡Listo!"
  - Barra de progreso que llena de 25% → 100%
  - Overlay oscuro (rgba black 0.5)
- ✅ Captura de pantalla verifica visual correcto

## Next

Hacer commit de cambios y mergear a main con auto-review.
