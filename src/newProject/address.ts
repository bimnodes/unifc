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

// Where the map looks before anything is known
export const DEFAULT_TARGET: MapTarget = { query: 'Deutschland', zoom: 6 }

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

// What the map shows: a valid link wins, then the typed address, then the default view
export function mapTarget(link: string, address: AddressParts): MapTarget {
  return targetOfLink(link) ?? targetOfAddress(address) ?? DEFAULT_TARGET
}
