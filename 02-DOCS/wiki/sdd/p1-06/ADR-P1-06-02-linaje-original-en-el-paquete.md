# ADR-P1-06-02 — El paquete conserva el linaje original de commits (D-8)

Estado: **aceptada** por decisión del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7078552650), 2026-11-22) y autorizada por el propietario. **Enmienda** la decisión 2 de `ADR-P1-06-01-formato-fisico.md` y `UniFC_P1-06_Plan_Tecnico_v0.2.md` §5. Detalle operativo en `UniFC_P1-06_Plan_Tecnico_v0.3_adenda.md`.

## Contexto
La ADR-P1-06-01 y el plan v0.2 proponían importar un paquete **reproduciendo** las versiones con `versionStore.save()`, con nuevos ids de commit y los antiguos solo como texto en el manifiesto. En `CommitV1` el id es el SHA-256 del JSON canónico (campos `projectId`, `generation`, `parent`, `ifc`, `appVersion`, `instanceId`, `clientId`): reproducir cambia `parent` y la identidad del escritor, produce **otros commits** y destruye la cadena original verificable.

## Decisión
1. El paquete lleva, por versión, los **bytes canónicos originales del commit** y el **IFC**, con nombres lógicos (`versions/<generación>/commit.json`, `…/model.ifc`), independientes de `commits/`, `blobs/` y `HEAD.*`.
2. La lectura verifica hash del commit = id, canonicidad, proyecto, generación, `parent` (cadena contigua desde la generación 1) y `ifc.hash`/`ifc.size` contra el IFC real, **antes** de aceptar nada.
3. La importación al almacén v1 usa **`BlobStore.put` y `CommitStore.put` con los commits originales** (mismo `commitId`), y publica HEAD **el último**, bajo el cerrojo del almacén, solo en un destino vacío, construyendo el hueco con `encodeSlot`, y verifica con `openVerified(verifyChain: true)`. No se copian archivos HEAD ni rutas.
4. Los commits importados **conservan** `instanceId` y `clientId`; la importación no escribe `unifc.json`; la adopción de la carpeta copiada sigue las reglas de P1-04e (`advanced-by-other`, confirmación explícita antes del primer guardado).
5. El formato es determinista: el paquete reexportado es idéntico byte a byte.
6. **Descartado:** reproducir con `save()` (cadena nueva). No se usa ni siquiera como «historial materializado»: el almacén ofrece las operaciones necesarias para conservar la identidad, así que la alternativa de la condición 3 del arquitecto **no hace falta** y no se implementa.

## Consecuencias
- Nada del formato físico cambia; se **añade** código que usa operaciones existentes y no toca `versionStore.ts`, `commitStore.ts` ni `blobStore.ts`.
- Quien consuma una carpeta importada verá historia de otros escritores y deberá confirmarlo antes de guardar (comportamiento ya aprobado en P1-04e).
- La etiqueta de una recuperación parcial vive en el paquete y en el resultado de la importación, no en la carpeta (no hay sitio sin cambiar la disposición física, D-6).

## Límites
Integridad no es autenticidad (spec §5.4): quien controle el paquete puede rehacer commits, huellas y cadena completos sin que se detecte.
