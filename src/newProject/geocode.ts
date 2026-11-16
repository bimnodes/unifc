// From a place on the map to an address, with Nominatim (OpenStreetMap's free geocoder, no key). Used when
// the user pastes a Google Maps link: the link gives a place, this gives the six address boxes.
// The mapping is pure (and tested); the two requests are thin.

import type { AddressParts } from './address.ts'

interface NominatimAddress {
  road?: string
  pedestrian?: string
  footway?: string
  path?: string
  square?: string
  residential?: string
  house_number?: string
  postcode?: string
  city?: string
  town?: string
  village?: string
  municipality?: string
  hamlet?: string
  suburb?: string
  state?: string
  region?: string
  country?: string
}

export interface NominatimPlace {
  address?: NominatimAddress
}

const first = (...values: (string | undefined)[]) => values.find(value => value !== undefined && value.trim() !== '')?.trim() ?? ''

// null: the place has no address worth offering (open sea, a mountain)
export function addressOfPlace(place: NominatimPlace | null | undefined): AddressParts | null {
  const found = place?.address
  if (!found) return null

  const address: AddressParts = {
    street: first(found.road, found.pedestrian, found.footway, found.path, found.square, found.residential),
    houseNumber: first(found.house_number),
    postalCode: first(found.postcode),
    city: first(found.city, found.town, found.village, found.municipality, found.hamlet, found.suburb),
    region: first(found.state, found.region),
    country: first(found.country),
  }

  return Object.values(address).some(value => value !== '') ? address : null
}

const BASE = 'https://nominatim.openstreetmap.org'

async function ask(path: string, language: string, signal?: AbortSignal): Promise<NominatimPlace | null> {
  const response = await fetch(`${BASE}/${path}&format=jsonv2&addressdetails=1&accept-language=${encodeURIComponent(language)}`, { signal })
  if (!response.ok) return null
  const body = (await response.json()) as NominatimPlace | NominatimPlace[]
  return Array.isArray(body) ? (body[0] ?? null) : body
}

// "lat,lng" -> the address there
export const reverseGeocode = (query: string, language: string, signal?: AbortSignal) => {
  const [lat, lng] = query.split(',')
  return ask(`reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18`, language, signal).then(addressOfPlace)
}

// The geocoder asks for no more than a request a second
const RETRY_PAUSE_MS = 1100

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

const search = (query: string, language: string, signal?: AbortSignal, countryCode?: string) =>
  ask(`search?q=${encodeURIComponent(query)}&limit=1${countryCode ? `&countrycodes=${encodeURIComponent(countryCode.toLowerCase())}` : ''}`, language, signal).then(addressOfPlace)

// A name or an address written out -> the address of the best match. The country code is where the user most
// likely is (from the browser's language), a preference and not a wall: when nothing is found there, the
// search goes on anywhere, so an address in another country is still found.
export async function searchGeocode(query: string, language: string, signal?: AbortSignal, countryCode?: string) {
  const found = await search(query, language, signal, countryCode)
  if (found !== null || !countryCode) return found

  await pause(RETRY_PAUSE_MS, signal)
  return search(query, language, signal)
}

const COORDINATES = /^-?\d{1,3}(?:\.\d+)?,-?\d{1,3}(?:\.\d+)?$/

// The address of the place a map target points at
export const addressOfTarget = (query: string, language: string, signal?: AbortSignal) =>
  COORDINATES.test(query) ? reverseGeocode(query, language, signal) : searchGeocode(query, language, signal)
