# ADR-P1-06-01 — Formato físico del almacén frente a la spec §8.1

Estado: **aceptada provisionalmente** por el arquitecto (D-6, 2026-11-22). Relacionada con: ADR-01 y ADR-02 del informe P0; plan P1-04 (§4); spec §8.1 y §8.2; plan P1-06 v0.2 §5.

## Contexto
La spec maestra §8.1 propone esta estructura física:

```
<ubicacion>/unifc/
  Proyecto.ifc · ArchivosExternos/ · Exportaciones/
  .unifc/  manifest.json · transactions/ · events/ · snapshots/ · revisions/ · objects/sha256/ · indexes/ · history.jsonl
```

El almacén implementado en P1-04 (aprobado y fusionado) es otro:

```
<carpeta elegida>/unifc/
  unifc.json                    manifiesto (formato 2: app, createdAt, instanceId, projectId; formato 1 antes de la migración)
  unifc.json.v1                 copia exacta del manifiesto formato 1 (solo tras migrar)
  HEAD.a.json · HEAD.b.json     dos huecos alternos que apuntan al commit oficial
  commits/<generación 10 dígitos>-<id>/<intento>.json   commits inmutables encadenados por padre
  blobs/<2 primeros>/<sha256>/<intento>.bin             contenido IFC, escritura única por intento
```

## Diferencias [H]

| Spec §8.1 | Implementado (P1-04) | Observación |
|---|---|---|
| `Proyecto.ifc` dentro de `unifc/` | El IFC de trabajo lo guarda la persona donde quiera con el flujo de siempre; el almacén guarda **versiones** como blobs | La spec también pide «mantener el hábito del usuario de guardar donde quiera» |
| carpeta privada `.unifc/` | todo directamente bajo `unifc/` | sin separar lo privado de la entrega externa (`Exportaciones/` aún no existe: P5) |
| `manifest.json` «índice del estado confirmado, esquema y capacidades» | `unifc.json` con identidad y versión de formato; el estado confirmado lo da HEAD | funciones distintas |
| `objects/sha256/<hash>` | `blobs/xx/<hash>/<intento>.bin` | mismo direccionamiento por huella; el nivel `<intento>` conserva escritura única sin sobrescribir |
| `transactions/` (intención, marcador de commit) | commits con padre + HEAD alterno + recuperación de solo lectura (`recover`) y reparación con confirmación | cubre el protocolo de §5.3 con otro diseño |
| `events/`, `snapshots/`, `indexes/`, `history.jsonl` | no existen | pertenecen a P3 (eventos e historial) |
| `revisions/` | `commits/` + `blobs/` | equivalente para revisiones IFC |
| `ArchivosExternos/` | no existe | P4 (registro documental) |

## Decisión
1. **No se migra el formato físico en P1-06.** Migrar reabriría P1-04 y su evidencia.
2. **El contrato portable es independiente del almacén.** El paquete describe las versiones por su contenido lógico (orden, huella, tamaño, id de commit original como constancia) y no por rutas físicas. El motor de lectura (`openVerified`) y el de paquete hablan con el almacén solo a través de su contrato (`StorageAdapter` v2 / `ReadOnlyStorage`).
3. **El diseño actual se declara «disposición v1 del almacén»**, con versión de formato en `unifc.json`, y es la que está en pruebas. Toda diferencia con la spec queda registrada aquí, no resuelta en silencio.

## Consecuencias
- Las pruebas de P1-04 y P1-06a siguen valiendo tal cual.
- **Antes de activar en producción (P1-07) hay que decidir si la disposición queda congelada o se migra**, porque a partir de ahí hay datos reales que migrar. Esa decisión llevará su propia ADR con el plan de migración.
- La migración futura seguirá el patrón ya probado en P1-04e para el manifiesto: detectar, mostrar qué cambia, pedir confirmación, copia verificada del original, escribir, releer, y recuperación documentada; idempotente y con prueba de corte en cada paso (AC-03 y AC-04).
- `recover`/`repair` son el punto único que entiende el diseño físico; un cambio de disposición los toca a ellos y al adaptador, no al paquete.

## Alternativas descartadas
- *Migrar ya a `.unifc/`:* coste alto, sin datos reales que lo exijan y mezclado con P1-06.
- *Hacer del paquete un volcado de la carpeta:* ataría el formato portable al diseño físico actual (lo que D-6 prohíbe).

## Pregunta abierta para el arquitecto
**D-8.** Al importar un paquete, ¿se **reproducen** las versiones con la API del almacén (nuevos ids de commit; los originales quedan en el manifiesto) o se **incluyen los commits tal cual**? Recomendación: reproducir, por coherencia con el punto 2.

## Enmienda (2026-11-22) — D-8
La decisión 2 («al importar se reproducen las versiones con la API del almacén, con nuevos ids de commit») y la «Pregunta abierta D-8» quedan **sustituidas** por `ADR-P1-06-02-linaje-original-en-el-paquete.md`: el paquete conserva los bytes canónicos originales de cada commit y la importación conserva sus ids. El resto de esta ADR (no migrar el formato físico, paquete independiente de `commits/`/`blobs/`, congelar o migrar antes de P1-07) sigue vigente. El texto anterior se conserva como historial.
