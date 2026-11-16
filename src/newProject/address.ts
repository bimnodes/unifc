// The address of the new project, asked in separate boxes and written to the editor's combined fields,
// and the place the map shows: from a pasted Google Maps link, or from what was typed. Pure functions.

export interface AddressParts {
  street: string
  houseNumber: string
  postalCode: string
  city: string
  region: string
  country: string
}

const clean = (value: string) => value.trim()
const joined = (parts: string[], separator: string) => parts.map(clean).filter(part => part !== '').join(separator)

// "Musterstraße 5"
export const streetLine = (address: AddressParts) => joined([address.street, address.houseNumber], ' ')
// "10115 Berlin"
export const postalCityLine = (address: AddressParts) => joined([address.postalCode, address.city], ' ')
// "Berlin, Deutschland"
export const stateCountryLine = (address: AddressParts) => joined([address.region, address.country], ', ')

// A place for the map: what to search for (an address or "lat,lng") and how close to look
export interface MapTarget {
  query: string
  zoom: number
}

// The country the user is in, from the languages of the browser (the region of "de-AT" is Austria), and
// failing that from the language of the app. It is only where the map starts.
const REGION_OF_LANGUAGE: Record<string, string> = { de: 'DE', es: 'ES', en: 'GB' }

// The region (ISO country code) of the user: from the browser languages, else from the app language
export function userRegion(browserLanguages: readonly string[], appLanguage: string): string {
  for (const tag of browserLanguages) {
    try {
      const region = new Intl.Locale(tag).region
      if (region) return region
    } catch {
      // not a language tag: look at the next one
    }
  }
  return REGION_OF_LANGUAGE[appLanguage] || 'DE'
}

export function userCountryTarget(browserLanguages: readonly string[], appLanguage: string): MapTarget {
  const region = userRegion(browserLanguages, appLanguage)

  let name = region
  try {
    name = new Intl.DisplayNames([appLanguage], { type: 'region' }).of(region) ?? region
  } catch {
    name = region
  }
  return { query: name, zoom: 5 }
}

// The closer the address, the closer the map: street 17, city 13, region 8, country 6
export function targetOfAddress(address: AddressParts): MapTarget | null {
  const street = streetLine(address)
  const postalCity = postalCityLine(address)
  const region = clean(address.region)
  const country = clean(address.country)

  const query = joined([street, postalCity, region, country], ', ')
  if (query === '') return null

  const zoom = street !== '' ? 17 : postalCity !== '' ? 13 : region !== '' ? 8 : 6
  return { query, zoom }
}

const COORDINATE = '(-?\\d{1,3}(?:\\.\\d+)?)'

const decode = (text: string): string => {
  const spaced = text.replace(/\+/g, ' ')
  try {
    return decodeURIComponent(spaced).trim()
  } catch {
    return spaced.trim()
  }
}

const validCoordinates = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180

function coordinates(lat: string, lng: string, zoom: number): MapTarget | null {
  const a = Number.parseFloat(lat)
  const b = Number.parseFloat(lng)
  return validCoordinates(a, b) ? { query: `${a},${b}`, zoom } : null
}

// Links that only redirect (maps.app.goo.gl/..., goo.gl/maps/...): the browser cannot follow them,
// so the full link has to be pasted
export function isShortMapsLink(text: string): boolean {
  return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\b/i.test(clean(text))
}

// The place a pasted Google Maps link (or plain "lat, lng") points at. null: not something the map can show.
export function targetOfLink(text: string): MapTarget | null {
  const value = clean(text)
  if (value === '' || isShortMapsLink(value)) return null

  const plain = new RegExp(`^${COORDINATE}\\s*,\\s*${COORDINATE}$`).exec(value)
  if (plain) return coordinates(plain[1], plain[2], 16)

  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  if (!/(^|\.)google\.[a-z.]+$/i.test(url.hostname) || !url.pathname.startsWith('/maps')) return null

  const full = decodeURIComponent(url.href.replace(/%(?![0-9a-f]{2})/gi, '%25'))

  // The pin itself (!3d..!4d..) is more exact than the centre of the view (@lat,lng,zoom)
  const pin = new RegExp(`!3d${COORDINATE}!4d${COORDINATE}`).exec(full)
  const view = new RegExp(`@${COORDINATE},${COORDINATE}(?:,(\\d+(?:\\.\\d+)?)z)?`).exec(full)
  const zoom = view?.[3] ? Math.min(20, Math.max(1, Math.round(Number.parseFloat(view[3])))) : 16

  if (pin) {
    const found = coordinates(pin[1], pin[2], zoom)
    if (found) return found
  }

  for (const key of ['q', 'query', 'll', 'destination']) {
    const param = url.searchParams.get(key)
    if (!param) continue
    const inQuery = new RegExp(`^${COORDINATE}\\s*,\\s*${COORDINATE}$`).exec(param.trim())
    if (inQuery) return coordinates(inQuery[1], inQuery[2], zoom)
    if (key === 'q' || key === 'query') return { query: param.trim(), zoom }
  }

  const named = /\/maps\/(?:place|search)\/([^/@?]+)/.exec(url.pathname)
  if (named) {
    const name = decode(named[1])
    if (name !== '' && !new RegExp(`^${COORDINATE}\\s*,\\s*${COORDINATE}$`).test(name)) return { query: name, zoom }
  }

  return view ? coordinates(view[1], view[2], zoom) : null
}

// The embeddable map for a target (the public embed of Google Maps, no key needed)
export function embedUrl(target: MapTarget): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(target.query)}&z=${target.zoom}&output=embed`
}

export type MapSource = 'link' | 'address'

// What the map shows: what the user touched last (the link or the address), the other if that one has
// nothing to show, and the user's country when there is nothing at all
export function mapTarget(link: string, address: AddressParts, source: MapSource, fallback: MapTarget): MapTarget {
  const fromLink = targetOfLink(link)
  const fromAddress = targetOfAddress(address)
  return (source === 'link' ? (fromLink ?? fromAddress) : (fromAddress ?? fromLink)) ?? fallback
}

// What the typed address leaves open, taken from the place it most likely means: only the boxes that are
// still empty get a suggestion (the others are empty here). null when there is nothing to suggest.
export function suggestionFor(typed: AddressParts, found: AddressParts | null): AddressParts | null {
  if (!found) return null
  const suggestion: AddressParts = { ...EMPTY_ADDRESS }
  let any = false
  for (const key of Object.keys(EMPTY_ADDRESS) as (keyof AddressParts)[]) {
    if (clean(typed[key]) === '' && clean(found[key]) !== '') {
      suggestion[key] = clean(found[key])
      any = true
    }
  }
  return any ? suggestion : null
}

export const EMPTY_ADDRESS: AddressParts = { street: '', houseNumber: '', postalCode: '', city: '', region: '', country: '' }

// A typed address is worth looking up once it names a street or a place (not just a country or a region)
export function lookupQuery(address: AddressParts): string | null {
  const street = streetLine(address)
  const postalCity = postalCityLine(address)
  if (clean(address.street).length < 3 && postalCity.length < 3) return null
  return joined([street, postalCity, address.region, address.country], ', ')
}

// The number suggested for a street the user has typed and given no number to
export const DEFAULT_HOUSE_NUMBER = '1'

// The grey suggestions: what the most likely place says for the empty boxes, and a house number of 1 for
// a typed street without one. null when there is nothing to suggest.
export function buildSuggestion(typed: AddressParts, found: AddressParts | null): AddressParts | null {
  const suggestion = suggestionFor(typed, found) ?? { ...EMPTY_ADDRESS }
  if (clean(typed.street) !== '' && clean(typed.houseNumber) === '' && suggestion.houseNumber === '') {
    suggestion.houseNumber = DEFAULT_HOUSE_NUMBER
  }
  return Object.values(suggestion).some(value => value !== '') ? suggestion : null
}
