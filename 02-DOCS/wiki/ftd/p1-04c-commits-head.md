---
title: "P1-04c — Commits inmutables y puntero transaccional HEAD"
status: shipped
created: 2026-11-19
author: bimnodes
branch: feat/p1-04c-commits-head
---

# P1-04c — Commits inmutables y puntero transaccional HEAD

## Intent
Tercera entrega de P1-04 (plan `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04_Plan_Tecnico_v0.1.md`): versiones del proyecto como commits inmutables y un puntero `HEAD` de dos huecos alternos, con el protocolo de seis pasos, de modo que «guardado y verificado» solo se diga tras releer y encontrar ese commit como oficial, y que ninguna lectura acepte lo que no verifica ni elija una rama cuando hay ambigüedad.

## Scope
Todo en `src/projectFolder/storage/`; **la aplicación no lo usa** (sin botones, sin indicador, sin conexión con el guardado IFC, sin recuperación operativa —P1-04d—, sin migración del manifiesto, sin limpieza). Cloudflare y el diseño no cambian.
- `commitFormat.ts` — **commit v1** y hueco de HEAD. Commit: `format`, `projectId`, `generation`, `parent`, `ifc:{hash,size}`, `appVersion`, más **`instanceId` y `clientId` definidos desde v1 y a `null`** (reservados para P1-04e). JSON canónico; la identidad es el SHA-256 de esos bytes; el primero no tiene padre y los demás exactamente uno; cualquier campo extra es un defecto. Hueco: `{format, projectId, generation, commit, checksum}` con la suma de comprobación (SHA-256 del JSON canónico de los otros cuatro campos): se valida a sí mismo.
- `commitStore.ts` — commits en `commits/<generación de 10 dígitos>-<id>/<intento de 128 bits>.json`, con el mismo diseño no destructivo que los blobs: existe cuando algún intento **verifica** (canónico, hash = id del nombre, generación = la del nombre); vacíos, corruptos, sobredimensionados o ajenos se **ignoran y se informan**, nunca se pisan, borran ni reparan. `list` encuentra cada commit **por su nombre** sin leer ningún archivo. Lecturas acotadas (16 KiB).
- `versionStore.ts` — `readHead()` y `save()`.
- `versionConformance.ts` — 8 casos (V01-V08) sobre los mismos tres destinos y los navegadores.
- Sin cambios en el contrato del adaptador (sigue en v2).

## Protocolo de guardado (seis pasos; nada oficial cambia antes del 5)
1 escribir el blob · 2 verificarlo (relectura: longitud y SHA-256) · 3 escribir el commit · 4 verificarlo (relectura: canónico, hash, campos) · 5 escribir el hueco **inactivo** de HEAD · 6 **releer HEAD con verificación completa (hueco, commit y blob, que pudo cambiar tras el paso 2) y comprobar que este commit es el oficial**. `saved` es confirmación lógica **L1** de HEAD, commit y blob, sin promesa de durabilidad física (L2); si la verificación final no es posible o el blob ya no verifica, el resultado es `unknown`, nunca `saved`.
- **Los rechazos previos (paso 0) dejan el disco intacto:** antes de escribir nada se valida la entrada (`projectId` y `appVersion` con las reglas del commit → `invalid-input`), se calcula qué commit sería (hash, generación, padre, id) y se decide si se rechaza (HEAD ambiguo, de otro proyecto o con huecos de proyectos distintos —`mixed-projects`—, commit pendiente distinto) o si no hay nada que hacer (`unchanged`). **Un fallo desde el paso 1 sí puede dejar objetos huérfanos** (un blob, un commit o archivos vacíos) aunque el HEAD oficial no cambie; no se limpian (P1-04d).
- **Resultado desconocido:** tras cualquier fallo o discrepancia desde el paso 5, `save` vuelve a leer HEAD **antes de informar**: si el commit está publicado, éxito con `recoveredAfterError`; si sigue la versión anterior, `not-saved` definitivo; si otro commit es oficial, `conflict`; si no se puede comprobar, `unknown`. Reintentar el mismo contenido no duplica nada (mismo blob, mismo commit, misma generación).
- **Sin durabilidad física:** «guardado y verificado» es confirmación lógica (L1). Tras un fallo del sistema operativo lo último puede perderse; la lectura lo ve como la versión anterior, nunca a medias (probado con `powerLoss`).
- **Cerrojos:** `bestLocks()` (Web Locks entre pestañas del mismo perfil; respaldo único en memoria) serializa los guardados de un proyecto. **No garantiza exclusión entre navegadores distintos ni entre equipos** (ni sincronizadores ni personas): ahí dos escritores pueden competir por el mismo hueco; se **detecta**, no se evita.

## `readHead()` — estados verificados
- **`none`:** no existe ningún hueco ni commit válido.
- **`official`:** el hueco válido de mayor generación, **cuyo commit existe y verifica y cuyo blob existe y verifica** (longitud y SHA-256; `verifyBlob: false` existe como opción de lectura y marca `blobVerified: false`; `save` ya **no** la usa). Incluye `pending`: commits válidos hijos del oficial que nunca se publicaron (un guardado interrumpido; no es bifurcación).
- **`unknown`**, con motivo, y **sin elegir nunca un lado**: `unreadable`, `no-valid-head`, `damaged-slot`, `slots-disagree`, `fork`, `unrelated-newer-commit`, `foreign-commit`, `newest-unverifiable` (commit o blob ausente, corrupto o demasiado grande; informa la versión anterior como dato, sin elegirla), `other-project`, `mixed-projects` (dos huecos válidos de proyectos distintos: nada se elige ni se sobrescribe), `future-format`.
- **Bifurcación por generación y padre:** otro commit válido del mismo proyecto con la **misma generación** que el oficial ⇒ `fork`; uno posterior que no desciende del oficial ⇒ `unrelated-newer-commit`. Un hueco **vacío** es lo que deja un corte; un hueco **con contenido que no es un hueco** es daño externo y **no se salta** (podría esconder una versión más nueva).

## Riesgos y límites (a revisar)
1. **Un guardado interrumpido y luego uno con contenido distinto queda bloqueado** (`pending-commit` o `head-blocked`) hasta la recuperación de P1-04d: dos commits con el mismo padre y generación no se distinguen de dos escritores en carrera sin la identidad de navegador (P1-04e). Es deliberado (más seguro que crear una rama), pero es un callejón sin salida para ese proyecto en carpeta; el guardado IFC actual sigue disponible.
2. **Un «guardado y verificado» puede quedar desmentido en una carrera entre procesos sin cerrojo común:** A verifica, luego B pisa el hueco; la siguiente lectura da `fork`. B lo sabe en su paso 6; A no hasta que vuelva a leer. Solo la identidad de navegador y un servicio podrían cerrarlo.
3. **No se verifica toda la cadena hasta el génesis** (solo el commit oficial, su blob y los commits del mismo nivel o posteriores); la verificación de la cadena completa es de P1-04d.
4. **Sin durabilidad** (L2) y **sin exclusión real entre procesos** (ver arriba).
5. **Los intentos huérfanos** (blobs, commits y vacíos) se acumulan sin limpieza automática, por diseño.
6. **`readHead` verifica el blob completo** (hasta 50 MiB): 0,1-0,3 s en las mediciones de P1-04b; `save` lo hace antes de guardar y otra vez en el paso 6 (el coste se duplica: hasta 2 × 0,1-0,3 s a 50 MiB).
7. **Archivos grandes:** el límite provisional sigue en **50 MiB** (`too-large` sin tocar el disco).

## Qué no se ha comprobado
Carpetas reales elegidas por la persona y unidades de red (D6); macOS y Safari; WebKit (OPFS no disponible en Playwright/Windows); fallos reales del sistema operativo (solo simulados).

## Non-Goals
Recuperación operativa y `repair` (P1-04d), migración del manifiesto, identidad de carpeta y navegador, interfaz, conexión con el guardado IFC actual, limpieza de huérfanos, cadena completa hasta el génesis.

## Tasks
- [x] Commit v1 y hueco de HEAD con suma de comprobación, con sus validaciones
- [x] Almacén de commits inmutable y no destructivo
- [x] `save` de seis pasos con resultado desconocido resuelto por relectura
- [x] `readHead` con estados verificados y detección de bifurcaciones
- [x] Pruebas: corte en cada frontera (primer guardado y posteriores), dos escritores (con y sin cerrojo), HEAD corrupto, commit y blob ausentes o corruptos, resultado desconocido, pérdida de energía, formato futuro, otro proyecto, permisos y E/S
- [x] Conformidad de versiones (V01-V08) en simulado, FSA/Node y navegadores
- [x] `tsc -b`, lint, `npm test`, build, E2E del recorrido y de carpeta
- [x] Revisión del PR #83: verificación final completa del blob, huecos de proyectos distintos (`mixed-projects`) y validación de `projectId`/`appVersion`
- [x] Revisión y merge por la persona responsable (PR #83, merge `e8c2db1`)

## Evidence
`02-DOCS/wiki/sdd/evidence/p1-04c-commits-head/`: `tsc`, `lint`, `test`, `build`, `e2e-journey`, `e2e-project-folder`, `e2e-storage-conformance` (todos `exit=0`) y `conformance.json`/`.md`. Reproducir: `npm test`; con `npm run dev` en marcha, `node scripts/e2e/storage-conformance.mjs --url … --out …`.

## Next step
P1-04d (recuperación de solo lectura y `repair` explícito): condiciones en el informe de entrega de este PR.
