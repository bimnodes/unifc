import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRetainedGroups } from './catalogRetained.ts'
import { resolveCatalogRef } from '../newProject/catalog/catalogIds.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { append, legacyProject } from './ifcIdentityFixture.ts'
import { str } from './ifcNative.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { entities } from './ifcStructure.ts'

// P1-05d — the groups the file keeps although they are not chosen are found, and only those.

const make = (catalog: string[]) => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog }))

// A third-party relation that refers to the group of a node, so the writer cannot delete it
function withExternalReference(legacyPath: string): Uint8Array {
  const base = writeCatalog(make([]), ['410.0.1', legacyPath])
  const step = entities(decodeBytes(base), 'IFCGROUP').find(group => resolveCatalogRef(str(group.args[3])) === legacyPath)!.id
  return append(base, () => [`#9001=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);`, `#9002=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#9001),$,#${step});`])
}

test('nothing retained in a file the writer never had to retain from', () => {
  assert.deepEqual(readRetainedGroups(legacyProject()), [])
  const rewritten = writeCatalog(legacyProject(), ['410.0.1'])
  assert.deepEqual(readRetainedGroups(rewritten), [])
})

test('a group that something outside the catalog refers to is retained, named, and listed once', () => {
  const base = withExternalReference('430.4.3')
  const out = writeCatalog(base, ['410.0.1'])
  const retained = readRetainedGroups(out)
  assert.ok(retained.some(group => group.id === '430.4.3' && group.name.length > 0), JSON.stringify(retained))
  assert.equal(new Set(retained.map(group => group.id)).size, retained.length)
  // Writing the same choice again changes nothing about what is retained
  assert.deepEqual(readRetainedGroups(writeCatalog(out, ['410.0.1'])), retained)
})

test('a node the person ticks again is not retained any more', () => {
  const out = writeCatalog(withExternalReference('430.4.3'), ['410.0.1'])
  assert.equal(readRetainedGroups(out, ['430.4.3']).some(group => group.id === '430.4.3'), false)
  assert.equal(readRetainedGroups(writeCatalog(out, ['410.0.1', '430.4.3'])).some(group => group.id === '430.4.3'), false)
})

test('the notice has its text in the three languages and it leaves room for the names', async () => {
  const { readFileSync } = await import('node:fs')
  for (const language of ['de', 'en', 'es']) {
    const messages = JSON.parse(readFileSync(new URL(`../locales/${language}.json`, import.meta.url), 'utf8')) as Record<string, string>
    assert.ok(messages['structure.catalogRetained']?.includes('{names}'), language)
  }
})
