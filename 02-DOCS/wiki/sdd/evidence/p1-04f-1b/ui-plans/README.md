# Pruebas de interfaz con plano PDF real (S29, S11, S22) — P1-04f-1b

`node scripts/e2e/successive-saves-plans.mjs --out <carpeta>` (servidor de desarrollo, Chromium de Playwright, el PDF vectorial de `fixtures/make.mjs` como en `pdf-snap`; `pdf-snap.mjs` y su evidencia **no se modifican**). Resultado: `successive-saves-plans.json` — **S29, S11 y S22: ok**, sin errores de consola.

- **S29** (rebase con plano visible): tras el primer guardado, el archivo del plano se leyó **0 veces más**, `data-plans` cambió **0 veces** (no se redibuja ni se descarta), la «L» del PDF conserva longitud (157 px) y posición en pantalla, y la escala guardada es 0,01. Una **medición en curso** (primer punto marcado) sobrevive a un guardado; al terminarla y guardar de nuevo la escala es 0,005 y las unidades del guardado anterior siguen.
- **S11**: la colocación guardada (0,01) sobrevive a un guardado que solo cambia unidades y a otro que añade un nivel; unidades y nivel están en el archivo; el id de la referencia de plano no cambia.
- **S22**: con `close()` retrasado 2,5 s, se cambia la escala mientras se escribe; el archivo de esa escritura conserva la colocación con la que empezó (0,01) y **el cambio queda pendiente**: el guardado siguiente escribe 0,005 y las unidades.

Corrección de la propia prueba durante la ejecución (no del producto): tras pasar las unidades a cm, la distancia «2000» eran 2000 cm (20 m) → escala 0,05; se escribe 200 cm (2 m). El primer intento falló por eso y por un `boundingBox` obsoleto al abrir un panel.

**Sin demostrar:** no hay control negativo contra `main` para estos tres casos (la base no tiene el rebase); el selector de archivos es el simulador en memoria, no el de Chrome/Edge; solo Chromium (no Firefox/WebKit); S33b, S39 y S37 en navegador con dos manejadores reales siguen sin E2E (ver README principal §9.5).
