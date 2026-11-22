# P1-06d — Evidencias

Qué hay en esta carpeta y cómo se reproduce. Todo es **sintético** (ningún dato real ni privado); lo que no pudo ejecutarse aquí se dice como tal.

| Archivo | Qué es |
|---|---|
| `results-chromium.json`, `log-chromium.txt` | Escenarios E2E automáticos en el Chromium de Playwright (última ejecución, con el arnés final). |
| `results-msedge.json`, `log-msedge.txt` | Los mismos escenarios en Microsoft Edge instalado (`E2E_BROWSER_CHANNEL=msedge`). |
| `log-chromium-first-run-F04-flaky.txt`, `…-second-run-F04-fail.txt`, `…-third-run-F03-flaky.txt`, `…-fourth-run-F04-busy.txt` | Las ejecuciones anteriores de Chromium, **conservadas**. Cada una falló en F03/F04; la causa de la 1.ª (pausa fija), la 3.ª (comprobación sin sondeo) y la 4.ª (controlador `busy` sin reintento) está identificada; la de la 2.ª (`HEAD exists after the resume: false`) **no se diagnosticó en su momento** y es compatible con `busy` (hipótesis, no demostrada). Detalle en el FTD. |
| `measurements-ladder.json` (casos 1×3…30×3 y los que el motor rechazó al construir), `measurements-limits.json` (35×3, 37×3, 42×1, 44×1, 40×3r), `measurements-ceiling.json` + `log-ceiling.txt` | Mediciones de tiempo y memoria. Dos ficheros de escalera porque se lanzaron en dos tandas. |
| `interop.json`, `log-interop.txt` | Un paquete exportado por el navegador, abierto por Python `zipfile`, `Expand-Archive` y `tar` de Windows. |
| `log-isolation.txt`, `log-folder-gate-production.txt`, `log-folder-gate-experimental.txt` | Aislamiento de producción (Chromium) y puerta de la tarjeta (Chromium, Firefox, WebKit × DE/EN/ES). |
| `screens/` | Capturas de la sección de paquetes en DE/EN/ES (inicial, paquete inspeccionado, recuperación parcial, paquete dañado). |
| `GUIA-SESION-MANUAL.md` | Guía y acta (en blanco) de la sesión manual, **no ejecutada**. |

## Reproducir
```
npm run dev -- --port 4198                       # la sección de paquetes solo existe en desarrollo
node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198 --out results.json --screens screens
E2E_BROWSER_CHANNEL=msedge node scripts/e2e/p1-06d-packages.mjs --url http://localhost:4198
node scripts/e2e/p1-06d-measure.mjs --cases 1x3,8x3,16x3,30x3,40x3,44x3,49x1,51x1 --out measurements-ladder.json
node scripts/e2e/p1-06d-measure.mjs --cases 35x3,37x3,42x1,44x1,40x3r --out measurements-limits.json
node scripts/e2e/p1-06d-interop.mjs
node scripts/e2e/p1-06d-ceiling.mjs
node scripts/e2e/p1-06d-isolation.mjs --prod http://localhost:4197 --dev http://localhost:4198   # tras `npm run build` y `vite preview --port 4197`
node scripts/e2e/folder-gate.mjs --url … --expect production|experimental --browsers chromium,firefox,webkit --lang de,en,es
```

`FINDING` no hace fallar el proceso (sale con 0); `FAIL` sí (sale con 1).

Estados de un escenario: **PASS** (criterio cumplido), **FINDING** (defecto del producto reproducido y registrado; no se corrigió), **FAIL** (el escenario no cumple lo que debería: abre deuda o bloqueo), **BLOCKED** (no se pudo ejecutar aquí).
