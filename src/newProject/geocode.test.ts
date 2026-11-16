import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressOfPlace, searchGeocode } from './geocode.ts'

test('a place with a full address fills the six boxes', () => {
  const address = addressOfPlace({
    address: { road: 'Marienplatz', house_number: '1', postcode: '80331', city: 'München', state: 'Bayern', country: 'Deutschland' },
  })
  assert.deepEqual(address, { street: 'Marienplatz', houseNumber: '1', postalCode: '80331', city: 'München', region: 'Bayern', country: 'Deutschland' })
})

test('the city comes from the first of city, town, village and so on; the street from road, pedestrian, square', () => {
  assert.equal(addressOfPlace({ address: { town: 'Garmisch', village: 'x' } })?.city, 'Garmisch')
  assert.equal(addressOfPlace({ address: { village: 'Oberammergau' } })?.city, 'Oberammergau')
  assert.equal(addressOfPlace({ address: { pedestrian: 'Fußgängerzone', square: 'Platz' } })?.street, 'Fußgängerzone')
  assert.equal(addressOfPlace({ address: { square: 'Rathausplatz' } })?.street, 'Rathausplatz')
})

test('boxes the place does not give stay empty, and blank values are ignored', () => {
  const address = addressOfPlace({ address: { road: '  ', city: 'Köln', country: 'Deutschland' } })
  assert.deepEqual(address, { street: '', houseNumber: '', postalCode: '', city: 'Köln', region: '', country: 'Deutschland' })
})

test('a place with no address gives nothing to offer', () => {
  assert.equal(addressOfPlace(null), null)
  assert.equal(addressOfPlace({}), null)
  assert.equal(addressOfPlace({ address: {} }), null)
})

// The geocoder with a canned answer per request: what was asked is kept to see how it was asked
async function withFetch<T>(answers: unknown[][], run: () => Promise<T>): Promise<{ result: T; urls: string[] }> {
  const real = globalThis.fetch
  const urls: string[] = []
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url))
    return { ok: true, json: async () => answers[urls.length - 1] ?? [] }
  }) as unknown as typeof fetch

  try {
    return { result: await run(), urls }
  } finally {
    globalThis.fetch = real
  }
}

const BERLIN = { address: { road: 'Kurfürstendamm', city: 'Berlin', country: 'Deutschland' } }

test('the country of the user is tried first, and an address elsewhere is still found', async () => {
  const { result, urls } = await withFetch([[], [BERLIN]], () => searchGeocode('Kurfürstendamm', 'es', undefined, 'ES'))

  assert.equal(result?.city, 'Berlin')
  assert.equal(urls.length, 2)
  assert.ok(urls[0].includes('countrycodes=es'))
  assert.ok(!urls[1].includes('countrycodes'))
})

test('an address found in the country of the user needs no second search', async () => {
  const { result, urls } = await withFetch([[BERLIN]], () => searchGeocode('Kurfürstendamm', 'de', undefined, 'DE'))

  assert.equal(result?.city, 'Berlin')
  assert.equal(urls.length, 1)
})

test('without a country there is one search only', async () => {
  const { result, urls } = await withFetch([[]], () => searchGeocode('Nirgendwo', 'de'))

  assert.equal(result, null)
  assert.equal(urls.length, 1)
})
