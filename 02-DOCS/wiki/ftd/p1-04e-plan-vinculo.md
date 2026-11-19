---
title: "P1-04e — Plan de vínculo persistente, migración y concurrencia (solo documentación)"
status: shipped
created: 2026-11-19
author: bimnodes
branch: docs/p1-04e-plan
---

# P1-04e — Plan de vínculo persistente, migración y concurrencia

## Intent
Dejar por escrito, antes de implementar, el desglose técnico de P1-04e: vínculo carpeta-proyecto persistente (`projectId`, `instanceId`, `clientId`), handle en IndexedDB y recuperación del permiso con gesto, manifiesto formato 2 y migración 1→2 con confirmación y respaldo verificable, testigos de operación y estrategia conservadora ante escritores independientes.

## Scope
Solo documentación: `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04e_Plan_Vinculo_Migracion_v0.1.md`. Sin código, sin conexión con la interfaz ni con el guardado IFC, sin Cloudflare, sin proyectos reales. Además, este PR **cierra el FTD de P1-04d-2** como entregado (PR #86, merge `b292ba2`), sin commits directos en `main`.

## Decisiones (D11-D18 aprobadas en la revisión)
D11 `instanceId` aleatorio · D12 varios vínculos por proyecto, uno activo · D13 confirmación de `advanced-by-other` · D14 arnés de desarrollo para la sesión manual · D15 tres PR (e-1 identidad y vínculo, e-2 migración, e-3 conexión y arnés, con la sesión manual condicionando e-3) · D16 carpetas nuevas del código nuevo ya en formato 2 · D17 relación IFC-carpeta por hash solo en acciones explícitas · D18 ampliación de los nombres reservados del guardado genérico.

## Precisiones de la revisión del PR #87 (plan v0.2)
1. **Identidad y copias:** copiar una carpeta formato 2 conserva su `instanceId`; el manifiesto solo no distingue copia de original. Dos carpetas físicas con el mismo `projectId` e `instanceId` ⇒ `duplicate-instance` (solo lectura) y adopción explícita que sustituye el handle registrado sin cambiar ni escribir ningún identificador (E05, M9c). `clientId` puede viajar con los commits cuando la carpeta se sincroniza o se comparte: es aleatorio y pseudónimo, no secreto.
2. **Verificación antes de guardar:** escribir exige `recover()` en modo `chain`, completo y sin `repairBlockers`, además de manifiesto e instancia; el modo `head` es solo observación y nunca habilita una escritura. La confirmación `advanced-by-other` queda ligada al `commitId` exacto de HEAD: si cambia antes de guardar, se invalida y se detiene. `lastSeen` solo se actualiza tras un `saved` o `unchanged` verificado, nunca por adelantado ni tras `conflict`, `unknown` o fallo (E12).
3. **Migración:** además de `unifc.json.v1`, un respaldo inmutable por intento bajo `recovery/manifest/<migrationId>/` (sin depender de `createIfAbsent` exclusivo), obligatorio antes de escribir el manifiesto 2. La recuperación de un manifiesto vacío localiza y verifica las copias compatibles; con copias incompatibles o contradictorias no se elige ninguna (`ambiguous-backups`, E21). E16 corregida: sin cerrojo común no se garantiza detectar la carrera y una verificación exitosa puede ser contradicha por una escritura posterior.
4. **Interrupciones y sesión manual:** revocación antes de escribir ⇒ `denied`; con una escritura posiblemente en curso ⇒ `unknown` hasta nueva verificación (E10). El testigo impide pasos posteriores pero no deshace escrituras iniciadas (E07). M12 (apagado brusco) es opcional, solo en una máquina de pruebas aislada y con autorización adicional. M9 se divide en M9a (otro proyecto), M9b (otra instancia, respetando que el primer error detectado fija el estado) y M9c (copia con la misma instancia).

Matriz: E05, E07, E10, E12, E14, E15, E16 reescritas; nueva E21.

## Non-Goals
Implementar nada; interfaz (P1-04f); resolución de bifurcaciones; commit v2; limpieza; Cloudflare; proyectos reales.

## Tasks
- [x] FTD de P1-04d-2 cerrado como entregado
- [x] Plan técnico de P1-04e con matriz de pruebas E01-E21 y sesión manual M1-M12 (M12 opcional)
- [x] Decisión de la persona responsable sobre D11-D18
- [x] Revisión y merge (PR #87, merge `f62bdbf`)

## Next step
P1-04e-1 (identidad y vínculo): ver `p1-04e-1-identity.md`.
