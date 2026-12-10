// Where to look for the shape of an Objekt that has none: links that open a web search in a new tab (no API, no key, nothing is sent until the person clicks).
// Only the words in the search box go to the search engine. The person downloads the IFC file there and adds it with «Add from an IFC file».
export type GeometrySourceId = 'mepcontent' | 'bimobject' | 'nbs' | 'bimsmith' | 'bimde' | 'maker' | 'web'

export interface GeometrySource {
  id: GeometrySourceId
  // A brand name, or null: the label is a text of the language (see texts.ts)
  label: string | null
  url: string
}

const ENGINE = 'https://www.google.com/search?q='

// A search restricted to one site: the portals have no public search address to rely on, the engine's `site:` does the same for all of them
const onSite = (domain: string): string => `site:${domain}`

const SOURCES: { id: GeometrySourceId; label: string | null; terms: (query: string) => string }[] = [
  { id: 'mepcontent', label: 'MEPcontent', terms: query => `${query} ${onSite('mepcontent.com')}` },
  { id: 'bimobject', label: 'BIMobject', terms: query => `${query} ${onSite('bimobject.com')}` },
  { id: 'nbs', label: 'NBS National BIM Library', terms: query => `${query} ${onSite('nationalbimlibrary.com')}` },
  { id: 'bimsmith', label: 'BIMsmith', terms: query => `${query} ${onSite('bimsmith.com')}` },
  { id: 'bimde', label: 'BIM Deutschland', terms: query => `${query} ${onSite('bimdeutschland.de')}` },
  { id: 'maker', label: null, terms: query => `${query} Hersteller BIM-Daten IFC Download` },
  { id: 'web', label: null, terms: query => `${query} IFC Download BIM` },
]

// The links for a search text; none while the text is empty
export function geometrySources(query: string): GeometrySource[] {
  const text = query.replace(/\s+/g, ' ').trim()
  if (text === '') return []
  return SOURCES.map(source => ({ id: source.id, label: source.label, url: ENGINE + encodeURIComponent(source.terms(text)) }))
}
