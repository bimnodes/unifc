// Follows a short Google Maps link (the one the Share button gives: maps.app.goo.gl/...) to the full
// link it points at. A browser cannot do this itself (the redirect is blocked for web pages), so it runs
// on the server: a Cloudflare Pages Function in production, a small middleware of the dev server locally.
//
// It only follows Google's own addresses and only ever returns a Google Maps link, so it cannot be used
// to reach anything else.

type Fetch = (url: string, init: { redirect: 'manual'; headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  status: number
  headers: { get(name: string): string | null }
  text(): Promise<string>
}>

const MAX_HOPS = 6

// Where a short link may start
const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.co', 'share.google'])

const isGoogleHost = (host: string) => /(^|\.)google\.[a-z.]+$/i.test(host)
const isMapsPage = (url: URL) => isGoogleHost(url.hostname) && url.pathname.startsWith('/maps')

const parse = (value: string): URL | null => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

const isConsent = (url: URL) => url.hostname.startsWith('consent.') && isGoogleHost(url.hostname)
// Google may put a consent page in the way: the link it wants to go on to is in `continue`
const throughConsent = (url: URL): URL => {
  if (isConsent(url)) {
    const next = url.searchParams.get('continue')
    return (next && parse(next)) || url
  }
  return url
}

// Where a redirect may lead: another short link, the consent page, or the map itself
const mayFollow = (url: URL) => SHORT_HOSTS.has(url.hostname) || isConsent(url) || isMapsPage(url)

// Some answers carry the address in the page instead of a redirect header
const fromBody = (body: string): URL | null => {
  const match = /(?:content="\d+;\s*url=|href=")(https?:\/\/[^"'\s>]+)/i.exec(body)
  return match ? parse(match[1].replace(/&amp;/g, '&')) : null
}

export async function resolveMapsLink(input: string, doFetch: Fetch): Promise<string | null> {
  let url = parse(input.trim())
  if (!url || !SHORT_HOSTS.has(url.hostname)) return null

  for (let hop = 0; hop < MAX_HOPS; hop++) {
    url = throughConsent(url)
    if (isMapsPage(url)) return url.href
    if (!SHORT_HOSTS.has(url.hostname)) return null

    const response = await doFetch(url.href, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; UniFC)' } })
    const location = response.headers.get('location')

    let next: URL | null = null
    if (response.status >= 300 && response.status < 400 && location) {
      try {
        next = new URL(location, url)
      } catch {
        return null
      }
    } else if (response.status >= 200 && response.status < 300) {
      next = fromBody(await response.text())
    }

    if (!next || !mayFollow(next)) return null
    url = next
  }

  return null
}
