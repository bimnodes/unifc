# P1-05b′ — evidencia: los conjuntos de propiedades conservan su GlobalId

Sobre el build de producción (`vite preview`) de la rama, escenario estándar de `scripts/e2e/save-bytes.mjs --realistic-handles` (semilla 20261119), 3 ejecuciones idénticas.

## GlobalId de los tres conjuntos y de sus relaciones, entre guardados sucesivos (8 primeros caracteres)

| Archivo | ProjectSetup (conjunto/relación) | ProjectUnits | ViewSettings |
|---|---|---|---|
| B-1 primer guardado | `2WR8Ne8W` / `3yimu9En` | `3K4x6hqw` / `1jt1q1EI` | `2_G5EQa4` / `18edgxDb` |
| B-2 sobrescritura | `2WR8Ne8W` / `3yimu9En` | `3K4x6hqw` / `1jt1q1EI` | `2_G5EQa4` / `18edgxDb` |
| B-3 «guardar como» con otro nombre | `2WR8Ne8W` / `3yimu9En` | `3K4x6hqw` / `1jt1q1EI` | `2_G5EQa4` / `18edgxDb` |

Entre B-1 y B-2 cambian las unidades y el panel, y los valores nuevos sí se escriben; los identificadores no cambian.

## Puerta F02 re-anclada (segunda vez)
- Los primeros guardados (`A-download`, `B-1`) son **idénticos** a la referencia de p1-05b (`f8343af4…`): un archivo sin conjuntos previos se escribe igual que antes.
- Los guardados posteriores (`B-2`, `B-3`) cambian por diseño: antes cada reescritura sacaba GlobalId nuevos, ahora reutiliza los existentes. Referencia nueva: `f02/manifest.json` (B-2 `19bb995f…`, B-3 `4f4929ea…`). El oráculo sigue en verde.
- Comando: `node scripts/e2e/compare-successive-f02.mjs <carpeta de save-bytes> --reference 02-DOCS/wiki/sdd/evidence/p1-05b2/f02/manifest.json`. La referencia de p1-05b y la de f-1 y el script no se tocaron.
