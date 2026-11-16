import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressOfPlace } from './geocode.ts'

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
