---
type: spec
title: Panel lateral Project setup
description: Panel plegable a la izquierda del visor 3D con 11 grupos y 146 campos de información BIM del proyecto
tags: [asdd, spec, project-setup, ui, i18n]
topic: asdd
status: implemented
branch: feature/project-setup-panel
date: 2026-11-06
---

# Project setup — panel lateral

> **Escrita a posteriori (2026-11-06).** La especificación original se perdió al descartar el primer intento (pantalla completa) y no se reescribió antes de implementar. Este documento recoge lo pedido y lo construido en la PR #16; la ficha de resultados es `ftd/project-setup-panel.md`. Lo que vino después (guardado en el IFC, lectura y escritura nativas) tiene sus propias especificaciones.

## Intención
Que el usuario introduzca y consulte los datos maestros del proyecto BIM sin salir del visor 3D, en una
ventana tipo "propiedades": moderna y simple, con el mismo lenguaje visual que las tarjetas de inicio
(degradados azul/verde, superficies redondeadas), pero con fondos que se distingan.

## Qué se pidió (acordado con el propietario)
- Un menú desplegable **"Project setup" a la izquierda del visor 3D**, como una ventana de propiedades.
- **11 grupos (A–K)** con los campos de su lista BIM; el primero, *Allgemeine Projektinformationen*.
- Etiquetas y textos **alineados a la izquierda**.
- El panel aparece **siempre**: proyecto nuevo y proyecto abierto.
- Proyecto nuevo → el grupo de información general **desplegado**; proyecto abierto → **todo plegado**.
- Un proyecto nuevo empieza con **todos los campos vacíos**.
- **Todo en de/en/es**, incluido el título del panel.
- Plegar/desplegar pulsando **solo el icono** cuando está plegado; el botón de plegar puede quedarse cuando está abierto.
- Debe poder **hacer scroll** y verse todos los elementos.

## Diseño
- `ProjectSetupPanel` a la izquierda del visor. Plegado es una barra de 56 px; el icono (o la flecha, abierto) lo alterna.
- Acordeón de 11 grupos, uno abierto a la vez, cada uno con contador `rellenados/total`. El panel hace scroll; los grupos no se encogen.
- 146 campos en `src/projectSetup/fields.ts`: 111 texto, 23 área de texto, 2 fecha y 10 selección.
- Grupos (campos): `general` Allgemeine Projektinformationen (14), `location` Projektstandort (10), `participants` Projektbeteiligte (17), `bimOrganisation` BIM-Projektorganisation (16), `coordinates` Koordinatensystem und Georeferenzierung (14), `buildingStructure` Gebäude- und Modellstruktur (14), `disciplines` Fachbereiche und Leistungsumfang (10), `standards` Modellierungs- und Datenstandards (15), `cde` CDE und Dokumentenmanagement (13), `coordination` Koordination und Qualitätssicherung (11), `handover` Termine, Kosten und Übergabe (12).
- Listas de selección: Projektart, Gebäudenutzung, Projektstatus, Projektsprache, HOAI-Leistungsphase, IFC-Version, Revit-Version, Längen-/Flächen-/Volumeneinheit.
- Textos por clave: `setup.group.<id>`, `setup.field.<id>`, `setup.hint.<id>` y `setup.option.<campo>.<valor>`; los nombres alemanes son la base y se añadieron inglés y español. En pantallas estrechas (≤ 768 px) el panel flota sobre el visor.
- El visor se reajusta con un evento `resize` 260 ms después de plegar (lo que dura la transición).

## Criterios de aceptación
- [x] Panel, acordeón, plegado y scroll
- [x] Grupos A–K con sus campos y traducciones completas (mismas claves en los tres idiomas)
- [x] Proyecto nuevo → grupo general abierto; proyecto abierto → todo plegado
- [x] Cada proyecto empieza en blanco
- [x] Etiquetas y campos alineados a la izquierda
- [x] `npm run build`, lint y auditoría `/code-review medium` (ver FTD)
- [x] Comprobado en la preview por el propietario (2026-11-05)

## Evolución
- El guardado, el título de cabecera y el aviso de cambios sin guardar llegaron en `asdd/project-setup-persistence.md`, que sustituyó el `localStorage` global de esta primera versión.
- Rellenar el panel desde un IFC ajeno y escribir en los sitios estándar: `asdd/project-setup-native-read.md` y `asdd/project-setup-native-write.md`.

## Fuera de alcance
- Validación de los campos y formatos (todo es texto libre salvo fecha y listas).
- Reordenar o personalizar grupos y campos.
