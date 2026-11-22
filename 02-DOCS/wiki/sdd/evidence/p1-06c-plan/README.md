# Evidencia del plan P1-06c

`planstore-name-collision.mts`: reproduce, sobre el código de `main` (`b4b8852`) y sin cambiar nada, que el almacén de planos del navegador (`src/newProject/underlay/planStore.ts`) identifica un plano solo por proyecto y **nombre de archivo**: dos `Grundriss.pdf` de plantas distintas con bytes distintos se pisan y se devuelve el segundo para las dos.

```
node --experimental-strip-types 02-DOCS/wiki/sdd/evidence/p1-06c-plan/planstore-name-collision.mts
recalled for BOTH floors: PLAN OBERGESCHOSS
```

Es un defecto **preexistente de producción** (el editor casa los planos por nombre en `IFCViewer.tsx:208, 260, 271, 273` y el viaje de proyecto nuevo en `journeyState.ts:422–433`); no lo introduce P1-06. Ver ADR-P1-06-03 y la decisión D-C1 del plan P1-06c.
