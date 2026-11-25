---
title: "P1-06f — Adopción al importar, revinculación y respaldo de planos"
status: review
created: 2026-11-25
branch: fix/p1-06f-import-and-backup
---

# P1-06f — Adopción al importar, revinculación y respaldo de planos

## Intención y alcance

Corregir TD-P1-06d-01, TD-P1-06d-03, la lectura de recursos al revincular y TD-D-C1-01. Base de entrega: `e4b896f7bf1f06134f1cd8c4b66914548637f192` ([PR documental #130](https://github.com/bimnodes/unifc/pull/130)). [Dictamen de TD-01/03 y revinculación](https://github.com/bimnodes/unifc/issues/100#issuecomment-7095616493) · [Hallazgo del respaldo](https://github.com/bimnodes/unifc/issues/100#issuecomment-7099913176)

## Contratos y cambios

| Corrección | Comportamiento |
|---|---|
| TD-P1-06d-01 | Si ya hay una carpeta activa, elegir un destino nuevo para importar aplaza incluso la creación de `unifc/` y del manifiesto. La sección indica confirmar la adopción en la tarjeta y volver a elegir el mismo destino. Al confirmar se vuelven a comprobar permisos, estado del destino y vigencia de la carpeta activa. Importar y confirmar el historial importado siguen siendo gestos separados. |
| TD-P1-06d-03 | Sin selector de carpetas, el botón de importar está deshabilitado y el motivo se explica en DE/EN/ES. La inspección sigue disponible. La recuperación parcial conserva su política de inspección y lectura sin escritura persistente. |
| Revinculación | El tamaño se comprueba antes de leer y el resultado debe tener la longitud declarada. Se utilizan los presupuestos de copia existentes: 64 MiB por plano y 256 MiB para la copia de un IFC vinculado. Entre selección y confirmación se conserva el archivo, con nueva lectura y comprobación de la huella al asociar. |
| TD-D-C1-01 | Seleccionar un original conserva un objeto `File` sin leer sus bytes. El respaldo lee fragmentos con el tamaño ya acordado (32 MiB), conserva SHA-256 por parte y por registro, y verifica la huella total al releer el respaldo externo. Los archivos vacíos o ilegibles dejan la protección cerrada y se informa del error. El almacén antiguo queda intacto durante el respaldo. |

El SHA-256 incremental usa [noble-hashes 1.8.0](https://github.com/paulmillr/noble-hashes/tree/1.8.0), fijado en el manifiesto de dependencias. El conjunto de volúmenes, las huellas y los límites ZIP mantienen su contrato. La restauración explícita sigue escribiendo con inserción sin sobrescritura y conserva la comprobación por relectura.

## Verificación

- [x] TypeScript, lint (0 errores, 17 avisos fuera del cambio), `npm test` (1.227 aprobadas, 0 fallos, 1 omitida porque falta Info-ZIP), `build` y `check:dist` (28 marcadores experimentales ausentes).
- [x] Paquetes, Chromium y Edge: U01, V01, V03, V05, F02, R01, R02, R05, R07 y P01. Se comprobó que el destino previo a la adopción está vacío incluso de directorios, que la revinculación sobredimensionada hace cero lecturas y que la recuperación parcial no escribe. N01 pasó en Firefox y WebKit en DE, EN y ES.
- [x] D-C1, Chromium y Edge: D00, D03, D04 y D10. Selección con cero lecturas, fallo de un fragmento sin volúmenes ni apertura de la protección, y original sintético de 33 MiB verificado con lecturas de hasta 32 MiB. Una prueba de unidad restauró un original de varios volúmenes con el mismo SHA-256 calculado por Web Crypto.
- [x] Aislamiento en navegador. La compilación de producción excluyó la sección y sus módulos, incluso con parámetros URL y valores de almacenamiento. Desarrollo sirvió como control positivo.
- [x] Autoauditoría. Los cambios están limitados a producto, arneses y esta ficha. El registro de npm reportó cero avisos en dependencias de producción en la comprobación realizada.

## Límites y siguiente paso

El arnés de paquetes y respaldo simula el selector y los permisos mediante el sistema de archivos privado del navegador (OPFS). La lectura acotada de originales se comprobó por tamaños y número de lecturas, sin estimar picos generales de memoria. La construcción del ZIP conserva la memoria de un volumen y la verificación final por relectura y la restauración explícita reconstruyen un registro a la vez. Si esa reconstrucción falla, la protección sigue cerrada. El respaldo de originales grandes puede seguir siendo costoso en CPU y tiempo por la verificación SHA-256.

La validación formal de memoria sigue abierta. Las etapas 2 y 3 de MEM-4 quedan fuera de esta entrega. **P1-07 sigue en NO-GO.** Siguiente paso: revisión del único PR antes de fusionar.
