---
type: spec
title: Project setup pre-filled from the IFC's standard places (phase 3a)
description: Al abrir un IFC, el panel Project setup se rellena con los datos que el archivo ya trae
tags: [asdd, spec, project-setup, ifc]
topic: asdd
status: implemented (pending review)
branch: feature/project-setup-native-read
date: 2026-11-05
---

# Project setup — lectura nativa (fase 3a)

## Intención
Un IFC hecho por otro programa (Revit…) ya trae nombre, dirección, coordenadas… en los sitios
estándar del IFC. Hoy el panel abre vacío con esos archivos. Objetivo: que se rellene solo.
Continúa `asdd/project-setup-persistence.md`; es la primera de las fases de "campos nativos".

## Decisiones (acordadas 2026-11-05)
- Se empieza **solo leyendo**: el archivo no se modifica nunca en esta fase.
- Las **unidades de un IFC existente no se tocan jamás** (cambiarlas altera la geometría). Quedan fuera de todas las fases salvo proyectos nuevos.
- Escribir en las entidades nativas (3b, 3c) y CRS/`IfcMapConversion` (IFC4) quedan para después.

## Qué se lee
| Campo del panel | Origen en el IFC |
|---|---|
| Projektname | `IfcProject.LongName`; si el archivo no tiene `LongName`, `IfcProject.Name` |
| Projektnummer | `IfcProject.Name`, solo si hay `LongName` (patrón de Revit: Name = número, LongName = nombre) |
| Projektbeschreibung | `IfcProject.Description` |
| Gebäudename | `IfcBuilding.Name` (primer edificio) |
| Grundstücksnummer | `IfcSite.LandTitleNumber` (primer terreno) |
| Geografische Koordinaten | `IfcSite.RefLatitude` / `RefLongitude`, convertidos a grados decimales ("52.520139, 13.405000"). Solo si hay las dos |
| Straße / Hausnummer | `IfcPostalAddress.AddressLines` unidas con ", " (dirección del terreno o, si no hay, del edificio) |
| Postleitzahl / Ort | `PostalCode` + `Town` |
| Bundesland / Land | `Region` + `Country` |

## Reglas
- **Prioridad:** lo que la propia app guardó en `Pset_UniFC_ProjectSetup` manda siempre; lo nativo solo rellena lo que el conjunto no trae.
- Textos vacíos, `$` y "Nicht definiert" / "Not defined" / "Undefined" / "No definido" se ignoran en cualquier campo (Revit alemán escribe "Nicht definiert" donde no hay dato). Los nombres por defecto que significan "nadie lo rellenó" (`UniFC Project`, `Grundstück`, `Gebäude`, `Project Name`) se ignoran **solo en los nombres** (proyecto, edificio), no en direcciones ni descripciones.
- Un valor que el usuario borró a propósito no se guarda (los vacíos nunca se escriben), así que al reabrir lo vuelve a rellenar lo nativo.
- Codificación: `\X2\…\X0\`, `\X4\…\X0\` y `\X\` se decodifican; si el archivo trae UTF-8 en bruto se interpreta como tal; si no es UTF-8 válido se trata como Latin-1.
- Un archivo sin esas entidades, ilegible o ajeno se comporta como hasta ahora (panel vacío); nunca rompe la pantalla.
- Solo se leen proyectos abiertos. Un proyecto nuevo sigue empezando vacío.
- La línea base del aviso de "cambios sin guardar" incluye lo leído: abrir un archivo no genera aviso.

## Efecto en el título
Si el IFC trae nombre de proyecto, la cabecera y el nombre de la descarga pasan a usarlo (regla ya existente: *Projektname* manda sobre el nombre del archivo).

## Criterios de aceptación
- [x] Lectura de proyecto, edificio, terreno, coordenadas (también negativas) y dirección postal
- [x] El conjunto propio gana a lo nativo
- [x] Valores por defecto ignorados; archivos sin datos o ilegibles → vacío
- [x] Acentos: escapes STEP, UTF-8 en bruto y Latin-1
- [x] Leer no modifica el archivo (prueba)
- [x] `npm run build`, `npm run lint`, `npm test` pasan
- [x] Probado con IFC reales de Revit 26 (proyecto TGA de 17 MB, 0,5 s): rellena nombre, número, edificio, coordenadas y dirección

## Fuera de alcance / riesgos
- No se sabe cómo cada programa reparte `Name` y `LongName`: la regla (LongName, si no Name) es una suposición razonable, a validar con IFC reales. Si el nombre sale mal, es un cambio de una línea.
- Se leen el primer `IfcProject`, `IfcSite` e `IfcBuilding`; modelos con varios usan solo el primero.
