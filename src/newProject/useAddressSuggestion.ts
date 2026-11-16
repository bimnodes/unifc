// The grey suggestions of the first screen: once the typed address names a street or a place, the most
// likely place is looked up and the boxes still empty show what it would fill in. They change as the
// address is adjusted. Nothing is written until the user takes them.

import { useEffect, useState } from 'react'
import { lookupQuery, suggestionFor, userRegion, type AddressParts } from './address.ts'
import { searchGeocode } from './geocode.ts'
import type { JourneyState } from './journeyState.ts'

// Typing stops and then the question is asked: the public geocoder is not meant for a request per key
const PAUSE_MS = 1100

interface Answer {
  query: string
  suggestion: AddressParts | null
}

export function useAddressSuggestion(state: JourneyState, active: boolean): AddressParts | null {
  const [answer, setAnswer] = useState<Answer | null>(null)

  // Only while the map follows the boxes (a pasted link has its own offer)
  const query = active && state.mapSource === 'address' ? lookupQuery(state) : null
  const { street, houseNumber, postalCode, city, region, country, language } = state
  // Without a country typed, the user's own country is where a street is most likely
  const code = country.trim() === '' ? userRegion(navigator.languages ?? [navigator.language], language) : undefined

  useEffect(() => {
    if (query === null) return
    const typed: AddressParts = { street, houseNumber, postalCode, city, region, country }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchGeocode(query, language, controller.signal, code)
        .then(found => setAnswer({ query, suggestion: suggestionFor(typed, found) }))
        .catch(() => undefined)
    }, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, street, houseNumber, postalCode, city, region, country, language, code])

  // An answer to an address that is no longer the typed one is not shown
  return query !== null && answer?.query === query ? answer.suggestion : null
}
