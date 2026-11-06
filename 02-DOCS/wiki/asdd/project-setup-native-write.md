---
type: spec
title: Project setup written to the IFC's standard places (phases 3b/3c)
description: Al descargar, los datos del panel se escriben también en los sitios estándar del IFC, para que cualquier programa los vea
tags: [asdd, spec, project-setup, ifc]
topic: asdd
status: implemented (pending review)
branch: feature/project-setup-native-write
date: 2026-11-05
---

# Project setup — escritura nativa (fases 3b/3c)

## Intención
Hoy el panel se guarda solo en `Pset_UniFC_ProjectSetup`: otro programa abre el IFC y no ve nombre,
dirección ni coordenadas salvo que busque ese conjunto. Objetivo: escribirlos además en los sitios
estándar (los mismos que lee `asdd/project-setup-native-read.md`). El conjunto propio se sigue
escribiendo: nada se pierde y los campos sin sitio estándar siguen ahí.

## Decisiones
- **3b** = nombre, número, descripción, edificio, parcela. **3c** = coordenadas y dirección postal.
- Se escribe **al descargar**, editando el texto STEP (como el conjunto propio): lo que no se toca queda byte a byte igual.
- Solo se tocan los atributos cuyo valor **cambió** respecto a lo que el archivo ya dice (lo que lee `readNative`). Un archivo sin cambios sale idéntico.
- ~~Un campo vacío nunca borra un dato nativo~~ → sustituido: vaciar un campo **sí** lo borra (ver `asdd/project-setup-clear-and-speed.md`).
- **Unidades y geometría no se tocan jamás.** El sistema de coordenadas (`IfcMapConversion`, solo IFC4) queda fuera.
- Si algo falla al mapear, se devuelve el archivo original (el conjunto propio sigue guardando todo).

## Dónde se escribe
| Campo | Destino |
|---|---|
| Projektname | `IfcProject.LongName` si el archivo ya tiene `LongName` (estilo Revit); si no, `IfcProject.Name` |
| Projektnummer | `IfcProject.Name`, solo si hay `LongName`; sin `LongName` solo va al conjunto propio |
| Projektbeschreibung | `IfcProject.Description` |
| Gebäudename | `IfcBuilding.Name`; si `LongName` repetía el nombre (Revit), también se actualiza |
| Grundstücksnummer | `IfcSite.LandTitleNumber` |
| Geografische Koordinaten | `IfcSite.RefLatitude/RefLongitude` (grados decimales → grados/minutos/segundos/millonésimas). Solo "lat, lon" válidos (±90 / ±180); con `;` como separador se acepta la coma decimal ("52,52; 13,40") |
| Straße | `IfcPostalAddress.AddressLines` (una línea) |
| Postleitzahl / Ort | `PostalCode` + `Town` (la primera palabra con un dígito es el código postal) |
| Bundesland / Land | `Region` + `Country` (la última parte tras la coma es el país; una sola es el país) |

Dirección: se reutiliza la que el archivo ya referencia (terreno y, si no, edificio) y **solo se tocan las partes que el usuario cambió** (el resto conserva su forma, p. ej. varias líneas de calle). Si es la disposición desplazada de Revit, se reescribe entera y quedan en su sitio los huecos. Si no hay ninguna y el terreno tiene el hueco
libre (`$`), se crea una `IfcPostalAddress` nueva y se enlaza. Sin terreno no se escribe dirección.

## Criterios de aceptación
- [x] Cada campo va a su atributo y se lee igual de vuelta (ida y vuelta, también coordenadas negativas y en el ecuador)
- [x] Con `LongName`: nombre → `LongName`, número → `Name`
- [x] Dirección existente reutilizada (y ordenada); dirección nueva creada y enlazada
- [x] Sin cambios, o con vacíos → archivo idéntico; sin entidades o basura → archivo intacto
- [x] Salida ASCII, comillas y `;` seguros
- [x] `npm run build`, `npm run lint`, `npm test` pasan
- [x] Probado sobre un IFC real de Revit 26 (solo en memoria, original sin tocar)

## Fuera de alcance / riesgos
- El CRS (`IfcMapConversion`) y cualquier unidad.
- "Postleitzahl Ort" asume que el código postal es la primera palabra con dígito: códigos postales con espacio (p. ej. Reino Unido) se parten mal.
- Vaciar un campo no borra el dato nativo (decisión de arriba): al reabrir vuelve a aparecer. Un número de proyecto sin `LongName` solo va al conjunto propio.
- Archivos muy grandes (cientos de MB): la descarga recorre el texto varias veces y puede congelar la pestaña unos segundos.
- Se usan el primer `IfcProject`, `IfcSite` e `IfcBuilding`.
