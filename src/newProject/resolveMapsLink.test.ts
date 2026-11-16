import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveMapsLink } from './resolveMapsLink.ts'

type Answer = { status: number; location?: string; body?: string }

// A fake network: each address answers what the table says, and every address asked is remembered
function network(table: Record<string, Answer>) {
  const asked: string[] = []
  const doFetch = async (url: string) => {
    asked.push(url)
    const answer = table[url] ?? { status: 404 }
    return {
      status: answer.status,
      headers: { get: (name: string) => (name.toLowerCase() === 'location' ? (answer.location ?? null) : null) },
      text: async () => answer.body ?? '',
    }
  }
  return { doFetch, asked }
}

const FULL = 'https://www.google.com/maps/place/Marienplatz/@48.1374,11.5755,17z'

test('a short link is followed to the full Google Maps link', async () => {
  const { doFetch } = network({ 'https://maps.app.goo.gl/AbC': { status: 302, location: FULL } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/AbC', doFetch), FULL)
})

test('several redirects are followed, through the consent page too', async () => {
  const consent = `https://consent.google.com/m?continue=${encodeURIComponent(FULL)}&gl=DE`
  const { doFetch } = network({
    'https://goo.gl/maps/xyz': { status: 301, location: 'https://maps.app.goo.gl/AbC' },
    'https://maps.app.goo.gl/AbC': { status: 302, location: consent },
  })
  assert.equal(await resolveMapsLink('https://goo.gl/maps/xyz', doFetch), FULL)
})

test('a relative redirect stays on the address that sent it, which is not a map', async () => {
  const { doFetch } = network({ 'https://maps.app.goo.gl/AbC': { status: 302, location: '/maps/place/Dom/@50.94,6.96,17z' } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/AbC', doFetch), null) // maps.app.goo.gl is not a Maps page
})

test('an answer that carries the address in the page is read', async () => {
  const { doFetch } = network({ 'https://maps.app.goo.gl/AbC': { status: 200, body: `<meta http-equiv="refresh" content="0; url=${FULL}">` } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/AbC', doFetch), FULL)
})

test('only Google short links are followed: nothing else is fetched', async () => {
  const { doFetch, asked } = network({})
  assert.equal(await resolveMapsLink('https://example.com/x', doFetch), null)
  assert.equal(await resolveMapsLink('http://169.254.169.254/latest', doFetch), null)
  assert.equal(await resolveMapsLink('file:///etc/passwd', doFetch), null)
  assert.equal(await resolveMapsLink('no es una dirección', doFetch), null)
  assert.deepEqual(asked, [])
})

test('a redirect to another site stops there, without fetching it', async () => {
  const { doFetch, asked } = network({ 'https://maps.app.goo.gl/AbC': { status: 302, location: 'https://evil.example/steal' } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/AbC', doFetch), null)
  assert.deepEqual(asked, ['https://maps.app.goo.gl/AbC'])
})

test('a link that does not exist, or loops, gives nothing', async () => {
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/none', network({}).doFetch), null)
  const loop = network({ 'https://maps.app.goo.gl/a': { status: 302, location: 'https://maps.app.goo.gl/a' } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/a', loop.doFetch), null)
  assert.equal(loop.asked.length, 6)
})

test('what comes back is always a Google Maps page, never another Google page', async () => {
  const { doFetch } = network({ 'https://maps.app.goo.gl/AbC': { status: 302, location: 'https://www.google.com/search?q=berlin' } })
  assert.equal(await resolveMapsLink('https://maps.app.goo.gl/AbC', doFetch), null)
})
