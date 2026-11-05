---
type: spec
title: Project setup persistence inside the IFC
description: Guardar y leer los datos del panel Project setup dentro del propio IFC
tags: [asdd, spec, project-setup, ifc]
topic: asdd
status: implemented (pending review)
branch: feature/project-setup-persistence
date: 2026-11-05
---

# Project setup persistence — Spec (draft)

## Intención
Hoy los datos del panel viven en `localStorage`, son un único conjunto global y se borran al
crear u abrir un proyecto (límite conocido en `ftd/project-setup-panel.md`).
Objetivo: que los datos **viajen con el IFC** y cada proyecto tenga los suyos.

## Decisión (acordada 2026-11-05): opción C
El IFC es la fuente de verdad; `localStorage` solo es un **borrador** hasta que se descarga el IFC.
Se entrega en tres fases, una PR cada una.

| Fase | Entrega |
|---|---|
| 1. Guardar | Botón "Descargar IFC" que incluye los datos del panel |
| 2. Leer | Al abrir un IFC, el panel se rellena desde él; desaparece el borrado al entrar |
| 3. Campos nativos | Mapear campos con sitio propio en el IFC (nombre, descripción, dirección, unidades) |

Esta spec cubre las fases 1 y 2. La fase 3 queda anotada, sin diseño.

## Formato en el IFC
- Un `IfcPropertySet` llamado `Pset_UniFC_ProjectSetup` colgado del `IfcProject`
  mediante `IfcRelDefinesByProperties`.
- Una `IfcPropertySingleValue` por campo **con valor**: `Name` = id del campo
  (p. ej. `projectNumber`), `NominalValue` = `IfcText`. Los campos vacíos no se escriben.
- Los ids de campo son estables y en inglés (los de `fields.ts`), independientes del idioma de la interfaz.
- Los valores de listas desplegables se guardan como código (`newBuild`), no como texto traducido.
- Si el IFC ya trae un `Pset_UniFC_ProjectSetup`, se **reemplaza** entero al guardar.

## Experiencia de usuario
1. Botón **Descargar IFC** en la cabecera del visor (junto a "Volver"), traducido de/en/es.
2. Al descargar: el archivo contiene el modelo original más el conjunto de propiedades; el borrador local se marca como guardado.
3. Al abrir un IFC con ese conjunto: el panel arranca con sus valores. Sin conjunto (p. ej. un IFC de Revit): arranca vacío, como hoy.
4. Proyecto nuevo: arranca vacío (como hoy).
5. El borrador de `localStorage` ya **no se borra al entrar** en un proyecto; se sobrescribe con lo leído del IFC, o se vacía si el IFC no trae datos. Así un IFC sin datos nunca muestra los de otro proyecto.
6. El **nombre del proyecto** de la cabecera pasa a seguir al campo `projectName` cuando tiene valor (y si no, el nombre del archivo o el texto por defecto). Cierra el límite anotado.

## Diseño técnico
- web-ifc 0.0.78 ya expone `CreateIfcEntity`, `CreateIfcType`, `WriteLine(s)`, `GetMaxExpressID` y `SaveModel` (comprobado en `web-ifc-api.d.ts`). No hace falta dependencia nueva.
- `App` hoy cierra el modelo tras validarlo y el visor carga el suyo aparte. Para poder guardar, `App` conserva los **bytes originales** del IFC (generado o leído del archivo) y, al descargar, abre una instancia nueva de `IfcAPI`, añade el conjunto, llama a `SaveModel` y cierra.
- Módulo nuevo `src/projectSetup/ifcSetup.ts` con dos funciones puras sobre `IfcAPI`: `readSetup(api, modelID)` y `writeSetup(api, modelID, values)`. Ni el panel ni `fields.ts` conocen IFC.
- Lectura y escritura solo aceptan ids presentes en `SETUP_GROUPS` y valores string; cualquier otra cosa se ignora (un IFC ajeno no puede romper el formulario).
- Carga perezosa: `web-ifc` ya se importa dinámicamente; el botón no debe adelantar esa descarga hasta que se pulse.

## Fuera de alcance
- Edición de la geometría del modelo (la app sigue siendo visor).
- Mapeo a entidades nativas del IFC (fase 3).
- Guardado en servidor o cuentas.
- Conflictos entre el borrador local y el IFC (gana siempre el IFC).

## Criterios de aceptación
- [ ] Rellenar el panel, pulsar Descargar IFC y reabrir ese archivo restaura todos los valores.
- [ ] Los valores de listas se restauran correctamente al cambiar de idioma.
- [ ] Un IFC sin el conjunto abre con el panel vacío y no muestra datos de otro proyecto.
- [ ] El IFC descargado se abre sin errores en el propio visor y conserva la geometría original (mismo número de plantas en el proyecto nuevo).
- [ ] El nombre de la cabecera sigue al campo Projektname.
- [ ] Un IFC con un conjunto corrupto o con ids desconocidos no rompe la pantalla.
- [ ] Botón y mensajes de error en de/en/es.
- [ ] `npm run build` y `npm run lint` pasan; hay al menos una prueba del ciclo escribir → leer (constitución §2).

## Riesgos
- Escribir con web-ifc puede producir un IFC que otros programas rechacen. Mitigación: probar el archivo descargado en un visor externo (p. ej. BIMvision, Solibri o un viewer web) además del propio.
- Los IFC grandes pueden tardar en guardarse; mostrar el indicador de carga existente durante la descarga.

## Decisiones y desviaciones (2026-11-05)
Respuestas del propietario:
1. El título que aparece sobre "Open BIM Platform" en la cabecera es **el título del archivo**: la descarga se llama `<título>.ifc`. El título es el campo *Projektname* si tiene valor; si no, el nombre del IFC abierto (sin `.ifc`); si no, "Neues Projekt / New project / Nuevo proyecto" según el idioma.
2. No hay IFC reales de Revit disponibles: la lectura se prueba con IFC sintéticos (IFC2x3 y IFC4, con y sin `OwnerHistory`).

Desviaciones respecto al diseño inicial, tomadas al implementar:
- **Texto en vez de la API de escritura de web-ifc.** Se edita el STEP como texto (`src/projectSetup/ifcSetup.ts`): se añaden tres tipos de líneas y no se toca ningún otro byte. `SaveModel` re-serializa todo el modelo y puede alterar o perder datos; el texto es idéntico en IFC2x3 e IFC4 y se prueba sin WASM. Bytes ↔ texto con `latin1`, así que cualquier codificación desconocida sobrevive. Los textos no ASCII se escriben como `\X2\…\X0\`.
- **Sin borrador en `localStorage`.** Como el proyecto en sí no se conserva al recargar, un borrador no aporta nada y reintroduce el riesgo de mezclar datos entre proyectos. El estado vive en memoria y el IFC es la única fuente de verdad. Desaparece el aviso "Guardado ✓" (ya no se guarda automáticamente).
- **Fases 1 y 2 en una sola PR**: el ciclo escribir → leer solo se puede probar entero.
- Se añadió el script `npm test` (`node --test`, sin dependencias nuevas) para cumplir la constitución §2.

## Preguntas abiertas
Ninguna.
