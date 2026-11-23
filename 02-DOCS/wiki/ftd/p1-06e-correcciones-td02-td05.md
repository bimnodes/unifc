---
title: "P1-06e — Correcciones TD-P1-06d-02 (reanudar importación interrumpida) y TD-P1-06d-05 (tamaño antes de leer)"
status: shipped
created: 2026-11-23
author: bimnodes
branch: fix/p1-06d-td02-td05
---

# P1-06e — Correcciones acotadas TD-02 y TD-05

## Intent
Entrega correctiva **autorizada exclusivamente** por el propietario ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7093896679)) tras el dictamen del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7085645011)). Solo la sección experimental de paquetes (`src/projectFolder/experimental/`) y un helper del lector ZIP. **No** se tocó D-C1, TD-01, TD-03, ADR-P1-06-04, P1-07, P2, `planStore`, límites, producción, spec maestra, PR #95, `ifcopenshell.txt` ni las evidencias históricas de P1-06d. Propuesta previa: `sdd/p1-06/UniFC_P1-06e_Propuesta_Correcciones_v0.1.md` (PR #125).

## Qué cambia
- **TD-P1-06d-02.** `packagesFlow.importGate` sustituye al gate `phase === 'connected'` de `PackagesSection.importIt`. Deja pasar al controlador solo (a) carpeta vinculada, verificada y **vacía** (`connected`, sin HEAD) o (b) el único estado recuperable: `blocked` con **exactamente** el bloqueo `head-no-valid-head` y sin HEAD. En ambos casos exige que el diálogo de carpeta **de ese clic** haya devuelto una carpeta (`picked.ok`): un diálogo cancelado o fallido no es una elección. Todo lo demás (otro motivo de `blocked`, dos bloqueos, HEAD, otra fase) sigue rechazado. La puerta no sustituye al controlador: `importPackage` vuelve a comprobar proyecto, vinculación, permiso, ausencia de HEAD, historial previo del navegador, cerrojo, y que **todos los commits de la carpeta pertenezcan al paquete**; HEAD se escribe el último. No hay lógica nueva de reanudación.
- **TD-P1-06d-05.** `packagesFlow.readPackageFile` compara `File.size` con el presupuesto operativo **antes** de `arrayBuffer()`: `maxContainerBytes(ZIP_DEFAULTS)` = 128 MiB de datos + 22 + 1024 × (30 + 46 + 2 × 200) = **134 705 174 bytes**, exactamente la primera comprobación de `readStoredZip` (helper exportado, refactor sin cambio de comportamiento). Por encima: rechazo sin leer (`container: too-large`). Tamaño no entero/negativo/no numérico: `invalid-size` sin leer. El archivo admitido se lee entero y se **verifica por completo** como siempre (`File.size` no sustituye al ZIP, a los hashes ni al manifiesto). No se sube ningún límite.

## Arnés y evidencias (`evidence/p1-06e/`; las de `p1-06d/` no se tocan)
Escenarios nuevos en `scripts/e2e/p1-06e-correcciones.mjs`, enganchados al ejecutor de P1-06d: **R01** reanudar por la interfaz (3 commits originales, HEAD el último, sin guardar antes de confirmar) · **R02** paquete distinto (otra historia del mismo proyecto): rechazado sin escribir, carpeta intacta byte a byte, luego el correcto completa · **R03** permiso perdido, diálogo cancelado, otra carpeta vacía, doble clic (sin duplicados; HEAD gen. 3) · **R04** HEAD publicado y recuperación parcial (solo inspección) · **R05** pestaña cerrada y reabierta · **R06** ranura HEAD corrupta (`head-damaged-slot`): la puerta rechaza con `not-ready` · **R07** carpeta vacía vinculada + diálogo cancelado: no importa · **P01** un byte por encima, 138,7 MiB y 300 MiB: **0 llamadas a `arrayBuffer`** (instrumentado en la página) · **P02** límite exacto (134 705 174 B) se lee una vez y lo rechaza el motor (`bad-end`), 0 B y 10 B llegan a la verificación (`too-short`) · **P03** camino feliz.

| Ejecución | Resultado |
|---|---|
| **ANTES** (código de `main`; `results-chromium-BEFORE-fix-on-old-src.json`) | F03 y F04: **FINDING** (como en P1-06d); R01, R02, R05, P01: **FAIL** por la causa esperada (la tarjeta se queda en `blocked`; `arrayBuffer` llamado 1 vez) |
| **ANTES de la corrección del gate** (`results-chromium-R07-BEFORE-gate-fix.json`) | R07: **FAIL** — con un diálogo cancelado, la importación escribió commits (defecto del gate original reproducido) |
| **DESPUÉS, Chromium 158.0.8127.18, pasada completa final** (`results-chromium-final.json`) | **21 PASS · 3 FINDING · 0 FAIL**; los 3 FINDING son C00 (D-C1), U01 (TD-01), N01 (TD-03), **no autorizados y sin cambios**. F03 y F04 pasan **por la interfaz** (antes FINDING) |
| **DESPUÉS, Edge 157.0.4341.60, escenarios afectados** (`results-msedge-affected-final.json`) | 12/12 PASS (F03, F04, R01–R07, P01–P03) |
| Aislamiento de producción (`log-isolation-final.txt`) | ok: sin sección ni marcadores en producción (con sondas de URL/almacenamiento); control positivo en desarrollo |

Conteo histórico de P1-06d (sin cambios): 9 PASS + 5 FINDING por navegador. Ahora: F03/F04 (TD-02) pasan; TD-05 se cubre con P01/P02 (en P1-06d era un hallazgo de medición, no un escenario).

Registros conservados, no pasados por PASS: `results-chromium-after-prewire-run.json` (14 escenarios, antes de enganchar los nuevos), `results-chromium-new-scenarios-first-run-R04-harness.json` (R04 FAIL por defecto **del arnés**: con una carpeta ya vinculada la segunda necesita adopción, TD-01; separado en R04/R06), `…BEFORE-first-attempt-HMR-artifact` (fallos por HMR de Vite: tras cambiar archivos, `stateOf` y la API caían en otra instancia del controlador `idle`; **no** era un defecto de producto; el «antes» válido se repitió con el servidor reiniciado), `results-chromium-after-run1.json` y `…run2.json` (tandas completas con la versión **anterior** del gate, 20 PASS + 3 FINDING; sustituidas por la pasada final porque el gate cambió), `log-chromium-after-run3-ABORTED-incomplete.txt` (tanda 3 interrumpida a propósito; no es evidencia de resultado).

## Hallazgos de la auditoría independiente (solo lectura)
1. **Auditoría 1** (código con la reanudación y el preflight): **ningún defecto de producto confirmado**. Debilidades de **aserciones del arnés** (R03 no exigía HEAD, R06 no exigía que fuese la puerta quien rechazaba, tautología en P02, "causa visible" por contar alertas): **corregidas** y repetidas.
2. **Revisión de seguridad prioritaria posterior:** el gate aceptaba `connected` aunque el diálogo del clic se hubiera cancelado (comportamiento heredado: importaba en la carpeta ya vinculada). Reproducido (R07 FAIL), **corregido dentro de TD-02** (`picked.ok` también en `connected`; causa `cancelled` con mensaje DE/EN/ES ya existente) con prueba unitaria negativa y E2E.
3. **Auditoría 2 (solo el delta del gate):** **ningún defecto confirmado**; verificó que `binding.choose` solo devuelve `ok:false` en cancelación, permiso, fallo, ocupado, obsoleto, sin proyecto o carpeta con uso previo sin manifiesto (ninguno es una primera importación legítima), y que `cancelled` se muestra en DE/EN/ES. **Riesgo residual (no corregido, sin ruta de escritura concreta):** el gate no mira `stale`; si el proyecto cambia con el diálogo abierto, el controlador y `importFlow` revalidan proyecto y vinculación. Cosmético: `busy` y `unsupported` muestran el texto de `not-ready`.

## Riesgos y deuda pendientes (no autorizados aquí)
- `PackagesSection.chooseFile` (revinculación) lee el archivo entero sin comprobar su tamaño: **mismo patrón que TD-05, fuera del alcance autorizado**; queda como deuda documentada.
- El preflight se basa en `File.size`; un objeto que mienta sobre su tamaño no evita una lectura acotada (el motor sigue rechazando por tamaño real). No se prometen ahorros de memoria generales: solo que el archivo sobredimensionado **no se lee**.
- Sin medición nueva de memoria; criterios y pruebas pendientes en `sdd/p1-06/UniFC_P1-06_Criterios_de_memoria_y_pruebas_pendientes.md` (MEM-1…MEM-7; MEM-7 queda cubierto en lo funcional por P01 y sin cifra de montón).
- La sesión manual real M-01…M-14 **sigue pendiente**; la guía M-10 se actualizó (el reintento por la interfaz ahora debe completar) sin darla por ejecutada. El E2E usa carpetas OPFS, diálogo sustituido y pestaña cerrada: no es el selector nativo, el permiso real ni un reinicio real.
- Sin cambios: TD-01, TD-03, D-C1 (C00 sigue FINDING), ADR-P1-06-04 (`recovery-partial` solo inspección, probado en V05 y R04), P1-07, P2.

## Verificación
`tsc -b` 0 · `oxlint` 17 avisos / 0 errores (los de `main`; ninguno de los archivos nuevos) · `npm test` (con `UNIFC_REQUIRE_INDEPENDENT_READERS=1`) **1164 pasan, 0 fallan** (1154 de P1-06d + 10 nuevas) · `npm run build` + `check:dist` limpio (28 marcadores) · E2E y aislamiento: tabla de arriba.
