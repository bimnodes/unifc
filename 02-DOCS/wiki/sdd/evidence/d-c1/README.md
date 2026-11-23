# D-C1 — Evidencias

Evidencia **adicional** a `evidence/p1-06d/` y `evidence/p1-06e/` (que no se tocan). Todo sintético. Lectura en `ftd/d-c1-identidad-de-planos.md`.

| Archivo | Qué es |
|---|---|
| `results-chromium-final.json`, `log-chromium-final.txt` | **Final.** E2E D-C1 (D00…D08) en Chromium 158: 9/9 PASS. |
| `results-msedge-final.json`, `log-msedge-final.txt` | **Final.** El mismo E2E en Microsoft Edge 157: 9/9 PASS. |
| `results-p1-06d-suite-final.json`, `log-p1-06d-suite-final.txt` | **Final.** Suite de P1-06d/P1-06e en Chromium (regresión de P1-06c): 22 PASS · 2 FINDING (TD-01, TD-03; sin cambios) · 0 FAIL. |
| `results-p1-06d-edge-subset-final.json`, `log-…txt` | **Final.** Subconjunto de esa suite en Edge: 9/9. |
| `log-final-tsc.txt`, `log-final-lint.txt`, `log-final-unit.txt`, `log-final-build-checkdist.txt`, `log-isolation-final.txt` | **Final.** Controles de la pasada final sobre el código definitivo. |
| `measurements-final.json`, `log-measure-final.txt` | **Final.** Memoria del presupuesto (plano de 8/32/64 MiB, 3 ejecuciones del de 64) y del respaldo de 200 MiB (3 ejecuciones). |
| `results-p1-06d-suite-first-run.json`, `log-…txt` | Primera pasada de la suite de P1-06d tras el cambio, **antes** de actualizar los escenarios C01 y C04 (fijaban el bloqueo por nombre): 2 FAIL esperados. Conservada; no es el resultado final. |
| `results-chromium-first-run.json`, `results-chromium-second-run.json`, `log-…txt` | Primeras ejecuciones del arnés D-C1: fallos del **arnés** o hallazgos reales corregidos después (panel que desaparece tras descargar, `File` que Chromium invalida si su archivo cambia en disco, oferta perdida con la puerta cerrada). Conservadas, clasificadas, no presentadas como PASS. |

## Reproducir
```
npm run dev -- --port 4198
node scripts/e2e/d-c1-plans.mjs --url http://localhost:4198 --out results.json            # D00…D08
E2E_BROWSER_CHANNEL=msedge node scripts/e2e/d-c1-plans.mjs --url http://localhost:4198
node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198 --out suite.json            # regresión de P1-06c
node scripts/e2e/d-c1-measure.mjs --url http://localhost:4198 --cases plan:8,plan:32,plan:64,backup:200 --repeat 3 --out m.json
npm run build && npx vite preview --port 4197 && node scripts/e2e/p1-06d-isolation.mjs --prod http://localhost:4197 --dev http://localhost:4198
```
Tras cambiar archivos con el servidor de desarrollo abierto, **reinícialo** antes de medir (HMR deja instancias distintas de los módulos).
