---
title: "P1-06a — Motor de reapertura verificada (solo lectura)"
status: shipped
created: 2026-11-22
author: bimnodes
branch: feat/p1-06a-open-verified
---

# P1-06a — Reapertura verificada, solo lectura

## Intent
Primera entrega de P1-06 (plan `02-DOCS/wiki/sdd/p1-06/UniFC_P1-06_Plan_Tecnico_v0.1.md` §3.1 y §5 A1–A5; spec §5.3, §5.4 y AC-04). **Autorizada por el propietario el 2026-11-22**, con la revisión del arquitecto (D-2 y D-5 aprobadas; no ampliar hacia empaquetado, interfaz ni migración física). Hoy nada abre un proyecto desde la carpeta: P1-06a es el motor que lo hace con comprobaciones y explicando cada fallo. **No tiene interfaz, no se importa desde producción y no cambia ningún archivo existente.**

## Scope
- `src/projectFolder/storage/openVerified.ts` (nuevo): `openVerified(storage: ReadOnlyStorage, options)`, construido sobre `recover()` (P1-04d-1) y el lector de blobs. Solo recibe los cinco miembros de lectura; el lector de blobs que construye rechaza escrituras aunque se le pidieran.
- Resultados:
  - **`opened`**: los bytes de la versión pedida (por defecto HEAD o una concreta por generación + id de commit), releídos ahora, con longitud y SHA-256 iguales a los del commit (comprobación hecha sobre los bytes que se entregan), la lista de versiones y el estado de la cadena.
  - **`alternative-offered`**: la versión oficial no se puede tomar; se **ofrece** la única versión anterior con cadena verificada. No se abre: abrirla es una segunda llamada deliberada. Nunca se ofrece nada si hay bifurcación o ambigüedad.
  - **`cannot-open`** con causa: `no-project`, `other-project`, `foreign-data`, `future-format`, `unreadable`, `damaged-head`, `head-unverifiable` (+ `problem`: blob/commit ausente o corrupto, demasiado grande), `ambiguous`, `blob-missing`, `blob-corrupt`, `blob-too-large`, `version-not-found`, `invalid-input`, `unsupported-storage`, `aborted`.
- **Estados de la cadena (condición D-5 del arquitecto)**: `verified` (todo el linaje hasta la generación 1 comprobado en esta llamada, con `verifyChain: true`) · `not-verified` (no se comprobó; es el valor por defecto y **no se afirma nada** de la historia, solo de los bytes de esa versión) · `broken` (se comprobó y algo del linaje no verifica, con `brokenAt`) · `unknown` (una lectura falló al comprobarlo: no se concluye nada).
- Pruebas: `openVerified.test.ts` (18): A1–A5 del plan, corte en cada frontera de un guardado (AC-04), lecturas denegadas, límite de tamaño, entradas inválidas, y que ninguna escritura llega aunque se le pase un adaptador completo.

## Non-Goals
Empaquetado, exportación e importación (P1-06b), interfaz (P1-06c), E2E y sesión manual (P1-06d), migración del formato físico, reparación, restauración (restaurar = abrir y, si la persona decide, guardar como versión **nueva**: D-2; no lo hace este motor).

## Decisiones de diseño
- Se usa el modo `head` de `recover` por defecto (barato) y el modo `chain` solo si el llamante lo pide **o** hace falta para ofrecer una alternativa. Así abrir no cuesta una verificación completa salvo que se pida.
- Los bytes se releen y se comparan siempre, también para una versión elegida a mano; «verificado» nunca se hereda de un diagnóstico anterior.
- No se declara la cadena verificada por el hecho de que HEAD lo sea.

## Verificación
- `tsc -b` 0 · `oxlint` 0 errores · `npm test` **1057 pasan, 0 fallan, 0 `todo`** · build + `check:dist` limpios; `openVerified` no aparece en el paquete de producción.
- Cero escrituras demostradas de tres maneras: la traza del simulador de archivos (ninguna frontera de escritura), el resumen del estado de la carpeta antes y después (idéntico) y un adaptador espía.

## Revisión independiente (antes de fusionar)
Un revisor de solo lectura, sin haber visto mi razonamiento, no encontró forma de obtener `opened` con bytes distintos de los del commit ni ninguna escritura, y reprodujo **3 defectos** que se corrigieron con su prueba:
1. **Abortar durante la segunda pasada** se informaba como otra causa; y una lectura abortada podía terminar en `opened`. Ahora devuelve `aborted` y nada de una lectura abortada se entrega.
2. **Un almacén que lanza una excepción** hacía rechazar la promesa. Ahora devuelve `cannot-open` con causa `unreadable` y `diagnosisComplete: false`.
3. **`maxBytes: NaN`** desactivaba el límite (toda comparación con NaN es falsa). Ahora un valor que no sea entero no negativo es `invalid-input`.
Además se endurecieron cuatro decisiones: un **formato futuro no se abre ni eligiendo una versión a mano**; varios proyectos sin decir cuál no se adivinan (`ambiguous`); la entrada de la versión abierta en la lista dice lo mismo que ella (`blob: 'ok'`); la causa se lee del mismo informe del que sale la oferta. Se reforzaron las pruebas que solo comprobaban «no está abierto» (ahora fijan estado, causa y oferta).

## Límites
- La **integridad** no es **autenticidad**: quien controle el almacenamiento y reescriba también las huellas no sería detectado (spec §5.4).
- Un commit no guarda fecha (el orden es la generación): la lista no muestra fechas.
- No se midió rendimiento con muchas versiones; el modo `chain` relee todos los blobs (límite de 50 MiB por versión, el del almacén).
- Si falla una lectura, el resultado lo dice (`unreadable`, `diagnosisComplete: false`) y no se concluye corrupción.

## Reversión
Revert del PR (archivos nuevos, sin importaciones desde el resto del código).
