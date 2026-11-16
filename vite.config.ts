import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { resolveMapsLink } from './src/newProject/resolveMapsLink.ts'

// The same endpoint the Cloudflare Pages Function gives in production (functions/api/resolve-maps-link.ts),
// so short Google Maps links also resolve on the dev server
function resolveMapsLinkEndpoint(): Plugin {
  const handler = async (req: { url?: string }, res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }) => {
    const link = new URL(req.url ?? '', 'http://localhost').searchParams.get('url') ?? ''
    const url = link.length <= 2048 ? await resolveMapsLink(link, fetch).catch(() => null) : null
    res.statusCode = url ? 200 : 404
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(url ? { url } : { error: 'not-resolvable' }))
  }

  return {
    name: 'resolve-maps-link',
    configureServer: server => void server.middlewares.use('/api/resolve-maps-link', handler),
    configurePreviewServer: server => void server.middlewares.use('/api/resolve-maps-link', handler),
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), resolveMapsLinkEndpoint()],
  optimizeDeps: {
    exclude: ['web-ifc-viewer', 'web-ifc'],
  },
})
