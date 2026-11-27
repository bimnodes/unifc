// P2.0 prototype: starts the dev server with the Anlagenstruktur prototype switched ON (it replaces the Kostengruppen tab and wizard step).
// It is for local trial only: the flag is never set by `npm run dev` / `npm run build`, and check-dist rejects a build that contains the prototype.
//   npm run dev:p2
import { createServer } from 'vite'

process.env.VITE_UNIFC_P2_ANLAGEN = '1'
const server = await createServer({ server: { port: 5199, strictPort: true, open: false } })
await server.listen()
server.printUrls()
