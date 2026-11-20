# P1-04f-4 — E2E, regresión y sesión manual: evidencias

Rama `feat/p1-04f-4-e2e-and-manual`, desde `main` @ `8ba0ecc` (P1-04f-3 fusionada y publicada). FTD: `02-DOCS/wiki/ftd/p1-04f-4-e2e-y-sesion-manual.md`. Plan: `UniFC_P1-04f_Plan_Interfaz_v0.1.md` (v0.3), §§7.1–7.4, D30, §9.
**No cambia código de producción ni `folderBinding.ts`, `migration.ts`, el almacén, los escritores IFC ni Cloudflare. Solo añade `scripts/e2e/versioned-folder.mjs` y documentación.**

> **Estado: pruebas automáticas realizadas; sesión manual (M-F1…M-F9, D30) NO realizada. P1-04f-4 NO está validada.** Guía: `GUIA-SESION-MANUAL.md`; resultados (todo «NO EJECUTADO»): `RESULTADOS-SESION-MANUAL.md`.

## Qué se ejecutó (todo contra `main` @ `8ba0ecc` + este PR)

| Prueba | Resultado | Fichero |
|---|---|---|
| `versioned-folder.mjs`, 12 escenarios × DE/EN/ES (Chromium; OPFS como carpeta, selector simulado y capa de control sobre los manejadores reales) | **36/36 PASS** | `e2e/versioned-folder-{en,de,es}.txt/.json` |
| `folder-gate.mjs` en desarrollo (tarjeta experimental): Chromium, Firefox, WebKit × DE/EN/ES | OK (F12) | `e2e/folder-gate-dev-experimental.txt` |
| `folder-gate.mjs` sobre el build de producción (`vite preview`), mismos navegadores e idiomas | OK: solo la tarjeta de P1-03, también con parámetros de URL y `localStorage`; ningún chunk experimental pedido | `e2e/folder-gate-production.txt` |
| F02/F14: `save-bytes.mjs --realistic-handles` + `compare-successive-f02.mjs` | Primer guardado **idéntico** a la referencia de f-1 (`97ccf567…`) | `regression/` |
| `tsc -b` | limpio | `regression/tsc.txt` |
| `oxlint` | 17 advertencias, **las mismas que `main`**, ninguna nueva | `regression/lint.txt` |
| `npm test` | 952 pruebas, 949 pasan, 0 fallan, 3 `todo` históricos | `regression/test.txt` |
| `npm run build` (encadena `check:dist`) y `check:dist` | `dist is clean (no harness, none of 18 experimental markers)` | `builds/` |
| `build:experimental` + `check-dist` sobre él (control positivo) | contiene `VersionedFolderCard-<hash>.js` y los marcadores; `check-dist` sale con 1 (lo esperado) | `builds/` |

No se repitieron benchmarks ni pruebas de archivos grandes.

## Escenarios de `versioned-folder.mjs`

| ID | F | Qué comprueba | Resultado |
|---|---|---|---|
| S01 | F03 F14 | Con el azar y el reloj fijados y reiniciados, la versión guardada tiene **exactamente los mismos bytes** que «Descargar IFC» del mismo estado | PASS |
| S02 | F07 | `prompt` → solo «Reconectar», nada se pide solo; «Reconectar» pide permiso **dentro del clic** (con gesto); permiso rechazado → `denied` sin volver a pedir; revocado antes de escribir → aviso de permiso, nada escrito | PASS |
| S03 | F08 F16 | Carpeta formato 1: elegir y ver el plan **no escriben nada**; confirmar el plan migra a formato 2 y permite guardar | PASS |
| S04 | F08 F19 | Copia física: exige «Adoptar» (sin escribir antes) y luego «Confirmar y continuar» (HEAD nuevo para ese vínculo); no hereda la línea base de la otra carpeta; la original no cambia | PASS |
| S05 | F09 | Versión de otro escritor → `advanced-by-other`, sin botón de guardar hasta confirmar; si HEAD se mueve tras confirmar, se rechaza y no se escribe; nada se pierde | PASS |
| S06 | F10 F20 | Acceso cortado justo tras publicar HEAD → `unknown`, nunca éxito; al comprobar, `published`, una sola versión; pide confirmar esa versión antes de otro guardado | PASS |
| S07 / S07b | F10 F20 | Acceso cortado **antes** de publicar HEAD: nunca éxito, nada publicado, la comprobación no concluye, «versión nueva» va aparte con su aviso. **Hallazgo H1** (abajo) | PASS (documenta el comportamiento actual) |
| S07c | F20 | Evidencia de H1: el controlador **sí** publica el commit interrumpido si recibe los **mismos bytes** | PASS |
| S08 | F18 F20 F22 | Pestaña cerrada de verdad a mitad de un guardado (escritura de HEAD retenida antes / después): al reabrir y verificar, el estado es el real — 0 o 1 versión publicada; nunca «guardado» sin que lo esté | PASS |
| S09 | F21 | IndexedDB inexistente: la tarjeta se bloquea (`registry-not-durable`), sin botones, nada escrito | PASS |
| S10 | F13 F22 | La tarjeta conserva estado y línea base al cambiar de sección | PASS |

## Cobertura frente a la matriz §7.1 (sin afirmar de más)

| F | Estado |
|---|---|
| F03 | Realizada (S01; integración en f-3) |
| F07, F08, F09, F10, F20 | Realizadas en navegador con capa de control (S02–S07c) |
| F12 | Realizada (puerta en Chromium/Firefox/WebKit, desarrollo y producción) |
| F13 | Realizada en navegador en DE/EN/ES (escenarios y puerta); **la lectura por una persona sigue pendiente (M-F9)** |
| F14 | Realizada (S01, `save-bytes` idéntico, suite de la tarjeta de P1-03 en `npm test`) |
| F18 | **PARCIAL:** cierre real de pestaña con escritura retenida (S08), sin disco ni navegador reales; falta M-F6 |
| F21 | **PARCIAL:** (a) realizada (S09). (b) fallo de IndexedDB a mitad de `save` solo en integración (f-3). (c) recuperación tras reabrir en S08 y `prompt` + gesto en S02, pero **sin reinicio real del navegador** (M-F3) |
| F22 | Realizada (S10 y S08) |
| F15 / F17 | Sin cambios respecto a f-2/f-3; verificación única de aislamiento repetida (`builds/`, puerta de producción) |
| M-F1…M-F9 | **NO EJECUTADO** |

## Límites declarados de la capa de control
- Los manejadores son de OPFS: mismo contrato que una carpeta del disco, pero **no** el selector de Windows, el aviso real de permiso, la revocación real ni el sistema de archivos real (OneDrive, antivirus…).
- La capa parchea los prototipos de `FileSystemDirectoryHandle/FileHandle` en el navegador de pruebas para devolver permiso `prompt`/`denied`, cortar el acceso o retener una escritura de HEAD. No toca la aplicación.
- No se probó concurrencia real entre dos navegadores/equipos (límite heredado).

## Hallazgo H1 — guardado interrumpido antes de publicar HEAD (sin salida desde la tarjeta)
**Qué pasa (S07, S07b, S07c, reproducido en navegador):** si un guardado se interrumpe después de escribir el commit y **antes** de publicar HEAD (cierre de pestaña, pérdida de acceso), queda un commit sin publicar de este navegador. La comprobación («Comprobar si se guardó») no puede concluir `not-published` mientras exista ese commit pendiente (queda «sin resolver»), así que **no se ofrece «Reintentar con los mismos datos»**; y «Guardar una versión nueva» envía otros bytes, que el controlador rechaza (`head-blocked` si era el primer guardado, `pending-commit` si no).
**Qué sí funciona:** nada se da por guardado, nada se escribe de más, y el controlador **publica el commit interrumpido si recibe los mismos bytes** (S07c). La salida existe por debajo de la tarjeta, que no la ofrece.
**Qué NO es:** un fallo de integridad ni de `folderBinding.ts`, el almacén o `migration.ts` (que se comportan según su diseño); es un hueco del protocolo de intentos de f-3 (`judgeAttempt` trata «commit pendiente propio con los mismos bytes» como `unresolved`).
**Qué no se hizo:** no se corrige aquí (el alcance de f-4 es probar y documentar). Opciones para decidir: (1) en f-3, que `judgeAttempt` dé `not-published` cuando el commit pendiente es propio y coincide en hash y tamaño, habilitando «Reintentar con los mismos datos»; (2) dejarlo documentado como limitación de la modalidad experimental. Ninguna toca controlador, almacén ni escritores.

## Otros comportamientos observados (no son fallos; quedan fijados por las pruebas)
- Una versión publicada cuya respuesta se perdió (`unknown` → `published`), una carpeta recién adoptada y una carpeta reabierta con un HEAD que este vínculo no ha visto piden **«Confirmar y continuar»** antes de guardar (§6.4 de P1-04e): conservador, por diseño.
- Tras cortar el acceso, la tarjeta queda en `denied` hasta «Reconectar».
