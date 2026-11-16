---
author: bimnodes
branch: cambios/2026-11-16
status: done
merged: 2026-11-16
pr: #68
---

# Recorrido de proyecto nuevo: ajustes de pasos 2-8, Ansichten und Pläne y archivos como objetos

## Intent
Una tanda de cambios pedida iterando sobre el recorrido de «Crear proyecto» y el editor: un solo IFC sin avisos, niveles con casilla, recarga automática de modelos y planos en todos los navegadores, un archivo por planta, equipo con formulario completo, fase 0 por defecto, y en el editor: Estructura con pestañas, sección «Ansichten und Pläne», archivos vinculados como objetos.

## Scope
Dentro:
- Paso 2: nombre del IFC en el bloque, «Elegir otro IFC», sustitución silenciosa.
- Paso 5: sin márgenes del 15 %, cabecera en negrita fija, casilla por nivel (solo con IFC), un archivo por planta.
- Paso 6: Cliente / Arquitecto / Planer fijos + panel opcional; formulario de contacto por filas; Planer rellenado por defecto; el IFC guarda departamento y dirección postal.
- Paso 7: Fase 0 por defecto. Paso 8: bloque alineado arriba y hasta abajo.
- IFC y planos vinculados vuelven solos (también Safari: ArrayBuffer en IndexedDB); sugerencias de dirección en Safari.
- Editor: Estructura en dos pestañas; Ansichten und Pläne (pestañas Ansichten / Pläne); conjuntos 400 + grupos activos con una planta 2D por nivel y una 3D; archivos de planta solo en su vista de planta; Documentación sin archivos, Objekte los lista por tipo; árboles plegados / desplegados según lo activo; sin avisos «Plan anpassen» en el visor.
Fuera:
- Cajetín (Plankopf) y la pestaña Pläne: solo el hueco previsto.
- Ajustar planos desde el visor (diálogo conservado, sin acceso; sus checks e2e apagados con `ADJUST_IN_VIEWER`).
- Filtrar geometría por Kostengruppe en las vistas.

## Checklist
- [x] Tipos: `npx tsc -p tsconfig.app.json --noEmit` limpio
- [x] `npm test`: 239 pasan, 0 fallan (incluye planSets, projectFiles, journeyState, geocode, generateProjectIfc)
- [x] e2e Chromium fases 1, 2 y 3: OK
- [x] Capturas de pasos 5-8, Estructura, Ansichten, Objekte
- [x] Safari/WebKit probado por el usuario en las tandas anteriores; esta última tanda probada por el usuario en local
- [x] Revisor (tier 1): sin críticos ni altos. Corregidos: niveles con el mismo nombre (ids de vista por índice, plano por nombre y cota), reencuadre de la planta tras cargar el modelo, pestaña Ansichten y conjunto abierto al venir desde Objekte, fila DWG inactiva. Descartados: archivos de niveles omitidos quedan como documentos del proyecto (comportamiento previsto); mismo nombre de archivo en dos niveles sigue sustituyendo; robustez menor de planStore.
- [ ] PR mergeado, `main...origin/main` = `0 0`, árbol limpio

## Evidence
- tsc: sin salida. `npm test`: ℹ tests 240 / pass 240 / fail 0. `npx oxlint`: 0 errores (solo avisos previos).
- e2e `--phase 1|2|3`: `OK` las tres.
- Decisiones: todos los conjuntos de Ansichten muestran el mismo archivo de fondo del nivel (el IFC no liga geometría y Kostengruppe); corte de planta a 1,5 m sobre el suelo.

## Next
Fusionado en main el 2026-11-16 (cd45935).
