# P1-05b — Writer del catálogo que preserva GlobalId: evidencias

Entrega de P1-05 (plan `../../p1-05/UniFC_P1-05_Plan_Tecnico_v0.1.md`, decisiones D-1…D-7 del propietario; spec §12 M-02, AC-02, AC-03; informe P0 D1–D3). FTD: `02-DOCS/wiki/ftd/p1-05b-writer-preservador.md`. Base: `main` @ `ced553a`.

## Qué cambia en producción
Solo los guardados en los que **cambia el catálogo**: `writeCatalog` ya no borra y recrea todos los grupos `unifc:hlsk` con GlobalId nuevos. Conserva los que siguen elegidos, retira (no borra) los que algo ajeno referencia, reescribe las relaciones internas en su sitio, escribe el `catalogNodeId` en la `Description` y es idempotente. **Un guardado sin cambio de catálogo no cambia ni un byte.**

## Verificación

| Comprobación | Resultado |
|---|---|
| `tsc -b` | exit 0 |
| `oxlint` | 17 avisos y 0 errores (los de `main`; ninguno en los ficheros tocados) |
| `npm test` | 1026 pruebas, **1026 pasan, 0 fallan, 0 `todo`** (los 3 `todo` de P1-05 pasan a pruebas reales) |
| `npm run build` y `check:dist` | `dist is clean (no harness, none of 18 experimental markers)` |
| `new-project-journey.mjs --phase all` EN/DE/ES | OK en los tres idiomas |
| `successive-saves.mjs` (EN, 32 casos con el editor real) | 32/32 |
| `versioned-folder.mjs` (EN, 17 escenarios) | 17/17 (incluye S01: la versión guardada y «Descargar IFC» dan los mismos bytes) |

Servidores propios (puertos 4198, 4199 y 5199), verificados por la ruta del proceso de cada uno y detenidos al terminar.

### Equivalencia con `main` de los guardados sin cambio de catálogo
- **Unitaria (F01):** los 16 casos de `composeIfc.test.ts` sin catálogo dan **exactamente los mismos bytes** que la cadena original congelada (byte a byte, no solo por hash). La cadena original conserva sus hashes dorados (33 casos) usando una copia congelada del writer anterior (`ifcCatalogWriteLegacyFixture.ts`). Vaciar el catálogo da los mismos bytes que antes (`ef01cf25…8849`).
- **E2E:** `save-bytes.mjs --realistic-handles --skip-catalog-edit` (opción nueva, aditiva) contra un build de producción de `main` (`ced553a`) y otro de esta rama: **los cuatro archivos y los diez estados de pantalla son idénticos**, y `main` contra sí mismo también (control de reproducibilidad).

| Archivo | SHA-256 (idéntico en `main` y en la rama) |
|---|---|
| `A-download.ifc` y `B-1-first-save.ifc` | `695a6b20189cbc8f873c845f3ee00628b778e0865c9f80962ee313312dda880f` |
| `B-2-overwrite.ifc` | `76a92669c24674cb31c55a118e664ecfd0fc0a4045c4edad2ba26404b0f5bd0e` |
| `B-3-save-as-renamed.ifc` | `0952e75fe5f1feb62207b15f3ffd355b40b26d6a7bbdcf230203b0c02df76e55` |

### El escenario estándar de F02 cambia **por diseño**
El escenario estándar de `save-bytes.mjs` incluye un cambio de catálogo (marca el nodo 470 en Estructura), así que su primer guardado ejercita el writer nuevo y **ya no coincide con la referencia de f-1** (`97ccf567…2442`, que se conserva intacta en `p1-04f-1/f02`). Es el efecto de D-7 («cambia el comportamiento de “Guardar IFC” cuando cambia el catálogo»). Qué se comprobó:
- El oráculo de `compare-successive-f02.mjs` sigue en verde: 99 líneas de catálogo y 122 entidades `IFCGROUP` en los tres archivos, y se conservan unidades, vistas, planta nueva y nombre de proyecto.
- Nueva referencia **posterior a P1-05b** (`f02/manifest.json` de esta carpeta), producida y comprobada en producción (`vite preview` del build de la rama) en **3 ejecuciones idénticas**:

| Archivo | SHA-256 | Bytes |
|---|---|---|
| `A-download.ifc` y `B-1-first-save.ifc` | `f8343af40892554690a83b3f2184426791d2c42fd14771c024946a28c4c327e2` | 23470 |
| `B-2-overwrite.ifc` | `3d2af52ebbea8a8e9c5091cca87be9520987a497ca3258d500a69a1d093423dd` | 23632 |
| `B-3-save-as-renamed.ifc` | `1423fe525d25bec654ce59c1c74b397caebe3fa4eb649450b2b7936133baff78` | 23539 |

Comando: `node scripts/e2e/compare-successive-f02.mjs <carpeta de una ejecución de save-bytes> --reference 02-DOCS/wiki/sdd/evidence/p1-05b/f02/manifest.json` (el mensaje del script dice «f-1 reference» aunque se le pase otra referencia). La referencia de f-1 y su script **no se han modificado**; ejecutado con la referencia por defecto, el script informa de que el primer guardado difiere, y es lo esperado desde esta entrega.

## Defectos del informe P0 (D1–D3), con control
Cada prueba tiene su control con la copia congelada del writer anterior, que **reproduce el defecto** (así se demuestra que la prueba lo detecta): D1 regenera los 17 grupos y las 10 relaciones; D2 borra en silencio la relación ajena; D3 deja una referencia colgante. Con el writer nuevo, el mismo archivo conserva todos los GlobalId, la relación ajena sigue y no queda ninguna referencia colgante (el grupo referenciado desde fuera se **retira** con `ObjectType = unifc:hlsk:retired`, conserva su GlobalId y su lugar, y se reactiva al volver a elegirlo).

## Revisión independiente (antes de fusionar)
Un revisor con ojos nuevos (solo lectura) buscó fallos de correctitud en el writer y reprodujo **4 defectos reales**, todos corregidos con su prueba de regresión (ejecutados con `node` antes y después):
1. **Numeración con formatos no estándar:** el máximo de números STEP se calculaba con `^#n=`; con entidades con espacios (`#5 = IFC… (`), sangradas o varias en una línea daba 0 y los grupos nuevos repetían números. Ahora se toma cualquier `#n =`.
2. **Comentarios `/* */`:** un apóstrofo dentro de un comentario volteaba el estado de «cadena» del escáner de referencias y el grupo referenciado se eliminaba dejando un `#n` colgante. El escáner salta ahora los comentarios.
3. **`DATA;` dentro de una cadena de la cabecera:** `indexOf('DATA;')` arrancaba el escáner dentro de la cadena. Ahora la sección DATA se localiza con el mismo análisis de cadenas y comentarios.
4. **Duplicado referenciado de un nodo que deja de estar elegido:** quedaba activo (el lector seguía contando el nodo) y la segunda escritura no era idempotente. Ahora se **retira** como el canónico, y las relaciones de un padre ya retirado se dejan como están, de modo que la segunda escritura es un no-op.

Tras las correcciones se repitieron todas las puertas (tsc, lint, 1026 pruebas, build, `check:dist`) y las E2E sobre el SHA final: escenario estándar ×3 con la referencia posterior a P1-05b, escenario sin cambio de catálogo ×2 con los hashes de `main` (los de la tabla de arriba), recorrido EN/DE/ES y guardados sucesivos.

## Qué no hace / límites
- `catalogIfc.ts` (generador de proyectos nuevos) **no cambia**: un proyecto nuevo sigue escribiendo la ruta antigua en `Description` hasta el primer cambio de catálogo (cambiarlo alteraría los bytes de un proyecto nuevo y la referencia F02).
- El informe del writer (`CatalogWriteReport`: retirados, reactivados, ambiguos) existe pero **aún no se muestra** al usuario: es P1-05d. El backup previo (D-5) es P1-05c.
- Los números STEP no se reutilizan **dentro de una escritura**; entre guardados separados un número liberado al final del archivo puede volver a usarse (no hay estado que lo impida).
- No se midió el rendimiento con archivos grandes (no se ejecutan benchmarks); la comprobación de referencias externas recorre el archivo una vez por cambio de catálogo y una prueba de humo con 40 000 entidades ajenas se resuelve sin problema, sin umbral de tiempo.
- Los conjuntos de propiedades (panel, unidades, vistas) siguen regenerando sus GlobalId en cada reescritura: es P1-05b′ (decisión D-4).
- **Limitación previa del lector, no del writer:** `entities()` (ifcStructure.ts) solo prueba el formato suelto (`#5 = IFC… (`) si no encuentra nada en el compacto. En un archivo de un tercero con formato suelto al que el writer añade líneas compactas, las entidades antiguas dejan de verse en una lectura posterior. La numeración sigue siendo correcta (defecto 1). Corregirlo toca el lector de todo el producto y no se hace aquí.
