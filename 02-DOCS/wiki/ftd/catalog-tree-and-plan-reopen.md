---
author: bimnodes
branch: feature/catalog-tree-and-plan-reopen
status: shipped
merged: 2026-11-16
merged_by: bimnodes
---

# Kostengruppen completas y editables, planos que vuelven solos, guardado en el sitio

## Intent
Mostrar en el paso 8 y en Struktur la lista completa de Kostengruppen (replegable, con casillas), recordar los planos PDF/DXF de cada nivel para recargarlos al reabrir el IFC, guardar sin preguntar dónde y quitar la ventana de escala del recorrido.

## Scope
- **Kostengruppen** (paso 8 y Struktur): lista completa de la hoja de Excel (410, 420, 430, 470, 490 con todos sus subgrupos). Replegable en todos los niveles, incluido 400; cuadrado al final de cada fila (tick verde = elegido, gris = no). Misma edición desde Struktur, que se guarda en el IFC (`ifcCatalogWrite.ts`). Componente compartido `CatalogTree`.
- **Struktur en dos mitades** con scroll independiente: niveles arriba, «Kostengruppen» abajo (ya no «HLSK-Katalog»). Los nombres van en una línea con «…» y tooltip con el texto completo.
- **Planos recordados**: la colocación (página, escala, posición) se escribe en la descripción del `IfcDocumentReference` (`unifc:attachment plan …`). El archivo nunca va dentro del IFC; el navegador guarda por proyecto (GlobalId del `IfcProject`) un acceso al archivo y una copia en IndexedDB (`planStore.ts`). Al reabrir, los planos vuelven solos; si no se encuentran (otro navegador o datos borrados) aparece un aviso para elegirlos otra vez.
- **Guardar en el sitio**: «IFC speichern» sobrescribe el archivo abierto o ya guardado sin preguntar; el selector solo sale en el primer guardado. Botón aparte «Speichern unter…». Eliminado el diálogo de sobrescribir.
- **Recorrido**: al añadir un PDF/DXF a un nivel ya no se abre la ventana de escala. En la tabla de niveles cada archivo muestra solo el nombre, en una línea con «…» y filas de igual altura.
- **Ajuste posterior en el visor**: «Plan anpassen» junto a cada plano, con zoom (100–800 %) y desplazamiento; lo cambiado cuenta como cambio sin guardar y se escribe al guardar.

## Decisiones
- Un navegador no da rutas reales de archivo: se recuerda un `FileSystemFileHandle` (si el permiso sigue vigente) y, si no, la copia guardada.
- La selección del catálogo se guarda solo con servicios (hojas); un grupo marcado expande a sus hojas, y los ancestros se escriben hasta la raíz 400. Los nombres se repiten bajo distintos padres, así que se compara por ruta.
- Texto en rojo de la hoja sin usar; columnas STLB/Preise sin usar. Erratas corregidas al copiar («Dämmungung», «Ein- un Abläufe», «Füssigkeits…»).
- El zoom del diálogo es con botones, no con la rueda.

## Checklist
- [x] `npm test` (222), `tsc -b` y lint sin errores
- [x] E2E fases 1, 2 y 3 verdes (`E2E_BROWSER_CHANNEL=msedge`): catálogo y edición desde Struktur, guardado en el sitio, plano asociado, guardado, reapertura con recarga automática y nueva elección en otro navegador
- [x] Capturas de la tabla de niveles y de Struktur partida
- [x] Probado por el usuario: funciona

## Next step
- Con otro navegador o perfil, la memoria de planos empieza vacía (por diseño).
- Zoom con la rueda del ratón en el diálogo de plano, si se echa en falta.
