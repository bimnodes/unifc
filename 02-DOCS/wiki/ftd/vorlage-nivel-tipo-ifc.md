---
author: bimnodes
branch: work/2026-11-28-1926
status: done
merged: 2026-11-28
pr: #140
---

# Vorlage: nivel «IFC-Typ», estructura por Anlage y todos los tipos IFC de HLS

**Date:** 2026-11-28 · **Branch:** `work/2026-11-28-1926` · **Author:** Claude Code

## Intención
El Objekt de la Vorlage es un **tipo IFC** (`IfcPumpType`, `IfcValveType`…), no un elemento (`IfcPump`). Y el tipo IFC pasa a ser un **nivel** del árbol, con objetos concretos dentro (Nassläuferpumpe, Kugelhahn…). La estructura deja de seguir DIN 276.

## Alcance
- **Tipos**: el desplegable ofrece los 48 tipos IFC4 de distribución para Heizung, Kälte, Lüftung, Gas y Sanitär (+ MSR), agrupados (`IFC_CLASS_GROUPS`). Estados guardados con `IfcPump` migran a `IfcPumpType` (`asIfcType`).
- **Nivel nuevo** (solo la Vorlage, `levels:'flat'`): Kategorie > Untergruppe > **IFC-Typ** > Objekt. Nodo `type` con su clase; un nodo por clase y Untergruppe; no se renombra ni se duplica; el Objekt hereda la clase del padre y, al moverlo a otro tipo, la cambia.
- **PredefinedType real** por Objekt (`PREDEFINED_TYPES`, tabla IFC4 de 15 clases); fuera de tabla se escribe `.NOTDEFINED.`.
- **IFC**: el tipo se escribe como `IfcGroup` (`UniFC.Typ`) bajo la Untergruppe; los `IFC…TYPE` cuelgan de él. Se siguen leyendo los ficheros antiguos (Objekt directo bajo Untergruppe) y los estados antiguos (`withTypeLevel`).
- **Contenido** (`vorlageTga.ts`): Kategorie = tipo de Anlage (Abwasser, Wasser, Gas, Wärme, Lüftung, Klima, Kälte, Druckluft, VE-Wasser, Löschwasser, Küche/Wäscherei, MSR), Untergruppen del catálogo HLSK, sin números DIN 276 y sin nivel Distribution System. `group()` agrupa por tipo; variantes reales por nombre (`PREDEFINED`). 430 nodos.
- **Fuera**: Aussparungen y Durchbrüche, y el grupo 490 del catálogo (Gerüst, Demontage, Entsorgung: trabajo, no objetos). El árbol de proyecto de cuatro niveles no cambia.

## Checklist
- ✅ Objekt = tipo IFC, lista ampliada a 48 y agrupada — prueba: «every IFC type … survives the write and read» + `web-ifc` reconoce los 48
- ✅ Nivel IFC-Typ en el modelo (reglas, mover, duplicar, huérfanos, migración) — pruebas nuevas en `model.test.ts`
- ✅ IFC escribe/lee el nivel y el `PredefinedType`, y lee ficheros antiguos — pruebas nuevas en `vorlageIfc.test.ts`
- ✅ Vorlage HLS reescrita y regenerada; usa los 48 tipos — prueba «at least one Objekt for every IFC type»
- ✅ Interfaz: alta de tipo y de objeto con `PredefinedType`, sin renombrar/duplicar tipos — comprobado con Playwright
- ✅ `tsc -b`, `oxlint`, suite completa
- ☐ Sobrescritura real en Chrome/Edge y Safari (heredado de la FTD de la Vorlage)

## Evidence
- `npm test`: 1281 pruebas, 1277 ok, 0 fallos, 4 omitidas. `tsc -b` sin errores. `oxlint`: solo avisos que ya había.
- `node --test src/anlagen/*.test.ts`: 52 de 52.
- Playwright contra `localhost:5199`: la Vorlage HLS se abre con 20 nodos de tipo y 41 objetos en Wärmeversorgungsanlagen; una Vorlage vacía se construye a mano (Kategorie > Untergruppe > IfcPumpType > Nassläuferpumpe con `CIRCULATOR`); menú de Untergruppe `type, rename, move, duplicate, delete`, menú de tipo `family, move, delete`; desplegable de `PredefinedType` de bomba con sus 7 valores; sin errores de consola.
- `rsc risk`: tier 1, un revisor (refuter-correctness). Hallazgo corregido: `type-exists` y `type-fixed` salían sin traducir; ya tienen texto DE/EN/ES (y el de `not-allowed` menciona el árbol de la Vorlage).
- Preguntas del revisor, sin cambio: la migración `IfcPump` → `IfcPumpType` también toca estados de cuatro niveles (intencionado: la lista ya no contiene los nombres de elemento). Dos Objekte con el mismo nombre bajo el mismo tipo repiten GUID: ya ocurría antes y no se ha tocado.
- Suite en secuencial (`--test-concurrency=1`): 1277 ok, 0 fallos, 4 omitidas. En paralelo, 3 pruebas de `projectFolder/experimental/versions.test.ts` fallaron una vez por temporización y pasan solas (55 de 55); no se tocó ese código.

## Decisiones
- Los enums `PredefinedType` son los de IFC4 base (p. ej. `SpaceHeater`: solo `CONVECTOR` y `RADIATOR`) para no depender de ADD2.
- Gas no tiene tipos propios en IFC4: se modela con Pipe, Valve, FlowMeter, Burner y Boiler.
- La Kategorie MSR se queda propia (decidido con el usuario).

## Pendiente de verificar
- Los nodos de tipo llevan número (11.1.1) y desplazan los objetos a cuatro niveles (11.1.1.1): ¿quitarlo?
- El contador «0» de Exemplare en cada Objekt de la Vorlage.

## Next
Fusionado en main el 2026-11-28 (3f9b50d).
