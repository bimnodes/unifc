# Cómo trabaja el usuario con el agente (preferencias)

Pasadas desde la memoria local de Claude de un Mac (que no se sincroniza) para que cualquier ordenador, Mac o Windows, las tenga al clonar el repo. Fecha del traspaso: 2026-12-03. Lo que dice `CLAUDE.md` (sincronización con GitHub) manda sobre esta página.

## Ramas
- Cuando un chat nuevo traiga cambios de código autorizados, abrir una rama nueva sin repetir la pregunta, para que cada sesión quede aislada.
- Convención de nombre vista en las sesiones recientes: `sesion/AAAA-MM-DD_HH-MM`.
- **Por qué:** evita la pregunta repetida y mantiene cada sesión en su propia rama.

## FTD y merge solo cuando el usuario lo dice
- Si el usuario pide expresamente «no hagas FTD ni merge hasta que yo te lo diga», no se crea el documento FTD ni se fusiona: se trabaja en la rama y se prueba en local. Cuando dice «haz el ftd y el merge», se escribe el FTD, se revisa, se abre el PR y se fusiona.
- **Por qué:** el usuario quiere probar y ajustar la interfaz antes de cerrar; una vez cerrado, el flujo debe ser automático.

## Review y merge automáticos al cerrar
- Al cerrar con un PR a `main`: revisión del código (según `rsc risk`: un revisor de contexto limpio en tier 1) y, si pasa, merge sin más preguntas.
- Criterios: `tsc -b` y build sin errores, commits con gitmoji, cambios coherentes con el título del PR, sin código huérfano ni TODO sin resolver. Si hay problemas, se reportan y se piden correcciones.
- Si `rsc risk` sale tier 2 por tocar `.claude/settings.json` (upgrade de rsc), esos archivos van en un PR aparte y con aprobación del usuario.

## Cómo pedir un cambio
- Cambio simple: «Crea una rama para X. Quiero FTD + merge automático» → rama, cambio, FTD, revisión, merge.
- Cambio con decisiones: «Especifica el cambio. Vamos con ASDD» → spec y clarify, esperar aprobación, implementar, revisar, merge.
- Auditoría: «Audita todo y corrige los findings» → revisión, fixes, merge.
- Ser explícito en la primera línea del chat sobre el flujo esperado; si no, solo se hace el cambio técnico.

## Pruebas visuales
- Tras cualquier cambio de interfaz (visor 3D, pantallas de Concepto…), arrancar `npm run dev` en segundo plano y dar la URL (ahora el puerto 5173), para que el usuario lo pruebe de inmediato en el navegador.
- **Por qué:** lo visual solo se valida con la aplicación abierta, no con el compilador.
