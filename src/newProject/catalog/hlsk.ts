// The HLSK catalog (KG DIN 276, group 400 "Technische Anlagen"): the groups, their subgroups and the
// services under each. The user picks what the project needs (in the journey or later in Structure);
// the choice is written to the IFC as IfcGroup entities (see catalogIfc.ts).
// Ids are paths ("400", "410", "410.0", "410.0.3") so they stay the same as long as this list keeps its order.

export interface CatalogNode {
  id: string
  // DIN 276 cost group; empty for a service line, which has none of its own
  code: string
  name: string
  children: CatalogNode[]
}

// A service line is written "Topic | Detail"; several lines of one topic share the first part
const lines = (topic: string, ...details: string[]) => details.map(detail => `${topic} | ${detail}`)

type Spec = [code: string, name: string, services: string[]]

const GROUPS: [code: string, name: string, subgroups: Spec[]][] = [
  [
    '410',
    'Abwasser-, Wasser- und Gasanlagen',
    [
      [
        '411',
        'Grundleitungen und Abläufe',
        [
          ...lines('Grundleitungen', 'Rohre und Zubehör - Kanalgrundrohr (KG-Rohr)', 'Anschlüsse und Einbauten - Kanalgrundrohr (KG-Rohr)', 'Rohre und Zubehör - Steinzeug', 'Anschlüsse und Einbauten - Steinzeug', 'Durchführungen', 'Anschlüsse an Bestandsleitungen'),
          ...lines('Kanal', 'Sammel- und Revisionsschächte (Kunststoff)', 'Sammel- und Revisionsschächte (Stahlbetonfertigteile)', 'Abläufe für Oberflächenwasser'),
          ...lines('Kanalsanierung', 'Schlauchlinerverfahren', 'Offenes Verfahren'),
        ],
      ],
      [
        '411',
        'Abwasserleitungen',
        [
          ...lines('Regenwasser mit erhöhtem Schallschutz', 'Entwässerungsleitung und Zubehör - PE verschweißt', 'Anschlüsse und Übergänge - PE verschweißt'),
          ...lines('Industrie- und Laborabwasser', 'Entwässerungsleitung und Zubehör - PE verschweißt', 'Anschlüsse und Übergänge - PE verschweißt'),
          ...lines('Schmutzwasser mit erhöhtem Schallschutz', 'Entwässerungsleitung und Zubehör - PE Spannverbinder', 'Anschlüsse und Übergänge - PE Spannverbinder'),
          ...lines('Schmutzwasser', 'Entwässerungsleitung und Zubehör - PP Stecksystem', 'Anschlüsse und Übergänge - PP Stecksystem', 'Brandschott - PE und PP'),
          'Kondensat | Entwässerungsleitung und Zubehör',
          'Schmutzwasser | Befestigung und Schallschutz',
        ],
      ],
      [
        '411',
        'Abwasserbehandlung- und Hebeanlagen',
        [
          'Industrie- und Laborabwasser | Hebeanlage',
          ...lines('Schmutzwasser', 'Hebeanlage - fäkalienfrei', 'Hebeanlage - für Fäkalien'),
          ...lines('Regenwasser', 'Hebeanlage', 'Rückhaltung'),
          'Schmutzwasser | Abscheideranlagen',
        ],
      ],
      [
        '412',
        'Wasseranlagen Zentraltechnik',
        [
          ...lines('Trinkwasserzentraltechnik', 'Hausanschlussarmaturen', 'Wasserverteiler'),
          'Wasseraufbereitungsanlage | Enthärtungsanlagen',
          ...lines('Pumpenanlage', 'Druckerhöhung', 'Trinkwassertrennstation'),
        ],
      ],
      [
        '412',
        'Wasseranlagen Verteilung',
        lines('Trinkwasserverteilung', 'Rohrleitungen und Zubehör - Edelstahl', 'Anschlüsse und Übergänge - Edelstahl', 'Gewindefittings - Rotguss', 'Armaturen und Zubehör - Rotguss', 'Brandschott - Edelstahl', 'Dämmung Rohrleitung - Mineralwolle', 'Dämmung Rohrleitung - Elastomerschaum', 'Befestigung und Schallschutz', 'Hygienearmaturen'),
      ],
      [
        '412',
        'Wasseranlagen Sanitärräume',
        [
          ...lines('Sanitärraum', 'Anbindeleitung und Zubehör - Mehrschichtverbund', 'Anschlüsse und Übergänge - Mehrschichtverbund'),
          ...lines('Sanitärobjekte und Zubehör', 'Badezimmer', 'Küche', 'Reinigungs- und Technikraumausstattung', 'Laborausstattung', 'Dezentrale Warmwassererzeugung'),
        ],
      ],
      [
        '412',
        'Abwasser-, Wasseranlagen, Sonstiges',
        [
          ...lines('Installationswände', 'Vorsatzschalen - Profilkonstruktion mit Gipsbeplankung', 'Trennwände - Profilkonstruktion mit Gipsbeplankung'),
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
      [
        '421',
        'Wärmeerzeugungsanlagen',
        [
          ...lines('Wärmeerzeuger', 'Luft-Wasser-Wärmepumpe und Zubehör', 'Pelletkessel und Zubehör'),
          ...lines('Zentrale Wassererwärmungsanlage', 'Trinkwasserspeicher', 'Frischwasser-Station', 'Hygiene Speicher'),
        ],
      ],
      ['422', 'Wärmeerzeugung Zentraltechnik', lines('Wärmezentraltechnik', 'Heizkreisverteiler', 'Pufferspeicher', 'Hydraulische Weiche', 'Druckhaltung', 'Entgasung', 'Nachspeiseeinrichtung', 'Wärmemengenzähler')],
      ['422', 'Wärmeverteilung', lines('Wärmeverteilung', 'Rohrleitung und Zubehör - C-Stahl', 'Anschlüsse und Übergänge - C-Stahl', 'Armaturen und Zubehör - Rotguss', 'Brandschott - C-Stahl', 'Isolierung Rohrleitung - C-Stahl', 'Befestigung und Schallschutz')],
      [
        '423',
        'Heizflächen',
        [...lines('Heizkörper', 'Flachheizkörper', 'Röhrenheizkörper'), ...lines('Fußbodenheizung', 'Nasssystem', 'Trockensystem'), ...lines('Deckenheizung', 'Deckenstrahlplatten', 'Trockenbausystem')],
      ],
      ['429', 'Sonstiges zu Wärmeversorgungsanlagen', lines('Wärmeerzeugungsanlagen', 'Füllen, Prüfen, Reinigen', 'Messen, Dokumentieren, Einregulieren')],
    ],
  ],
  [
    '430',
    'Lüftung- und Klimatechnik',
    [
      [
        '431',
        'Kompaktlüftungsgeräte und Ventilatoren',
        [...lines('Kompaktlüftungsgerät', 'Zentral - H / K / B / E', 'Dezentral H / K / B / E'), ...lines('Ventilatoren', 'Zentral - ZUL / ABL', 'Dezentral', 'Entrauchung')],
      ],
      ['431', 'Umluftanlagen', lines('Umluftgerät', 'Zentral - H / K / B / E', 'Dezentral H / K / B / E')],
      [
        '431',
        'Luftverteilung - Rechteckig',
        lines('Luftverteilung', 'Rechteckige Kanäle und Formteile - verzinktes Stahlblech', 'Rechteckige Einbauten und Schalldämpfer', 'Rechteckige Brand- und Rauchschutzeinbauten', 'Dämmung für Rechteckige Kanäle', 'Befestigung und Schallschutz für Rechteckige Kanäle'),
      ],
      [
        '431',
        'Luftverteilung - Rund (Stahlverzinkt)',
        lines('Luftverteilung', 'Runde Kanäle und Formteile - stahlverzinkt', 'Runde Einbauten und Schalldämpfer', 'Runde Brand- und Rauchschutzeinbauten', 'Isolierung für Runde Kanäle', 'Befestigung und Schallschutz für Runde Kanäle'),
      ],
      [
        '431',
        'Luftverteilung - Rund (Kunststoff)',
        lines('Luftverteilung', 'Runde Kanäle und Formteile - PP', 'Runde Einbauten und Schalldämpfer', 'Runde Brand- und Rauchschutzeinbauten', 'Isolierung für Runde Kanäle', 'Befestigung und Schallschutz für Runde Kanäle'),
      ],
      ['431', 'Luftdurchlässe', lines('Luftdurchlässe', 'Lüftungsgitter', 'Tellerventile', 'Drallauslässe', 'Induktionsauslässe', 'Wetterschutzgitter', 'Geräte und Anschlüsse')],
      ['432', 'Teilklimaanlagen', lines('RLT Gerät', 'Zentral - HK / HKB / HKE / HBE / KBE - AUL / MIL / UML', 'Dezentral HK / HKB / HKE / HBE / KBE - AUL / MIL / UML')],
      ['433', 'Klimaanlagen', lines('RLT Gerät', 'Zentral - HKBE - AUL / MIL / UML', 'Dezentral - HKBE - AUL / MIL / UML')],
      [
        '434',
        'Kälteerzeugung',
        lines('Kälteerzeuger', 'Luftgekühlter-Kompakt-Flüssigkeitskühlsatz', 'Wassergekühlter-Kompakt-Flüssigkeitskühlsatz', 'Luftgekühlter Verflüssiger und Luftgekühlter Direktverdampfer', 'Wassergekühlt Verflüssiger und Luftgekühlter Direktverdampfer'),
      ],
      ['434', 'Kälteerzeugung Zentraltechnik', lines('Kältezentraltechnik', 'Kaltwasserverteiler', 'Kaltwasser-Pufferspeicher', 'Nachspeiseeinrichtung', 'Kältemengenzähler')],
      [
        '434',
        'Kälteverteilung',
        [
          ...lines('Kühlwasserverteilung', 'Rohrleitung und Zubehör - C-Stahl', 'Anschlüsse und Übergänge - C-Stahl', 'Armaturen und Zubehör - Rotguss', 'Brandschott - C-Stahl', 'Dämmung Rohrleitung - C-Stahl', 'Befestigung und Schallschutz'),
          ...lines('Kältemittelverteilung', 'Rohrleitungen und Zubehör - Kupfer', 'Brandschott - Kupfer', 'Befestigung und Schallschutz'),
        ],
      ],
      [
        '439',
        'Sonstiges zu Lüftung- und Klimatechnik',
        [
          ...lines('Lüftungsdecke', 'Küchenabluft', 'Quelluftauslässe'),
          ...lines('Kühldecke', 'Geschlossenes System', 'Deckenstrahlplatte'),
          'Lüftungs- und Klimatechnik | Messen, Dokumentieren, Einregulieren',
          'Kälteverteilung | Entleeren, Spülen, Prüfen',
          'Kältemittelverteilung | Füllen, Prüfen, Entleeren',
        ],
      ],
    ],
  ],
  [
    '470',
    'Nutzungsspezifische und verfahrenstechnische Anlagen',
    [
      ['471', 'Küchentechnische Anlagen', ['Geschirrspüleinrichtung | Geräte und Zubehör', 'Großkücheneinrichtungen | Geräte und Zubehör']],
      ['472', 'Wäscherei-, Reinigungs- und badetechnische Anlagen', ['Wäschereianlagen | Geräte und Zubehör', 'Sterilisationsanlagen | Geräte und Zubehör']],
      [
        '473',
        'Druckluftversorgungsanlagen',
        [
          'Drucklufterzeuger | Kompressoren und Zubehör',
          'Druckluftzentraltechnik | Trockner, Druckluftspeicher, Kondensataufbereitung',
          ...lines('Druckluftverteilung', 'Rohrleitung und Zubehör - Kupfer', 'Rohrleitung und Zubehör - Edelstahl', 'Anschlüsse und Übergänge', 'Armaturen und Zubehör', 'Brandschott', 'Befestigung und Schallschutz', 'Entnahmearmaturen'),
        ],
      ],
      [
        '473',
        'Versorgungsanlagen für technische Gase',
        ['Gasversorgungsanlagen | Anschlussarmaturen für Gasflaschen', ...lines('Gasverteilung', 'Rohrleitung und Zubehör - Kupfer', 'Armaturen und Zubehör', 'Brandschott', 'Befestigung und Schallschutz', 'Entnahmearmaturen')],
      ],
      [
        '473',
        'VE-Wasser-Versorgungsanlagen',
        [
          'Entsalzungsanlagen | Umkehrosmoseanlage',
          'VE-Wasser-Zentraltechnik | Zirkulationspumpe, UV-Lampen und Zubehör',
          ...lines('VE-Wasseranlagen Verteilung', 'Rohrleitung und Zubehör - Edelstahl', 'Armaturen und Zubehör', 'Brandschott', 'Befestigung und Schallschutz', 'Entnahmearmaturen'),
        ],
      ],
      [
        '475',
        'Löschwasseranlagen',
        [
          'Löschwasserbereitstellung | Druckerhöhungsanlage, Trennstation und Vorhaltevolumen',
          ...lines('Löschwasserverteilung', 'Rohrleitung und Zubehör - Edelstahl', 'Armaturen und Zubehör', 'Brandschott', 'Befestigung und Schallschutz', 'Entnahme- und Anschlussarmaturen'),
        ],
      ],
    ],
  ],
  [
    '490',
    'Sonstige Maßnahmen für technische Anlagen',
    [
      ['492', 'Gerüstarbeiten', lines('Gerüst', 'Fahrbares Gerüst', 'Fassaden Gerüst', 'Raum Gerüst')],
      [
        '494',
        'Bauteilöffnungen und Durchbrüche erstellen',
        [...lines('Öffnungen und Schlitze', 'Zum Freilegen von Rohrleitungen', 'Zum Verlegen von Rohrleitungen'), ...lines('Demontage Trockenbau', 'Installationswände', 'Brandschutzplatten zur Leitungsbekleidung')],
      ],
      [
        '494',
        'Demontage Abwasseranlagen',
        [
          ...lines('Demontage Entwässerungsleitungen und Zubehör', 'Kunststoff', 'Gusseisen', 'Steinzeug', 'Faserzement - schadstoffbelastet'),
          ...lines('Demontage Entwässerungsanlagen', 'Ein- und Abläufe', 'Hebe- und Abwasserbehandlungsanlagen'),
        ],
      ],
      [
        '494',
        'Demontage wasserführende Versorgungsanlagen',
        [
          ...lines('Demontage Rohrleitungen und Zubehör', 'Stahl', 'Kupfer', 'Kunststoff'),
          'Demontage Apparate und Armaturen | schadstoffbelastet',
          ...lines('Demontage Rohrleitungen und Zubehör', 'Isolierung - Mineralwolle', 'Isolierung - Elastomerschaum'),
          ...lines('Demontage', 'Sanitärobjekte', 'Heizflächen', 'Kaltwassergeräte'),
        ],
      ],
      [
        '494',
        'Demontage Lüftungsanlagen',
        [
          ...lines('Demontage Lüftungsgeräte und Zubehör', 'Zentralgeräte', 'Dezentrale Geräte'),
          'Demontage Luftleitung | Rechteckig',
          'Demontage Isolierung Luftleitung | Rechteckig',
          'Demontage Luftleitung | Rund',
          'Demontage Isolierung Luftleitung | Rund',
          'Demontage Luftleitung | Rechteckig - Schadstoffbelastet',
          ...lines('Demontage Lüftungsanlagen', 'Schalldämpfer, Durchlässe und sonstige Einbauten', 'Schalldämpfer, Durchlässe und sonstige Einbauten - schadstoffbelastet'),
        ],
      ],
      ['494', 'Recycling-, Zwischendeponierung- und Entsorgungsarbeiten', lines('Entsorgung', 'Nicht Schadstoffbelastete Abfälle', 'Schadstoffbelastete Abfälle')],
      ['499', 'Sonstiges', lines('Sonstiges', 'Revision und Dokumentation', 'Stundenlohnarbeiten, Sonn- und Feiertagszuschläge')],
    ],
  ],
]

const group = (id: string, code: string, name: string, children: CatalogNode[]): CatalogNode => ({ id, code, name, children })

// The whole catalog: 400 on top, then the groups, the subgroups and the service lines
export const CATALOG_TREE: CatalogNode = group(
  '400',
  '400',
  'Bauwerke - Technische Anlagen',
  GROUPS.map(([code, name, subgroups]) =>
    group(
      code,
      code,
      name,
      subgroups.map(([subCode, subName, services], s) =>
        group(
          `${code}.${s}`,
          subCode,
          subName,
          services.map((service, i) => group(`${code}.${s}.${i}`, '', service, []))
        )
      )
    )
  )
)

// How a node is named in the IFC and on screen
export const catalogLabel = (node: CatalogNode) => (node.code ? `${node.code} ${node.name}` : node.name)

const byId = new Map<string, CatalogNode>()
const parentOf = new Map<string, string>()
const index = (node: CatalogNode, parent?: string) => {
  byId.set(node.id, node)
  if (parent) parentOf.set(node.id, parent)
  node.children.forEach(child => index(child, node.id))
}
index(CATALOG_TREE)

export const catalogNode = (id: string) => byId.get(id)
export const parentId = (id: string) => parentOf.get(id)

// The node and everything below it
export function withDescendants(id: string): string[] {
  const node = byId.get(id)
  return node ? [id, ...node.children.flatMap(child => withDescendants(child.id))] : []
}

// A service line is a node with nothing below it
export const isService = (id: string) => (byId.get(id)?.children.length ?? 1) === 0

// The service lines under a node (the node itself when it is one)
export const leavesOf = (id: string): string[] => withDescendants(id).filter(isService)

// What the user ticked is always a list of service lines; a group or subgroup id stands for its lines.
// Unknown ids are dropped.
export function normalizeCatalog(ids: string[]): string[] {
  return [...new Set(ids.flatMap(id => leavesOf(id)))]
}

// Ticking a node ticks all the lines below it, unless they all are ticked already: then it unticks them
export function toggleCatalogNode(selected: string[], id: string): string[] {
  const leaves = leavesOf(id)
  if (leaves.length === 0) return selected
  const on = leaves.every(item => selected.includes(item))
  return on ? selected.filter(item => !leaves.includes(item)) : [...new Set([...selected, ...leaves])]
}

// 'all' when every line below the node is ticked, 'some' when only part of them, 'none' otherwise
export function catalogState(selected: string[], id: string): 'all' | 'some' | 'none' {
  const leaves = leavesOf(id)
  const count = leaves.filter(item => selected.includes(item)).length
  return count === 0 ? 'none' : count === leaves.length ? 'all' : 'some'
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
  walk(CATALOG_TREE)
  return out
}

// The ids that the groups read from an IFC stand for. A group that carries its identity (`nodeId`, already resolved by the reader from the Description of the
// group: a catalogNodeId or the path older files wrote) stands for that node, whatever its name says. A group without one (a file from before, or from another
// tool) is matched by name: names repeat under different parents, so it is matched among the children of the node its own parent matched.
export function matchCatalog(roots: { name: string; nodeId?: string; children: unknown[] }[]): string[] {
  type Read = { name: string; nodeId?: string; children: Read[] }
  const found: string[] = []

  const walk = (read: Read, node: CatalogNode) => {
    if (node.children.length === 0) found.push(node.id)
    for (const child of read.children) {
      const match = (child.nodeId === undefined ? undefined : byId.get(child.nodeId)) ?? node.children.find(candidate => catalogLabel(candidate) === child.name)
      if (match) walk(child, match)
    }
  }

  for (const root of roots as Read[]) {
    const match = (root.nodeId === undefined ? undefined : byId.get(root.nodeId)) ?? (root.name === catalogLabel(CATALOG_TREE) ? CATALOG_TREE : undefined)
    if (match) walk(root, match)
  }
  return found
}
