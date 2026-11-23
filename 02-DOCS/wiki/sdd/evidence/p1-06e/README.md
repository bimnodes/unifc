# P1-06e — Evidencias (TD-P1-06d-02 y TD-P1-06d-05)

Evidencia **adicional** a `evidence/p1-06d/` (que no se toca). Todo sintético. Resumen y lectura en `ftd/p1-06e-correcciones-td02-td05.md`.

| Archivo | Qué es |
|---|---|
| `results-chromium-BEFORE-fix-on-old-src.json`, `log-…txt` | **ANTES**: escenarios F03, F04, R01, R02, R05, P01 contra el código de `main` (servidor reiniciado en limpio). F03/F04 FINDING; R01, R02, R05, P01 FAIL por la causa esperada. |
| `results-chromium-R07-BEFORE-gate-fix.json` | R07 contra el gate con la reanudación pero sin exigir `picked.ok` en `connected`: FAIL (defecto reproducido). |
| `results-chromium-final.json`, `log-chromium-final.txt` | **DESPUÉS**: pasada completa final en Chromium con el código final: 21 PASS, 3 FINDING (C00=D-C1, U01=TD-01, N01=TD-03), 0 FAIL. |
| `results-chromium-affected-after-gate-fix.json`, `log-…txt` | Escenarios afectados justo tras la corrección del gate (12/12). |
| `results-msedge-affected-final.json`, `log-msedge-affected-final.txt` | Comprobación cruzada en Microsoft Edge 157.0.4341.60: escenarios afectados 12/12. |
| `log-isolation-final.txt` | Aislamiento de producción sobre el `dist` final: ok. |
| `results-chromium-after-run1.json`, `…run2.json`, `results-chromium-after-prewire-run.json` | Ejecuciones intermedias **conservadas**, hechas con una versión anterior del gate o antes de enganchar los escenarios nuevos; no son el resultado final. |
| `results-chromium-new-scenarios-first-run-R04-harness.json` | Primera ejecución de los escenarios nuevos: R04 FAIL por defecto del **arnés** (carpeta ya vinculada exige adopción, TD-01); separado en R04/R06. |
| `…BEFORE-first-attempt-HMR-artifact.*` | Primer intento del «antes», invalidado por HMR de Vite (instancia del controlador distinta): **no** es un defecto de producto. |
| `log-chromium-after-run3-ABORTED-incomplete.txt` | Tanda interrumpida a propósito; sin resultado. |

## Reproducir
```
npm run dev -- --port 4198
node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198 --out results.json                       # todo
node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198 --only F03,F04,R01,R02,R03,R04,R05,R06,R07,P01,P02,P03
E2E_BROWSER_CHANNEL=msedge node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198 --only …
npm run build && npx vite preview --port 4197 && node scripts/e2e/p1-06d-isolation.mjs --prod http://localhost:4197 --dev http://localhost:4198
```
Tras cambiar archivos con el servidor de desarrollo abierto, **reinícialo** antes de medir (HMR deja instancias distintas del controlador).
