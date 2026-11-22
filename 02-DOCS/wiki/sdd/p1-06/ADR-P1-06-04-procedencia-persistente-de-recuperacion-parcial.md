# ADR-P1-06-04 — Procedencia persistente de una recuperación parcial

Estado: **propuesta de alternativas** (decisión D-C3 del propietario y revisión del arquitecto). **No implementa nada y no autoriza ninguna migración ni archivo físico nuevo.** Relacionada con: ADR-P1-06-01/02; adenda v0.4 §4; plan P1-06c v0.1 §3.4; revisión del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)).

## Problema
Un paquete `recovery-partial` (P1-06b) lleva una cadena verificada hasta una punta elegida y declara que lo anterior HEAD del origen no está verificado. Al importarlo, el almacén recibe commits y HEAD **como los de cualquier proyecto**: nada en la carpeta dice que viene de una recuperación parcial. Si se permitiera guardar y reabrir, **parecería un proyecto completo normal**. El aviso debe sobrevivir al cierre y a un reinicio, y debe ser comprobable.

## Hechos [H]
- El manifiesto de carpeta `unifc.json` formato 2 es **estricto** (`app`, `createdAt`, `format`, `instanceId`, `projectId`); un formato desconocido se clasifica `future-format` y **nunca se escribe encima** (`manifest.ts`, `folderBinding.ts`).
- `recover` informa como «entrada inesperada» todo archivo fuera de su disposición; `RESERVED_NAMES` en `folderAccess.ts` protege los nombres propios del almacén.
- Los commits son inmutables y canónicos: no pueden llevar la marca.
- Migrar el manifiesto tiene un patrón aprobado (P1-04e): detectar, mostrar qué cambia, confirmar, copia verificada del original, escribir, releer, recuperación documentada, idempotente.

## Alternativas
| Id | Qué es | Persiste | Viaja con la carpeta | Qué hace un build **actual** con ella | Coste y riesgo |
|---|---|---|---|---|---|
| **P1** | solo el resultado de la importación y la sesión | no | no | la trata como un proyecto normal | **insuficiente** (es lo que hay hoy) |
| **P2** | marca en el registro local del navegador (`unifc-folder-bindings`) | sí, en ese navegador | no | la ve normal | otro navegador u otra persona no la ven; se pierde con los datos del sitio |
| **P3** | archivo nuevo `unifc/ORIGIN.json` (canónico: tipo, huella del paquete, HEAD de origen no verificado, `unverifiedAbove`) | sí | sí | **lo ignora** (como entrada inesperada para `recover`) y **permite guardar** | cambio físico: ADR, copia, autorización, y `recover`/`repair`/`RESERVED_NAMES` deben conocerlo; **no protege frente a builds antiguos** |
| **P4** | **`unifc.json` formato 3** con campo `origin` (mismo archivo de identidad) | sí | sí | lo clasifica **`future-format`: solo lectura, nunca escribe encima** (fallo seguro) | migración del manifiesto (patrón P1-04e) y ADR; el controlador y `recover` deben entender el 3; una carpeta nueva importada de recuperación parcial **nace** en formato 3 (no hay migración); las carpetas formato 2 existentes **no se tocan** |

## Decisión propuesta
**P4**, en una entrega **posterior** a P1-06c, con ADR de implementación aceptada, copia previa y **autorización específica** (toca el contrato aprobado del manifiesto). Razones: es el archivo de identidad que ya existe (el arquitecto prefiere esta vía a un `ORIGIN.json` que obligaría a cambiar los escáneres); persiste y viaja con la carpeta; **degrada a solo lectura en los builds actuales**, que es exactamente lo que se quiere para una recuperación parcial; no añade archivos al almacén.

Contenido propuesto de `origin` (sin reloj: `createdAt` ya existe en el manifiesto): `{ kind: "recovery-partial", packageSha256, tip: {generation, commitId}, headGeneration|null, headCommit|null, unverifiedAbove }`. Ninguna afirmación de autenticidad.

## Mientras no exista
En P1-06c una recuperación parcial **solo se inspecciona y se abre en una sesión de lectura no persistente**; no se importa a carpeta ni se guarda versión (condición del arquitecto). El aviso no sobrevive al cierre y por eso no se permite persistir.

## Pruebas exigidas para la entrega que lo implemente
Carpeta nueva importada de recuperación parcial → manifiesto formato 3 con `origin`; un build de formato 2 la abre en solo lectura y no escribe; reabrir tras reiniciar muestra la etiqueta; ningún commit ni identidad reescritos; carpetas formato 2 intactas; cortes en cada frontera; copia del manifiesto previo cuando proceda.
