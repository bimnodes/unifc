// Cloudflare Pages Function: GET /api/resolve-maps-link?url=<short Google Maps link>
// answers { url } with the full Google Maps link, or 404 { error } when it cannot be followed.
// The same code runs as a middleware of the dev server (see vite.config.ts).

import { resolveMapsLink } from '../../src/newProject/resolveMapsLink.ts'

export const onRequestGet = async ({ request }: { request: Request }): Promise<Response> => {
  const link = new URL(request.url).searchParams.get('url') ?? ''
  const url = link.length <= 2048 ? await resolveMapsLink(link, fetch).catch(() => null) : null

  return new Response(JSON.stringify(url ? { url } : { error: 'not-resolvable' }), {
    status: url ? 200 : 404,
    headers: { 'content-type': 'application/json', 'cache-control': url ? 'public, max-age=86400' : 'no-store' },
  })
}
