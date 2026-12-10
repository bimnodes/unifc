import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geometrySources } from './geometrySearch.ts'

test('an empty search text has no links', () => {
  assert.deepEqual(geometrySources('   '), [])
})

test('every source gets a link that searches for the text, encoded', () => {
  const sources = geometrySources(' Leichtflüssigkeitsabscheider  DN 100 ')
  assert.equal(sources.length, 7)
  for (const source of sources) {
    const url = new URL(source.url)
    assert.equal(url.origin, 'https://www.google.com')
    assert.ok((url.searchParams.get('q') ?? '').startsWith('Leichtflüssigkeitsabscheider DN 100'))
  }
})

test('the portals are searched on their own site', () => {
  const query = (id: string) => new URL(geometrySources('Fettabscheider').find(source => source.id === id)!.url).searchParams.get('q')
  assert.equal(query('mepcontent'), 'Fettabscheider site:mepcontent.com')
  assert.equal(query('bimobject'), 'Fettabscheider site:bimobject.com')
  assert.equal(query('maker'), 'Fettabscheider Hersteller BIM-Daten IFC Download')
})

test('characters that end a web address cannot leave the search text', () => {
  const url = geometrySources('a&b=c#d')[0].url
  assert.equal(new URL(url).searchParams.get('q'), 'a&b=c#d site:mepcontent.com')
})
