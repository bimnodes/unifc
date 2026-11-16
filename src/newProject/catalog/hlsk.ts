// The HLSK catalog (KG DIN 276, group 400 "Technische Anlagen"): the groups, their subgroups and the
// services under each. The user picks what the project needs; the choice is written to the IFC as
// IfcGroup entities (see generateProjectIfc) and shown in the Structure section afterwards.
// Ids are paths ("410", "410.0", "410.0.3") so they stay the same as long as this list keeps its order.

export interface CatalogNode {
  id: string
  // DIN 276 cost group; empty for a service line, which has none of its own
  code: string
  name: string
  children: CatalogNode[]
}

type Spec = [code: string, name: string, services?: string[]]

const GROUPS: [code: string, name: string, subgroups: Spec[]][] = [
  [
    '410',
    'Abwasser-, Wasser- und Gasanlagen',
    [
      [
        '411',
        'Grundleitungen und Abläufe',
        [
          'Grundleitungen | Rohre und Zubehör - Kanalgrundrohr (KG-Rohr)',
          'Grundleitungen | Anschlüsse und Einbauten - Kanalgrundrohr (KG-Rohr)',
          'Grundleitungen | Rohre und Zubehör - Steinzeug',
          'Grundleitungen | Anschlüsse und Einbauten - Steinzeug',
          'Grundleitungen | Durchführungen',
          'Grundleitungen | Anschlüsse an Bestandsleitungen',
          'Kanal | Sammel- und Revisionsschächte (Kunststoff)',
          'Kanal | Sammel- und Revisionsschächte (Stahlbetonfertigteile)',
          'Kanal | Abläufe für Oberflächenwasser',
          'Kanalsanierung | Schlauchlinerverfahren',
          'Kanalsanierung | Offenes Verfahren',
        ],
      ],
      ['411', 'Abwasserleitungen'],
      ['411', 'Abwasserbehandlung- und Hebeanlagen'],
      ['412', 'Wasseranlagen Zentraltechnik'],
      [
        '412',
        'Wasseranlagen Verteilung',
        [
          'Trinkwasserverteilung | Rohrleitungen und Zubehör - Edelstahl',
          'Trinkwasserverteilung | Anschlüsse und Übergänge - Edelstahl',
          'Trinkwasserverteilung | Gewindefittings - Rotguss',
          'Trinkwasserverteilung | Armaturen und Zubehör - Rotguss',
          'Trinkwasserverteilung | Brandschott - Edelstahl',
          'Trinkwasserverteilung | Dämmung Rohrleitung - Mineralwolle',
          'Trinkwasserverteilung | Dämmung Rohrleitung - Elastomerschaum',
          'Trinkwasserverteilung | Befestigung und Schallschutz',
          'Trinkwasserverteilung | Hygienearmaturen',
        ],
      ],
      ['412', 'Wasseranlagen Sanitärräume'],
      [
        '412',
        'Abwasser-, Wasseranlagen, Sonstiges',
        [
          'Installationswände | Vorsatzschalen - Profilkonstruktion mit Gipsbeplankung',
          'Installationswände | Trennwände - Profilkonstruktion mit Gipsbeplankung',
          'Versorgungsleitungen | Entleeren, Spülen, Prüfen',
          'Entwässerungsleitungen | Fräsen, Spülen, Prüfen',
        ],
      ],
    ],
  ],
  [
    '420',
    'Wärmeversorgungsanlagen',
    [
      ['421', 'Wärmeerzeugungsanlagen'],
      ['422', 'Wärmeerzeugung Zentraltechnik'],
      ['422', 'Wärmeverteilung'],
      ['423', 'Heizflächen'],
      ['429', 'Sonstiges zu Wärmeversorgungsanlagen'],
    ],
  ],
  ['430', 'Lüftung- und Klimatechnik', []],
  ['470', 'Nutzungsspezifische und verfahrenstechnische Anlagen', []],
  [
    '490',
    'Sonstige Maßnahmen für technische Anlagen',
    [
      ['492', 'Gerüstarbeiten'],
      [
        '494',
        'Bauteilöffnungen und Durchbrüche erstellen',
        [
          'Öffnungen und Schlitze | Zum Freilegen von Rohrleitungen',
          'Öffnungen und Schlitze | Zum Verlegen von Rohrleitungen',
          'Demontage Trockenbau | Installationswände',
          'Demontage Trockenbau | Brandschutzplatten zur Leitungsbekleidung',
        ],
      ],
      [
        '494',
        'Demontage Abwasseranlagen',
        [
          'Demontage Entwässerungsleitungen und Zubehör | Kunststoff',
          'Demontage Entwässerungsleitungen und Zubehör | Gusseisen',
          'Demontage Entwässerungsleitungen und Zubehör | Steinzeug',
          'Demontage Entwässerungsleitungen und Zubehör | Faserzement - schadstoffbelastet',
          'Demontage Entwässerungsanlagen | Ein- und Abläufe',
          'Demontage Entwässerungsanlagen | Hebe- und Abwasserbehandlungsanlagen',
        ],
      ],
      [
        '494',
        'Demontage wasserführende Versorgungsanlagen',
        [
          'Demontage Rohrleitungen und Zubehör | Stahl',
          'Demontage Rohrleitungen und Zubehör | Kupfer',
          'Demontage Rohrleitungen und Zubehör | Kunststoff',
          'Demontage Apparate und Armaturen | schadstoffbelastet',
          'Demontage Rohrleitungen und Zubehör | Isolierung - Mineralwolle',
          'Demontage Rohrleitungen und Zubehör | Isolierung - Elastomerschaum',
          'Demontage | Sanitärobjekte',
          'Demontage | Heizflächen',
          'Demontage | Kaltwassergeräte',
        ],
      ],
      ['494', 'Demontage Lüftungsanlagen'],
      [
        '494',
        'Recycling-, Zwischendeponierung- und Entsorgungsarbeiten',
        ['Entsorgung | Nicht Schadstoffbelastete Abfälle', 'Entsorgung | Schadstoffbelastete Abfälle'],
      ],
      ['499', 'Sonstiges', ['Sonstiges | Revision und Dokumentation', 'Sonstiges | Stundenlohnarbeiten, Sonn- und Feiertagszuschläge']],
    ],
  ],
]

export const CATALOG_ROOT = { code: '400', name: 'Bauwerke - Technische Anlagen' }

export const CATALOG: CatalogNode[] = GROUPS.map(([code, name, subgroups]) => ({
  id: code,
  code,
  name,
  children: subgroups.map(([subCode, subName, services = []], s) => ({
    id: `${code}.${s}`,
    code: subCode,
    name: subName,
    children: services.map((service, i) => ({ id: `${code}.${s}.${i}`, code: '', name: service, children: [] })),
  })),
}))

const byId = new Map<string, CatalogNode>()
const parentOf = new Map<string, string>()
const index = (node: CatalogNode, parent?: string) => {
  byId.set(node.id, node)
  if (parent) parentOf.set(node.id, parent)
  node.children.forEach(child => index(child, node.id))
}
CATALOG.forEach(node => index(node))

export const catalogNode = (id: string) => byId.get(id)

// The node and everything below it
export function withDescendants(id: string): string[] {
  const node = byId.get(id)
  return node ? [id, ...node.children.flatMap(child => withDescendants(child.id))] : []
}

// What the user ticked, as a clean list: unknown ids dropped, a ticked node brings what is below it
export function normalizeCatalog(ids: string[]): string[] {
  return [...new Set(ids.flatMap(id => withDescendants(id)))]
}

// Ticking a node ticks all below it; unticking removes them. Returns the new list.
export function toggleCatalogNode(selected: string[], id: string): string[] {
  const all = withDescendants(id)
  if (all.length === 0) return selected
  const on = all.every(item => selected.includes(item))
  return on ? selected.filter(item => !all.includes(item)) : [...new Set([...selected, ...all])]
}

// 'all' when the node and all below it are ticked, 'some' when only part of it, 'none' otherwise
export function catalogState(selected: string[], id: string): 'all' | 'some' | 'none' {
  const all = withDescendants(id)
  const count = all.filter(item => selected.includes(item)).length
  return count === 0 ? 'none' : count === all.length ? 'all' : 'some'
}

// The nodes to write: every ticked one plus the ancestors that hold it, so the tree stays connected
export function nodesToWrite(selected: string[]): CatalogNode[] {
  const keep = new Set<string>()
  for (const id of normalizeCatalog(selected)) {
    let at: string | undefined = id
    while (at) {
      keep.add(at)
      at = parentOf.get(at)
    }
  }
  const out: CatalogNode[] = []
  const walk = (node: CatalogNode) => {
    if (!keep.has(node.id)) return
    out.push(node)
    node.children.forEach(walk)
  }
  CATALOG.forEach(walk)
  return out
}

export const parentId = (id: string) => parentOf.get(id)
