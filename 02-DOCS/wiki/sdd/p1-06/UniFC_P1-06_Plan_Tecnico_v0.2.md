# UniFC · P1-06 — Plan técnico v0.2 (con las decisiones del arquitecto)

Estado: **P1-06a entregada y fusionada** (PR #112, `90567e9`). **P1-06b, c y d NO están autorizadas**: cada una necesita su autorización tras revisar este plan. Este documento sustituye a `UniFC_P1-06_Plan_Tecnico_v0.1.md` en lo que se indica (v0.1 se conserva sin cambios como historial) y reutiliza de v0.1 lo que no se toca (§1 origen del requisito, §2 qué hay hoy, §3.1 reapertura, §3.3 qué no se promete, §7 riesgos, §8 pruebas).

Convención: **[H]** hecho verificado en el repositorio o en la spec · **[I]** inferencia · **[R]** recomendación. Programa: issue #100. Spec: `../p0-unifc/UniFC_Spec_Maestra_v0.1_APROBADA.md`.

## 1. Decisiones registradas (revisión del arquitecto, 2026-11-22)

| Id | Decisión | Cambio respecto a v0.1 |
|---|---|---|
| D-1 | **Aprobada con condiciones.** Paquete ZIP único; justificar un lector/escritor propio frente a una librería consolidada; ninguna prohibición general de dependencias (cualquiera nueva pasa revisión de seguridad); formato versionado, interoperable, con límites verificables de tamaño y memoria | §3 de este plan |
| D-2 | **Aprobada.** Restaurar = abrir una versión anterior y, si la persona decide guardarla, crear una versión **nueva**. Nunca retroceder HEAD ni reescribir la historia; conservar confirmaciones y protecciones frente a cambios concurrentes | sin cambio (ya implementado en P1-06a: el motor no restaura) |
| D-3 | **Modificada.** La exportación normal se **rechaza** si no se puede verificar la cadena que pretende incluir. Una exportación parcial de recuperación es una operación **separada, voluntaria e identificada**, nunca presentada como copia completa y verificada | v0.1 proponía exportar lo verificado en la misma operación |
| D-4 | **Requiere corrección.** No se llama «proyecto portable completo» a un paquete solo de versiones IFC si depende de recursos externos que no viajan. Inventario de datos, contrato de paquete con recursos ausentes explícitos y procedimiento de revinculación; sin anticipar el registro documental de P4 | §2 y §4 de este plan |
| D-5 | **Aprobada con condiciones.** Al abrir se comprueba siempre la integridad real de la versión seleccionada; la cadena histórica no se declara verificada sin comprobar su ascendencia; verificación completa bajo demanda; estados parcial / desconocido / verificado distintos | **Implementado en P1-06a** (`chain`: `verified` · `not-verified` · `broken` · `unknown`) |
| D-6 | **Aprobada provisionalmente.** No migrar el formato físico ahora; ADR con las diferencias respecto a la spec §8.1, implicaciones y estrategia de compatibilidad y migración; el formato portable es independiente del almacén físico | ADR-P1-06-01 (mismo PR) |
| D-7 | **Aprobada.** P1-06 sigue experimental y excluida de producción; la activación la decide P1-07 | sin cambio |

## 2. Qué datos administra UniFC y dónde viven (D-4)

Inventario hecho sobre el código (cada fila con su fuente). **[H]**

| Dato | Dónde vive | Viaja con el IFC / con las versiones |
|---|---|---|
| Identidad del proyecto (`IfcProject.GlobalId`), niveles, valores del panel, catálogo HLSK, unidades, configuración de vistas | **Dentro del IFC** (P1-01…P1-05) | **Sí**, en cada versión |
| Colocación de cada plano (página, escala, desplazamiento) y el nombre del archivo del plano, su planta y su `Identification` | **Dentro del IFC**: descripción de la referencia documental (`ifcPlans.ts`, «unifc:attachment plan page=… scale=… x=… y=…») | **Sí** |
| **Archivo del plano** (PDF, DXF, DWG) | **Fuera del IFC.** El IFC «nunca» lo contiene (`ifcPlans.ts`, cabecera). Se guarda en el navegador: IndexedDB `unifc-plans`, almacén `files`, clave `<GlobalId>|<nombre>`, con **una copia** del archivo (siempre, `rememberPlan`) y, si el navegador la dio, **el asa** del selector (Chrome/Edge) (`planStore.ts`) | **No** |
| **Modelo IFC enlazado** (referencia) | **Fuera del IFC**: la referencia documental lleva la marca `unifc:linked-model` y el nombre; el archivo vive en la misma base `unifc-plans`, con clave propia (`…|linked-model|…`): asa, o copia si el navegador no dio asa y pesa ≤ 256 MiB (`planStore.ts`) | **No** |
| Otros archivos adjuntos del proyecto | Solo **referenciados** en el IFC (`projectFiles.ts`, marca `unifc:`): nombre y tipo; el contenido no se guarda en ningún sitio que UniFC controle más allá de lo anterior | **No** |
| Vínculo carpeta↔proyecto (asa de carpeta, `instanceId`, decisiones de adopción) | IndexedDB `unifc-folder-bindings`, **local a cada navegador por diseño** (P1-04e) | No: no debe viajar |
| Idioma de la interfaz | `localStorage` | No: preferencia, no dato del proyecto |
| Versiones guardadas en carpeta (experimental) | `unifc/` (commits, blobs, HEAD) | Es lo que empaqueta el paquete de versiones |

**Consecuencia [I]:** un paquete que solo lleve versiones IFC conserva catálogo, niveles, unidades, vistas, identidad y **la colocación** de los planos, pero **no los planos ni el modelo enlazado**. Es exactamente el hueco que señala la spec §14 («portabilidad sin pérdida de planos ni catálogo») y que el arquitecto no acepta llamar «completo».

## 3. D-1 — Formato ZIP: biblioteca frente a lector/escritor propio

**Requisitos del formato (arquitecto):** versionado · interoperable · límites verificables de tamaño y memoria.

| Opción | A favor | En contra |
|---|---|---|
| **A. Lector y escritor propios con un perfil estricto** (solo entradas sin comprimir, sin ZIP64, sin descriptores de datos, sin cifrado, sin comentarios, nombres validados, máximo de entradas y de tamaño comprobados **antes** de reservar memoria) | superficie mínima (~200 líneas, sin descompresión que explotar); límites decididos por nosotros; ninguna dependencia nueva; el lector solo acepta lo que el escritor produce | mantenimiento propio; no abre ZIP arbitrarios (es intencionado); sin compresión (IFC comprime bien: paquetes mayores) |
| **B. `fflate`** (MIT; 0.8.3 es la última versión según Snyk, publicada en mayo de 2026) | pequeña, muy usada, descomprime y comprime | tuvo **CVE-2026-45820** (denegación de servicio en `unzipSync`, hasta 0.8.2, corregida en 0.8.3); Snyk marca su mantenimiento como inactivo; descomprime ZIP arbitrarios, así que los límites y las bombas de descompresión siguen siendo nuestros |
| **C. `jszip`** (MIT; 3.10.1 según Snyk) | conocida, API sencilla | historial de avisos (prototype pollution y DoS antes de 3.7.0, *zip slip* antes de 3.8.0, corregidos), dependencias, mantenimiento lento |

*Fuentes de los datos de B y C (consulta del 2026-11-22; se **volverán a comprobar** en la npm y en OSV antes de adoptar cualquiera, según la constitución: versión exacta, más de dos semanas, `npm audit`):* [avisos de fflate](https://advisories.gitlab.com/pkg/npm/fflate/), [Snyk fflate](https://security.snyk.io/package/npm/fflate), [avisos de jszip](https://security.snyk.io/package/npm/jszip/3.2.0).

**Recomendación [R]: opción A** para v1, con tres condiciones que la hacen defendible:
1. **Interoperabilidad demostrada, no supuesta:** las pruebas producen paquetes que abren herramientas independientes (Python `zipfile` y otro lector del sistema donde exista), y el lector propio rechaza lo que no cumple el perfil (pruebas negativas). Si la persona prefiere una biblioteca como **oráculo de pruebas**, puede entrar solo como `devDependency` (no se empaqueta) tras la misma revisión.
2. **Formato versionado:** `unifc-package.json` lleva `format: "unifc-package"` y `formatVersion: 1`; un lector de formato mayor se niega a abrir (nunca adivina).
3. **Límites verificables, en el formato y en el lector:** el manifiesto declara `limits` (entradas, bytes por entrada, bytes totales); el lector los **comprueba contra el directorio central antes de leer** ningún dato; todo lo que excede se rechaza con su causa. Valores provisionales: ≤ 1 024 entradas, ≤ 50 MiB por entrada (el del almacén), ≤ 256 MiB en total; se **miden** en P1-06d y se ajustan con evidencia. v1 construye y lee el paquete **en memoria**; si la medición no lo permite, se pasa a flujo.

**Si el arquitecto prefiere una biblioteca**, mi segunda opción es `fflate` ≥ 0.8.3 fijada, usada **solo para leer** a través de un filtro que compruebe tamaños y rutas antes de descomprimir, y con la misma batería de pruebas negativas. La decisión se fija con una ADR **antes** de escribir código en P1-06b.

## 4. D-4 — Dos tipos de paquete, con nombres que no mienten

| Tipo (`kind`) | Qué lleva | Cómo se llama en la interfaz y en el nombre de archivo | Cuándo se puede producir |
|---|---|---|---|
| **`versions`** | Solo las versiones IFC del almacén (cadena verificada) | «Paquete de versiones IFC» · `<proyecto>.versions.unifc.zip` | Cadena verificada |
| **`project`** | `versions` **+ los recursos que el IFC referencia** (planos, modelo enlazado) que se puedan leer ahora | «Proyecto portable» solo si **todos** los recursos referenciados van incluidos; si falta alguno, «Proyecto portable **con recursos pendientes**» · `<proyecto>.unifc.zip` | Cadena verificada |
| **`recovery-partial`** (D-3) | Las versiones verificables de una cadena dañada | «Exportación parcial de recuperación» · `<proyecto>.recovery.unifc.zip` | Solo a petición voluntaria de la persona, con aviso; **nunca** se presenta como copia completa ni verificada del proyecto |

El manifiesto (`unifc-package.json`) declara, para todos: `kind`, `completeness` (`complete` · `with-missing-resources` · `partial-recovery`), `projectId`, la lista de versiones (generación, id de commit original, huella y tamaño del IFC, ruta de la entrada), la huella del conjunto y, para `project`, la lista de **recursos**.

**Contrato de recursos (`project`):**
- La lista se calcula **desde el IFC de HEAD** con los lectores que ya existen (`readPlanRefs`, `readProjectFiles`, `readLinkedReference`): así nada referenciado se omite en silencio.
- Cada recurso: `{ referenceId, identification, name, kind: plan|attachment|linked-model, level, placement (ya viaja en el IFC), status: included|missing, sha256?, size?, entry?, reason? }`.
- `missing` lleva su **causa**: sin copia ni asa, asa sin permiso, mayor que el límite, ilegible. Nunca se inventa un archivo.
- Los archivos se leen mediante una interfaz inyectada (`ResourceSource`), de modo que el motor del paquete sigue siendo puro y probable sin navegador; la conexión con IndexedDB (`planStore`) es de P1-06c y queda aislada como el resto de lo experimental.
- Los recursos son los **actuales**, asociados a las referencias de HEAD; una versión antigua cuya referencia ya no esté en HEAD no arrastra recursos (el manifiesto lo declara).

**Procedimiento de revinculación (al importar un `project` con recursos pendientes):**
1. La importación abre el proyecto y **lista** los recursos pendientes (nombre, planta, página) sin tocar nada de lo importado.
2. Para cada uno, la persona elige el archivo; si el nombre y, cuando exista, la huella coinciden se acepta; si no, se avisa y se pide confirmación.
3. El archivo se guarda en el almacén de planos del navegador con la **colocación que ya trae el IFC** (página, escala, desplazamiento): no hay que volver a colocarlo. Es el mecanismo «se pide el plano una vez» que ya existe (`planStore.ts`), con una lista explícita delante.
4. Un recurso sin revincular **no bloquea** abrir el proyecto y queda visible como pendiente; el paquete importado no se declara «completo» hasta que todos estén.

**Lo que NO es P4 [H]:** no hay registro documental, revisiones, archivo histórico, detección de cambios ni análisis de impacto. Las huellas solo comprueban que el archivo es el que se empaquetó.

**No viaja, por diseño y declarado en el manifiesto:** el vínculo con la carpeta de este navegador (`unifc-folder-bindings`), las asas de archivo (se piden de nuevo) y las preferencias del navegador.

## 5. D-6 — Formato físico (ADR)

Ver `ADR-P1-06-01-formato-fisico.md`. Resumen: **no se migra**; el paquete describe versiones por su contenido lógico (orden, huellas, tamaños) y **no** por rutas del almacén; al importar, las versiones se **reproducen** en orden con la API del almacén (nuevos ids de commit; los originales quedan en el manifiesto como constancia), de modo que el paquete sirve igual si el diseño físico cambia. **Decisión abierta para el arquitecto (D-8):** reproducir (recomendado) o incluir los commits tal cual (ata el paquete al diseño físico actual).

## 6. Entregas revisadas

| Entrega | Contenido | Estado |
|---|---|---|
| **P1-06a** | Motor de reapertura verificada de solo lectura | **Fusionada** (PR #112) |
| **P1-06b** | Formato del paquete (`unifc-package.json` v1), lector y escritor ZIP según la ADR de D-1, `exportPackage`/`importPackage` puros para `versions` y `recovery-partial`, con reproducción de versiones al importar. **Sin interfaz** | Pendiente de autorización |
| **P1-06b′** | `project`: inventario de recursos desde el IFC, `ResourceSource` inyectada, `completeness`, recursos pendientes y contrato de revinculación (puro). **Sin interfaz** | Pendiente de autorización |
| **P1-06c** | Integración experimental: «Abrir versión», «Verificar proyecto», exportar e importar, listado de pendientes y revinculación, conexión con `planStore`; textos DE/EN/ES; aislada de producción (E20, `check-dist` ampliado) | Pendiente de autorización |
| **P1-06d** | E2E, cortes simulados, sesión manual real, medición de límites, evidencia y FTD de cierre | Pendiente de autorización |

## 7. Criterios de aceptación revisados

**P1-06a (cumplidos, ver FTD `p1-06a-reapertura-verificada.md`):** A1–A5 y D-5.

**P1-06b — paquete de versiones (`versions`) y de recuperación**
- **B1** Ida y vuelta: exportar → importar → los bytes de **cada** versión son idénticos y el orden y las huellas coinciden.
- **B2** Importar dos veces el mismo paquete a destinos distintos da estados equivalentes (AC-03 en espíritu).
- **B3** Paquete alterado, truncado, con entrada duplicada o de más, rutas peligrosas (`..`, absolutas, nombres reservados de Windows), tamaños declarados distintos de los reales, formato mayor y límites excedidos: **rechazados sin escribir nada**, con su causa.
- **B4** Exportar con la cadena que no se puede verificar: **rechazado** (D-3). La exportación `recovery-partial` solo se produce por petición explícita, lleva `completeness: partial-recovery`, otro nombre de archivo y otra etiqueta, y una prueba comprueba que ningún texto ni campo la describe como completa o verificada.
- **B5** Inventario negativo: nada fuera del almacén de versiones en `versions`.
- **B6** El escritor produce archivos que abren herramientas independientes y el lector rechaza lo que no cumple el perfil.
- **B7** Límites: lo que excede se rechaza al leer el directorio central, antes de reservar memoria (prueba con tamaños declarados enormes).

**P1-06b′ — proyecto portable (`project`)**
- **R1** Todas las referencias de HEAD (planos, adjuntos, modelo enlazado) aparecen en `resources`; ninguna se omite en silencio (comparación con los lectores del IFC sobre fixtures con varios planos y plantas).
- **R2** Los recursos incluidos vuelven byte a byte iguales y con su huella tras la ida y vuelta.
- **R3** Catálogo, niveles, unidades, vistas, identidad del proyecto y **colocación de cada plano** sobreviven (AC-01: abrir, guardar de nuevo y comparar con los oráculos existentes).
- **R4** Un recurso que no se puede leer figura como `missing` con su causa; si hay alguno, `completeness` es `with-missing-resources` y la etiqueta nunca dice «completo».
- **R5** Revinculación: tras importar con pendientes, elegir el archivo restablece el plano con la **misma** colocación; un archivo de otro nombre o con otra huella pide confirmación.
- **R6** Nada de P4: ninguna estructura de registro documental, revisión ni impacto (inventario negativo).

**P1-06c/d:** como en v0.1 (C1–C4, D1–D3) añadiendo: el flujo completo con recursos pendientes y revinculación (D1), y que «Proyecto portable» no aparece en ninguna interfaz si hay recursos pendientes.

## 8. Riesgos nuevos o cambiados
- **Leer recursos de IndexedDB y de asas** puede pedir gesto del usuario y falla en algunos navegadores (TD-F4-01 es el precedente): lo que no se pueda leer se declara `missing`, nunca se simula; la interfaz pide el gesto antes.
- **Tamaño:** planos y modelo enlazado pueden sumar cientos de MiB; límites medidos en P1-06d y rechazo explicado, nunca truncar.
- **Reproducir versiones al importar** cambia los ids de commit: queda registrado en el manifiesto y es la decisión D-8.
- **Confusión «completo»**: tres etiquetas y nombres de archivo distintos y una prueba de que ningún texto cruza esos límites.

## 9. Qué necesito para continuar
1. **Arquitecto:** D-8 (reproducir o incluir commits) y la elección de D-1 entre A (recomendada) y fflate, con la revisión de seguridad que corresponda.
2. **Propietario:** autorización de **P1-06b** (y, por separado, de b′, c y d).
