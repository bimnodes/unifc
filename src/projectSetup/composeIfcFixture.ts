// P1-04f-1 — Herramientas de SOLO PRUEBA para la composición compartida del IFC (composeIfc.ts).
//
// `legacyCompose` es una COPIA CONGELADA, línea por línea, de la cadena que `saveIfc()` de `src/IFCViewer.tsx` ejecutaba ANTES de extraerla
// (commit base 3f2d1a5, líneas 384-393): writeProject → writeCatalog → writePlanPlacements → writeUnits → writeViews. No se importa desde
// producción y NO se debe «arreglar»: es la referencia con la que se compara la función compartida, byte a byte.
// Los hashes dorados de composeIfc.test.ts se calcularon con esta misma cadena sobre el código base, antes del refactor.

import { readPlanRefs, writePlanPlacements, type PlanPlacement } from './ifcPlans.ts'
import { legacyWriteCatalog } from './ifcCatalogWriteLegacyFixture.ts'
import { writeProject } from './ifcNativeWrite.ts'
import { writeUnits } from './ifcUnits.ts'
import { writeViews } from './ifcViews.ts'
import { legacyProject, withSeededRandom } from './ifcIdentityFixture.ts'
import { decodeBytes, encodeText, type SetupValues } from './ifcSetup.ts'
import type { ProjectUnits } from './units.ts'
import type { ViewConfig } from './viewSettings.ts'

// Lo que el guardado tiene a mano. Un grupo ausente (`undefined`) significa «no cambió»: la cadena no escribe esa parte.
export interface FixtureInput {
  ifcBytes: Uint8Array
  values: SetupValues
  catalog?: string[]
  plans?: Record<string, PlanPlacement>
  units?: ProjectUnits
  views?: ViewConfig
  newGuid: () => string
}

// Copia congelada de la cadena original de saveIfc()
export function legacyCompose(input: FixtureInput): { data: Uint8Array; native: boolean } {
  const { ifcBytes, values, newGuid } = input
  const catalogChanged = input.catalog !== undefined
  const planDirty = input.plans !== undefined
  const unitsChanged = input.units !== undefined
  const viewsChanged = input.views !== undefined

  const written = writeProject(ifcBytes, values, newGuid)
  const native = written.native
  // The catalog groups are rewritten only when the choice changed, so other files are left as they are
  const withCatalog = catalogChanged ? legacyWriteCatalog(written.data, input.catalog as string[]) : written.data
  // The scale and position set in the viewer are written into the plan references
  const withPlans = planDirty ? writePlanPlacements(withCatalog, input.plans as Record<string, PlanPlacement>) : withCatalog
  // The units are rewritten only when they changed
  const withUnits = unitsChanged ? writeUnits(withPlans, input.units as ProjectUnits, newGuid) : withPlans
  // The view settings are rewritten only when they changed
  const data = viewsChanged ? writeViews(withUnits, input.views as ViewConfig, newGuid) : withUnits
  return { data, native }
}

// Un generador de GlobalId reproducible: 22 caracteres válidos, distinto en cada llamada
export function deterministicGuid(): () => string {
  let n = 0
  return () => `G${String(++n).padStart(21, '0')}`
}

// Hallazgo de f-1: `writeCatalog` genera los GlobalId de los grupos del catálogo con el `newGuid` GLOBAL (ifcGuid.ts → crypto.getRandomValues), no con el
// inyectado; solo writeProject, writeUnits y writeViews reciben `newGuid`. Para comparar bytes hay que fijar AMBAS fuentes: el generador inyectado y
// crypto.getRandomValues (con semilla). No se modifica ningún generador: solo se controla desde la prueba.
export const SEED = 20261119
export function composeDeterministic(compose: (input: FixtureInput) => { data: Uint8Array; native: boolean }, input: Omit<FixtureInput, 'newGuid'>): { data: Uint8Array; native: boolean } {
  return withSeededRandom(SEED, () => compose({ ...input, newGuid: deterministicGuid() }))
}

export const FULL_VALUES: SetupValues = {
  projectName: 'Proyecto Reforma Straße ñ',
  projectNumber: 'P-2026-01',
  projectDescription: 'Descripción: ö ü ß ñ «comillas» y \'apóstrofo\'',
  buildingName: 'Edificio Ärztehaus',
  plotNumber: '42/7',
  coordinates: '40.4168, -3.7038',
  street: 'Calle Mayor 12',
  postalCity: '28013 Madrid',
  stateCountry: 'Madrid, España',
}

const SELECTED_CATALOG = ['410.0.1', '410.1.0', '430.4.3']
const CHANGED_UNITS: ProjectUnits = { length: 'm', area: 'ft2', volume: 'l', angle: 'rad' }
const CHANGED_VIEWS: ViewConfig = {
  defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } },
  views: { '400|L1': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: null, baseLevel: 'Erdgeschoss', topLevel: 'Dachgeschoss', locked: true } },
}

// El generador de proyectos escribe la hora actual en la cabecera del IFC (FILE_NAME): se fija para que los bytes de partida, y con ellos los
// hashes dorados, no dependan del reloj. Los escritores de composeIfc no leen el reloj.
export function frozenProject(): Uint8Array {
  return encodeText(decodeBytes(legacyProject()).replace(/'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}'/g, "'2026-11-19T00:00:00'"))
}

export interface FixtureCase {
  name: string
  input: Omit<FixtureInput, 'newGuid'>
}

// Las 16 combinaciones de (catálogo, planos, unidades, vistas) cambiados o no, con dos juegos de valores: ninguno y todos (con acentos)
export function fixtureCases(): FixtureCase[] {
  const ifcBytes = frozenProject()
  const refs = readPlanRefs(ifcBytes)
  const plans: Record<string, PlanPlacement> = Object.fromEntries(
    refs.map((ref, index) => [ref.id, { page: index === 0 ? 3 : null, scale: 0.0125 / (index + 1), offset: { x: 2.5 * (index + 1), y: -1 } }])
  )
  const cases: FixtureCase[] = []
  for (const valueSet of ['empty', 'full'] as const) {
    for (let mask = 0; mask < 16; mask++) {
      const name = `${valueSet}-${[mask & 1 ? 'catalog' : '', mask & 2 ? 'plans' : '', mask & 4 ? 'units' : '', mask & 8 ? 'views' : ''].filter(Boolean).join('+') || 'none'}`
      cases.push({
        name,
        input: {
          ifcBytes,
          values: valueSet === 'full' ? FULL_VALUES : {},
          ...(mask & 1 ? { catalog: SELECTED_CATALOG } : {}),
          ...(mask & 2 ? { plans } : {}),
          ...(mask & 4 ? { units: CHANGED_UNITS } : {}),
          ...(mask & 8 ? { views: CHANGED_VIEWS } : {}),
        },
      })
    }
  }
  // A catalog emptied by the person is a change too (an empty list is not «no change»)
  cases.push({ name: 'full-catalog-emptied', input: { ifcBytes, values: FULL_VALUES, catalog: [] } })
  return cases
}
