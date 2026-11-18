# UniFC — P0 laboratorio aislado

Este directorio **NO contiene código de producción ni una copia de `bimnodes/unifc`**. Los PoC utilizan datos ficticios y no se conectan con la cuenta Cloudflare, K: ni GitHub. Se prepararon para el informe `UniFC_P0_Informe_Ejecucion_v0.1.md`.

## Ejecutar

Necesita Python 3 con `jsonschema` y Node.js. Desde esta carpeta:

```bash
python -m unittest -v test_p0 test_contract
node reproduce_catalog_writer.mjs
python benchmark_synthetic.py
```

`p0_prototypes.py`: almacenamiento por contenido y commits, archivo documental, SQLite local y allowlist JSON sintética.

`test_p0.py`: 14 tests de mecanismos de PoC.

`contracts_v0_1.schema.json` y `test_contract.py`: contrato de dominio **propuesto** y 8 tests de validación. No es un esquema productivo cerrado.

`reproduce_catalog_writer.mjs`: transcripción de la lógica textual observada en `src/projectSetup/ifcCatalogWrite.ts`, con generador sintético de GUID. Muestra riesgo de regeneración y eliminación de relación; **no ejecuta el módulo real**.

`browser_capabilities_attempt.py`: experimento headless que falló por política de red del entorno (`ERR_BLOCKED_BY_ADMINISTRATOR`). `browser_test_blocker.txt` conserva el motivo. No implica que el navegador real del usuario tenga ese bloqueo.

`ifc_roundtrip_blocker.txt`: no fue posible instalar lector IFC independiente por ausencia de conectividad.

`benchmark_synthetic.json`: medición de SHA256 en filesystem local; **no** representa K: o Cloudflare.

## Limitaciones de seguridad y fiabilidad

- `os.replace` y `fsync` solo se probaron en el filesystem local de este laboratorio; no se extrapolan a SMB o File System Access API.
- SQLite local modela semántica transaccional, no prueba D1/Durable Objects.
- El ejemplo de sanitización es JSON, **no exportación IFC**.
- El archivador de PoC pasa bytes en memoria: el producto debe implementar streaming, backpressure, límites y reintentos.
- Los resultados no prueban compatibilidad de un build real de UniFC ni migración de IFC legado.
