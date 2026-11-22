// Reproduces, on the code of `main` and without changing anything, that the browser plan store keys a plan by project and FILE NAME only:
// two plans of the same name on different floors overwrite each other, and the one that was written last is what is recalled for BOTH.
//
//   node --experimental-strip-types 02-DOCS/wiki/sdd/evidence/p1-06c-plan/planstore-name-collision.mts
//
// Expected output on main (b4b8852):  recalled for BOTH floors: PLAN OBERGESCHOSS
import { createFakeIndexedDb } from '../../../../../src/projectFolder/binding/fakeIndexedDb.ts'
;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = createFakeIndexedDb()
const { rememberPlan, recallPlan } = await import('../../../../../src/newProject/underlay/planStore.ts')
const pdf = (text: string) => new File([new TextEncoder().encode(text)], 'Grundriss.pdf', { type: 'application/pdf' })
await rememberPlan('PROJ1', pdf('PLAN ERDGESCHOSS'))
await rememberPlan('PROJ1', pdf('PLAN OBERGESCHOSS'))
const back = await recallPlan('PROJ1', 'Grundriss.pdf')
console.log('recalled for BOTH floors:', back ? await back.text() : null)
