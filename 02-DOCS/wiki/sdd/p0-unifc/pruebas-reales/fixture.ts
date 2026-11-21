// P0 — fixture ficticio con la generación REAL de UniFC (generateProjectIfc). Sin datos de clientes.
import { generateProjectIfc } from '../../../../../src/newProject/generateProjectIfc.ts'
import { build } from '../../../../../src/newProject/levels.ts'
import { EMPTY_CONTACT } from '../../../../../src/newProject/journeyState.ts'
import { encodeText } from '../../../../../src/projectSetup/ifcSetup.ts'

// Subgrupos con nombre/código repetido bajo padres distintos (p.ej. 411 y 412 comparten líneas "Sonstiges"/"Entsorgung")
export const CATALOG_SELECTION = ['410.0.1', '410.0.2', '410.1.0', '420.0.0', '430.4.3', '490.6.1', '490.6.0']

export function legacyProject(catalog = CATALOG_SELECTION): string {
  return generateProjectIfc({
    name: 'Proyecto Sintético P0',
    language: 'de',
    levels: build(1, 2, 'de'),
    references: [
      { name: 'EG_Grundriss.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 2, scale: 0.0125, offset: { x: 2.5, y: -1.25 } } },
      { name: 'OG1_Grundriss.dxf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.002, offset: { x: 0, y: 4 } } },
      { name: "Gutachten d'Arc.docx", kind: 'attachment', levelName: 'Erdgeschoss' },
      { name: 'Modelo_Arquitectura.ifc', kind: 'linked-model' },
    ],
    team: [
      { ...EMPTY_CONTACT, role: 'client', roleLabel: 'Bauherr', name: 'Muster GmbH', city: 'Heidelberg', email: 'info@example.invalid' },
      { ...EMPTY_CONTACT, role: 'architect', roleLabel: 'Architekt', name: 'Büro Beispiel', phone: '+49 000 000' },
    ],
    catalog,
  })
}

export const legacyBytes = (catalog?: string[]) => encodeText(legacyProject(catalog))
