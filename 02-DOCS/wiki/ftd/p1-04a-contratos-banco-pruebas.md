---
title: "P1-04a — Contratos del almacenamiento y banco de pruebas con inyección de fallos"
status: shipped
created: 2026-11-18
author: bimnodes
branch: feat/p1-04a-contratos-banco-pruebas
---

# P1-04a — Contratos del almacenamiento y banco de pruebas con inyección de fallos

## Intent
Primera entrega de P1-04 (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`): el contrato versionado que describe, sin exagerar, lo que un adaptador sobre una carpeta puede prometer, y el banco de pruebas determinista sobre el que se apoyan los blobs, commits y puntero de P1-04b..c.

## Scope
Todo en `src/projectFolder/storage/`. **Nada se usa todavía desde la aplicación**: no hay botones, ni blobs de producción, ni commits, ni HEAD, ni recuperación operativa, ni migración de manifiestos. Abrir y guardar IFC y el diseño no cambian.
- `contract.ts` — contrato v1: `read`, `exists`, `list`, `writeAtomic`, `createIfAbsent`; **sin borrar, mover ni renombrar**. Capacidades declaradas: escritura atómica **por archivo**, creación exclusiva **ninguna**, durabilidad **ninguna**, `list` no es instantánea, sin atomicidad entre archivos. Validación de rutas (sin `..`, separadores, caracteres de Windows, control, finales en punto o espacio, no NFC).
- `canonicalJson.ts` — JSON canónico (subconjunto estricto de RFC 8785): claves por unidades UTF-16, sin espacios, solo datos planos; rechaza `undefined`, `NaN`, `Infinity`, `bigint`, funciones, símbolos, `Date`, `Map`, instancias de clase, ciclos, arrays dispersos y sustitutos sueltos.
- `sha256.ts` — SHA-256 con Web Crypto, validado con los vectores oficiales (incluido el millón de «a») y contra `node:crypto` en los límites de bloque.
- `locks.ts` — `memoryLocks` (proveedor propio, **independiente** a propósito), `sharedMemoryLocks` (el respaldo único del contexto) y `webLocks` (`navigator.locks`, mismo perfil y origen). `bestLocks()` devuelve Web Locks y, si no existen, **siempre el mismo respaldo compartido**: dos consumidores independientes se excluyen entre sí (corregido en la revisión del PR #81; antes cada llamada creaba un cerrojo nuevo). Límite: no llegan a otro navegador, equipo, sincronizador ni persona.
- `fsaAdapter.ts` — el contrato sobre un manejador de carpeta (carpeta elegida u OPFS).
- `simFs.ts` — sistema de archivos simulado **determinista**: cada paso de una escritura es una **frontera numerada** (`check`, `mkdir`, `open`, `write`, `close`, `ack`) donde se puede inyectar un fallo (`crash`, `denied`, `io`), simular un corte (`forEachCrashPoint` lo repite en **cada** frontera), dejar entrar a un segundo escritor (`hook`) o simular que el sistema operativo pierde lo no sincronizado (`powerLoss`). `ack` está después de publicar: el caso del **resultado desconocido**.
- `conformance.ts` — 16 casos de conformidad, sin dependencias de Node.

## Qué se ha comprobado (y qué no)
- **Mismo contrato en tres sitios:** simulado, adaptador sobre manejadores simulados (Node) y **OPFS en Chromium 158 y Firefox 159** con **Web Locks reales** y dos pestañas sobre el mismo cerrojo (sin solapamiento). Resultado por caso en `evidence/p1-04a-contratos-banco-pruebas/conformance.md`.
- **Hallazgos que el banco hace visibles:** `createIfAbsent` **no es exclusivo** entre procesos sin cerrojo (dos escritores crean y gana el último en cerrar); un archivo nuevo existe, vacío, desde `open` hasta `close`; tras `close` el dato está publicado aunque el llamador reciba un error en `ack`; `powerLoss` revierte lo ya verificado (L1 ≠ L2).
- **WebKit 27 (Playwright, Windows): no disponible**, como en P0: OPFS falla («unknown transient reason»). Queda registrado como N/A, no como éxito.
- **No cubierto:** carpetas reales elegidas por la persona (exige un clic humano; sesión manual D6), unidades de red, macOS, Safari, fallos reales del sistema operativo (solo simulados), archivos grandes (mediciones en P1-04b).

## Non-Goals
Blobs persistentes, commits, HEAD, recuperación, migración del manifiesto, interfaz y flag (P1-04b..f).

## Tasks
- [x] Contrato v1, JSON canónico, SHA-256, cerrojos, adaptador FSA
- [x] Simulador determinista con fronteras, fallos, cortes, carreras y pérdida de energía
- [x] Batería de conformidad y script `scripts/e2e/storage-conformance.mjs` (3 motores)
- [x] `tsc -b`, lint (0 errores, 13 avisos que ya existían), `npm test`, build, E2E del recorrido y de carpeta
- [x] Corrección de la revisión: `bestLocks()` con respaldo compartido y pruebas de exclusión entre consumidores independientes
- [x] Revisión y merge por la persona responsable

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04a-contratos-banco-pruebas/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder` (todos `exit=0`), `conformance.json` y `conformance.md`. Reproducir: `node scripts/e2e/storage-conformance.mjs --url http://localhost:5173` con `npm run dev` en marcha, y `npm test`.

## Next step
P1-04b (almacén de blobs): condiciones en el informe de entrega de este PR.

## Resultado
Fusionado en `main` (PR #81, merge `6613508`); rama borrada. Siguiente entrega: P1-04b (`p1-04b-almacen-blobs.md`).
