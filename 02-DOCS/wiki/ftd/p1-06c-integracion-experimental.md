---
title: "P1-06c — Integración experimental de paquetes, restauración de recursos y adopción de carpetas importadas"
status: in-progress
created: 2026-11-22
author: bimnodes
branch: feat/p1-06c0-mark-hardening (c.0) · siguientes entregas en su propia rama
---

# P1-06c — Integración experimental

## Intent
Cuarta entrega de P1-06 (plan `p1-06/UniFC_P1-06c_Plan_Tecnico_v0.1.md`, ADR-P1-06-03 y ADR-P1-06-04). **Autorizada por el propietario el 2026-11-22** ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079071180)) con las condiciones del arquitecto ([comentario](https://github.com/bimnodes/unifc/issues/100#issuecomment-7079055887)). Se entrega en cuatro PR separados (c.0 a c.3), cada uno con su auditoría. **Todo queda en la zona experimental, fuera del paquete de producción** (`check:dist`).

## c.0 — Endurecimiento de la marca de verificación
- `verifiedBrand.ts` **desaparece**: el registro de objetos verificados vive solo dentro de `importPackage.ts` (`WeakSet` privado; solo se puede **preguntar** con `isVerifiedPackage`, no marcar desde fuera). Se rompe el ciclo entre módulos moviendo el inventario y los tipos de la fuente a `resourceInventory.ts` (`resources.ts` los reexporta).
- El lenguaje deja de presentar la marca como «no falsificable»: protege frente a **datos** y errores honestos, no frente a código que corre en la misma página; la defensa definitiva es la revalidación de `applyPackage` (commits e IFC sobre los bytes actuales, antes de escribir) y el nuevo cálculo de SHA-256 de `recreatableFiles`. El comentario de `outsideChain` pasa a decir que es un inventario **declarado por la fuente** cuyos bytes no viajan.
- Pruebas (`verifiedMark.test.ts`, 3): ningún módulo exporta una forma de marcar; el registro está solo en `importPackage.ts`; el lenguaje no promete lo que no se puede; copias, spreads, clones, herencia y proxies de un paquete verificado no están verificados.
- Verificación: `tsc` 0 · `oxlint` 17 avisos / 0 errores (los de `main`) · `npm test` verde con los lectores independientes exigidos · build y `check:dist` limpios. Sin cambios de comportamiento (refactor aditivo).
