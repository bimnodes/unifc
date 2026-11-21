# Encargo a Claude Code — Completar P0 sin afectar producción

## Autorización vigente

El usuario aprobó la arquitectura maestra y autorizó **P0 (pruebas de viabilidad aisladas)**. **No autorizó P1, cambios en `main`, despliegues ni crear recursos de Cloudflare de producción.** La rama de trabajo documental `docs/p0-cierre-integracion` ya fue creada por autorización expresa del usuario. Continuar solo en esa rama; no hacer merge a `main` ni desplegar. Recursos de staging que generen cargos requieren autorización específica.

## Fuentes a leer

Todos los documentos están ya en el repositorio, en `02-DOCS/wiki/sdd/p0-unifc/` de la rama `docs/p0-cierre-integracion`. **No pedir al usuario que descargue ni adjunte archivos**.

1. `UniFC_Spec_Maestra_v0.1_APROBADA.md`
2. `UniFC_P0_Plan_Tecnico_v0.1.md`
3. `UniFC_P0_Informe_Ejecucion_v0.2.md`
4. `laboratorio/` con pruebas sintéticas (22 tests) y código fuente auditable.
5. Este encargo `UniFC_ClaudeCode_Cierre_P0.md` y `INICIAR_EN_CLAUDE_CODE.md`.

Leer también `AGENTS.md`, `CLAUDE.md`, `.rsc.json` y los FTD/SDD relevantes. Respetar los hooks de sincronización Git: comprobarlos primero y evitar que produzcan push/merge/despliegue accidental. Almacenar pruebas nuevas únicamente en `docs/p0-cierre-integracion` y no usar archivos de clientes.

## Objetivo

Completar **únicamente** los puntos pendientes de P0 para poder tomar una decisión de entrada a P1. **No implementar** el Hub productivo, el sistema de documentos, el modelo de sistemas ni un rediseño de UI.

## Acciones requeridas

**P0-F1 — Revisión del checkout y regresión**
- Verificar el HEAD de `main` como base, estado limpio de checkout y situarse en la rama existente `docs/p0-cierre-integracion` antes de crear resultados o tests. No suponer que sigue en `e03e285`.
- En entorno de pruebas ejecutable (nunca usar información real sin permiso): `npx tsc -b`, `npm run lint`, `npm test`, `npm run build`, y E2E relevantes con navegador compatible.
- Registrar salida, commit, entorno, hashes y fallos sin ocultarlos.

**P0-F2 — Migración e IFC4**
- Crear fixture ficticio con la generación **real** de UniFC: IFC4 espacial, catálogo con subgrupos duplicados, actores, `IfcDocumentReference` y plano con escala/offset/página.
- Reproducir el problema de `src/projectSetup/ifcCatalogWrite.ts`; medir qué GUID, relaciones y metadatos se pierden.
- Proponer writer preservador de GUID y correspondencia `legacyPathId`→ID estable; prueba de repetición de migración sin duplicados. No sustituir aún el writer actual sin fase autorizada.
- Validar el archivo IFC con un lector independiente y comprobar semántica de `IfcDistributionSystem`, componentes, agrupaciones y documentos.

**P0-F3 — File System Access API**
- Probar guardado y reapertura de carpeta local en Chrome/Edge Windows y macOS; documentar permisos, cambio de origen, cierre/reapertura, fallback Safari/Firefox y recuperación si se interrumpe una escritura.
- Probar diseño de confirmación de guardado y staging; no afirmar atomicidad multiarchivo.

**P0-F4 — Cloudflare Hub de laboratorio**
- Antes de crear recursos, acordar con el usuario una cuenta/proyecto de pruebas separado, presupuesto/límites y datos exclusivamente ficticios.
- Evaluar Durable Object SQLite por proyecto + R2 privado frente a D1/DO y PostgreSQL corporativo, con pruebas de dos escritores, `commandId`, retransmisión WebSocket, fallo entre blob y BD, exportación/recuperación, autorizaciones y costes.
- No modificar bindings ni rutas de `unifc.bimnodes.app` ni de `unifc.pages.dev` en producción.

**P0-F5 — K:/SMB de laboratorio**
- Tras autorización de un recurso UNC de pruebas, probar detección recursiva, cambios, renombres, copias parciales, desconexión/reconexión y archivo histórico de SHA-256.
- Diferenciar detección de cambios observados de las revisiones intermedias no observables.

**P0-F6 — Cierre**
- Actualizar ADR-01 a ADR-06 con evidencia y límites, incluyendo exportación IFC allowlist validada.
- Proponer PRs P1-01 a P1-06 con pruebas de aceptación y rollback; marcar riesgos residuales.
- Solicitar revisión del usuario antes de declarar P0 cerrado e iniciar P1.

## Condiciones de seguridad

- Prohibido acceder a proyectos reales, subir archivos de empresa o modificar infraestructura productiva sin autorización específica.
- Prohibido regenerar `IfcProject.GlobalId` u otros GUID preservables, eliminar planos o cambios previos silenciosamente o inferir aprobaciones de la recepción documental.
- Externos: nunca usuarios del Hub; solo emisores de referencias documentales.
- Mantener el diseño y traducciones actuales DE/EN/ES.
- Informar explícitamente lo que fue **probado** frente a lo que sigue como **recomendación o hipótesis**.