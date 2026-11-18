# UniFC — Ejecución autónoma de cierre de P0 desde Claude Code

**Rama de trabajo:** `docs/p0-cierre-integracion`  
**Estado de la arquitectura:** aprobada. **P0:** autorizado para pruebas aisladas, **todavía no cerrado**.  
**Restricción:** nada de P1, no editar `main`, no desplegar producción, no crear bindings, bases de datos ni buckets en Cloudflare de producción.

## Lo que tiene que hacer Claude Code

1. Actualizar la referencia remota del repositorio y abrir la rama existente `docs/p0-cierre-integracion`, sin sobrescribir trabajo local no guardado. Si hay un checkout con cambios o un hook que pueda operar sobre `main`, inspeccionar y proteger antes de continuar.
2. Leer los archivos de esta carpeta, especialmente la spec maestra aprobada, el plan P0, el informe parcial y el encargo `UniFC_ClaudeCode_Cierre_P0.md`.
3. Descomprimir `UniFC_P0_Laboratorio_v0.1.zip` en un directorio temporal o de trabajo que no se incluya en la build. No instalarlo como código de producción.
4. Completar de forma autónoma las pruebas locales de P0-F1, P0-F2 y P0-F3: TypeScript, lint, tests, build, E2E, IFC4 roundtrip con herramienta independiente si está disponible, verificación de GUID y planes PDF, y guardado/recuperación con permisos del navegador. Reproducir los 22 tests sintéticos; no confundirlos con integración real.
5. Redactar ADR y evidencias reproducibles para P0-F4 (Cloudflare Hub staging) y P0-F5 (SMB/K:), pero **no crear recursos remotos ni acceder a unidades corporativas sin permiso específico**. Ejecutar ensayos aislados de simulación local cuando sea viable.
6. Guardar en la misma rama informes, pruebas y fixtures sintéticos necesarios para reproducir los resultados. No alterar funciones productivas ni UI. No declarar superado un ensayo bloqueado.
7. Al acabar, actualizar informe de P0 con tabla de PASS/FAIL/BLOCKED, evidencia, commit probado y riesgos. Proponer siguientes pasos y preguntar antes de iniciar P1 o Cloudflare staging.

## Archivos de referencia

- [Arquitectura aprobada](UniFC_Spec_Maestra_v0.1_APROBADA.md)
- [Plan técnico P0](UniFC_P0_Plan_Tecnico_v0.1.md)
- [Informe P0 parcial](UniFC_P0_Informe_Ejecucion_v0.1.md)
- [Encargo detallado](UniFC_ClaudeCode_Cierre_P0.md)
- [Laboratorio sintético](UniFC_P0_Laboratorio_v0.1.zip)

**Criterio de éxito:** resultados reales en el repositorio, distinción entre pruebas aisladas y pruebas integradas, registro recuperable y rama lista para revisión humana, **sin fusionar ni desplegar**.
