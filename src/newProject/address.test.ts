import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  embedUrl,
  isShortMapsLink,
  mapTarget,
  postalCityLine,
  stateCountryLine,
  streetLine,
  targetOfAddress,
  targetOfLink,
  buildSuggestion,
  lookupQuery,
  suggestionFor,
  userCountryTarget,
  userRegion,
  type AddressParts,
  type MapTarget,
} from './address.ts'

const EMPTY: AddressParts = { street: '', houseNumber: '', postalCode: '', city: '', region: '', country: '' }
const address = (patch: Partial<AddressParts>): AddressParts => ({ ...EMPTY, ...patch })

test('the separate boxes become the three combined lines of the editor', () => {
  const full = address({ street: ' Musterstraße ', houseNumber: '5', postalCode: '10115', city: 'Berlin', region: 'Berlin', country: 'Deutschland' })
  assert.equal(streetLine(full), 'Musterstraße 5')
  assert.equal(postalCityLine(full), '10115 Berlin')
  assert.equal(stateCountryLine(full), 'Berlin, Deutschland')
})

test('a half-filled address leaves no stray spaces or commas', () => {
  assert.equal(streetLine(address({ houseNumber: '5' })), '5')
  assert.equal(postalCityLine(address({ city: 'Köln' })), 'Köln')
  assert.equal(stateCountryLine(address({ country: 'Österreich' })), 'Österreich')
  assert.equal(streetLine(EMPTY), '')
})

test('the map looks closer the more of the address is known', () => {
  assert.equal(targetOfAddress(EMPTY), null)
  assert.deepEqual(targetOfAddress(address({ country: 'Deutschland' })), { query: 'Deutschland', zoom: 6 })
  assert.deepEqual(targetOfAddress(address({ region: 'Bayern', country: 'Deutschland' })), { query: 'Bayern, Deutschland', zoom: 8 })
  assert.deepEqual(targetOfAddress(address({ postalCode: '80331', city: 'München' })), { query: '80331 München', zoom: 13 })
  assert.deepEqual(targetOfAddress(address({ street: 'Marienplatz', houseNumber: '1', city: 'München' })), { query: 'Marienplatz 1, München', zoom: 17 })
})

test('a link with the pin and the view gives the pin, at the zoom of the view', () => {
  const link = 'https://www.google.com/maps/place/Marienplatz/@48.1374,11.5755,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d48.137154!4d11.576124'
  assert.deepEqual(targetOfLink(link), { query: '48.137154,11.576124', zoom: 17 })
})

test('a link with only the view gives the centre of the view', () => {
  assert.deepEqual(targetOfLink('https://www.google.com/maps/@52.5200,13.4050,15z'), { query: '52.52,13.405', zoom: 15 })
  assert.deepEqual(targetOfLink('https://www.google.de/maps/@52.5,13.4,14.5z'), { query: '52.5,13.4', zoom: 15 })
})

test('links by place name, search text or q= give the text', () => {
  assert.deepEqual(targetOfLink('https://www.google.com/maps/place/Brandenburger+Tor,+Pariser+Platz,+Berlin'), { query: 'Brandenburger Tor, Pariser Platz, Berlin', zoom: 16 })
  assert.deepEqual(targetOfLink('https://www.google.com/maps/search/Rathaus+K%C3%B6ln'), { query: 'Rathaus Köln', zoom: 16 })
  assert.deepEqual(targetOfLink('https://maps.google.com/maps?q=Dom+K%C3%B6ln'), { query: 'Dom Köln', zoom: 16 })
})

test('a link with q=lat,lng or ll= gives those coordinates', () => {
  assert.deepEqual(targetOfLink('https://www.google.com/maps?q=50.9413,6.9583'), { query: '50.9413,6.9583', zoom: 16 })
  assert.deepEqual(targetOfLink('https://www.google.com/maps?ll=50.9,6.9&z=12'), { query: '50.9,6.9', zoom: 16 })
})

test('plain coordinates are accepted, with or without a space', () => {
  assert.deepEqual(targetOfLink('48.1374, 11.5755'), { query: '48.1374,11.5755', zoom: 16 })
  assert.deepEqual(targetOfLink('-33.8688,151.2093'), { query: '-33.8688,151.2093', zoom: 16 })
})

test('a link without the scheme still works; anything that is not a Google Maps link does not', () => {
  assert.deepEqual(targetOfLink('www.google.com/maps/@52.5,13.4,15z'), { query: '52.5,13.4', zoom: 15 })
  assert.equal(targetOfLink(''), null)
  assert.equal(targetOfLink('hola'), null)
  assert.equal(targetOfLink('https://example.com/maps/@52.5,13.4,15z'), null)
  assert.equal(targetOfLink('https://www.google.com/search?q=berlin'), null)
  assert.equal(targetOfLink('999,999'), null)
})

test('short links are recognised, because the browser cannot follow them', () => {
  assert.equal(isShortMapsLink('https://maps.app.goo.gl/AbCdEf123'), true)
  assert.equal(isShortMapsLink('goo.gl/maps/xyz'), true)
  assert.equal(isShortMapsLink('https://www.google.com/maps/@1,2,3z'), false)
  assert.equal(targetOfLink('https://maps.app.goo.gl/AbCdEf123'), null)
})

const HOME: MapTarget = { query: 'Deutschland', zoom: 5 }

test('what the map shows: the last thing touched, the other if that has nothing, else the home country', () => {
  const typed = address({ city: 'Hamburg' })
  assert.deepEqual(mapTarget('', EMPTY, 'address', HOME), HOME)
  assert.deepEqual(mapTarget('', typed, 'address', HOME), { query: 'Hamburg', zoom: 13 })
  assert.deepEqual(mapTarget('48.1,11.5', typed, 'link', HOME), { query: '48.1,11.5', zoom: 16 })
  assert.deepEqual(mapTarget('48.1,11.5', typed, 'address', HOME), { query: 'Hamburg', zoom: 13 })
  assert.deepEqual(mapTarget('no es un enlace', typed, 'link', HOME), { query: 'Hamburg', zoom: 13 })
  assert.deepEqual(mapTarget('48.1,11.5', EMPTY, 'address', HOME), { query: '48.1,11.5', zoom: 16 })
})

test('the map starts on the country of the user: the region of the browser language, else the app language', () => {
  assert.deepEqual(userCountryTarget(['de-AT', 'en'], 'de'), { query: 'Österreich', zoom: 5 })
  assert.deepEqual(userCountryTarget(['en', 'es-MX'], 'es'), { query: 'México', zoom: 5 })
  assert.deepEqual(userCountryTarget(['en-US'], 'en'), { query: 'United States', zoom: 5 })
  assert.deepEqual(userCountryTarget(['de'], 'de'), { query: 'Deutschland', zoom: 5 })
  assert.deepEqual(userCountryTarget(['es'], 'es'), { query: 'España', zoom: 5 })
  assert.deepEqual(userCountryTarget([], 'en'), { query: 'United Kingdom', zoom: 5 })
  assert.deepEqual(userCountryTarget(['???'], 'de'), { query: 'Deutschland', zoom: 5 })
})

test('the embed address is encoded', () => {
  assert.equal(embedUrl({ query: 'Marienplatz 1, München', zoom: 17 }), 'https://www.google.com/maps?q=Marienplatz%201%2C%20M%C3%BCnchen&z=17&output=embed')
})

test('the region of the user: browser languages first, then the app language', () => {
  assert.equal(userRegion(['de-AT', 'en'], 'de'), 'AT')
  assert.equal(userRegion(['en', 'es-MX'], 'es'), 'MX')
  assert.equal(userRegion(['de'], 'de'), 'DE')
  assert.equal(userRegion([], 'es'), 'ES')
})

test('a typed address is looked up once it names a street or a place, not just a region or a country', () => {
  assert.equal(lookupQuery(EMPTY), null)
  assert.equal(lookupQuery(address({ country: 'Deutschland' })), null)
  assert.equal(lookupQuery(address({ region: 'Bayern', country: 'Deutschland' })), null)
  assert.equal(lookupQuery(address({ street: 'Ma' })), null)
  assert.equal(lookupQuery(address({ street: 'Marienplatz' })), 'Marienplatz')
  assert.equal(lookupQuery(address({ street: 'Marienplatz', houseNumber: '1', city: 'München' })), 'Marienplatz 1, München')
  assert.equal(lookupQuery(address({ postalCode: '80331' })), '80331')
})

test('the suggestion only has what the typed boxes leave empty', () => {
  const found = address({ street: 'Marienplatz', houseNumber: '8', postalCode: '80331', city: 'München', region: 'Bayern', country: 'Deutschland' })
  assert.deepEqual(suggestionFor(address({ street: 'Marienplatz' }), found), address({ houseNumber: '8', postalCode: '80331', city: 'München', region: 'Bayern', country: 'Deutschland' }))
  assert.deepEqual(suggestionFor(address({ street: 'Marienplatz', city: 'Köln', country: 'X' }), found), address({ houseNumber: '8', postalCode: '80331', region: 'Bayern' }))
  assert.equal(suggestionFor(found, found), null)
  assert.equal(suggestionFor(address({ street: 'x' }), null), null)
  assert.equal(suggestionFor(address({ street: 'Marienplatz' }), address({ street: 'Marienplatz' })), null)
})

test('a typed street without a number suggests house number 1, with or without an answer from the lookup', () => {
  assert.deepEqual(buildSuggestion(address({ street: 'Marienplatz' }), null), address({ houseNumber: '1' }))
  const found = address({ street: 'Marienplatz', postalCode: '80331', city: 'München' })
  assert.deepEqual(buildSuggestion(address({ street: 'Marienplatz' }), found), address({ houseNumber: '1', postalCode: '80331', city: 'München' }))
  // The place's own number wins over the default
  assert.deepEqual(buildSuggestion(address({ street: 'Marienplatz' }), address({ houseNumber: '8' })), address({ houseNumber: '8' }))
})

test('no number is suggested without a street, or when the user gave one', () => {
  assert.equal(buildSuggestion(EMPTY, null), null)
  assert.equal(buildSuggestion(address({ city: 'Köln' }), null), null)
  assert.equal(buildSuggestion(address({ street: 'Marienplatz', houseNumber: '5' }), null), null)
})
