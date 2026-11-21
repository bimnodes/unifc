// P0-F4 — Hub de LABORATORIO, ejecutado SOLO en local (workerd/miniflare vía `wrangler dev --local`).
// No toca bindings, rutas ni recursos de unifc.bimnodes.app / unifc.pages.dev. Datos ficticios.
// Un Durable Object (SQLite) por proyecto = autoridad única: comandos idempotentes, versión esperada,
// secuencia de eventos inmutable, replay por WebSocket y blobs en R2 referenciados solo tras verificarse.

export interface Env {
  HUB: DurableObjectNamespace
  BLOBS: R2Bucket
}

interface Command {
  commandId: string
  actorId: string
  expectedVersion: number
  entityId: string
  field: string
  value: unknown
  blobSha256?: string
}

const sha256 = async (data: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('')

export class ProjectHub implements DurableObject {
  sql: SqlStorage
  constructor(
    private state: DurableObjectState,
    private env: Env
  ) {
    this.sql = state.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, command_id TEXT UNIQUE, actor TEXT, entity TEXT, field TEXT, value TEXT, entity_version INTEGER, blob TEXT);
      CREATE TABLE IF NOT EXISTS entity_version(entity TEXT, field TEXT, version INTEGER, PRIMARY KEY(entity, field));
      CREATE TABLE IF NOT EXISTS commands(command_id TEXT PRIMARY KEY, fingerprint TEXT, response TEXT);
    `)
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    if (req.headers.get('upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      this.state.acceptWebSocket(pair[1]) // API con hibernación
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    if (url.pathname === '/submit' && req.method === 'POST') return Response.json(await this.submit((await req.json()) as Command))
    if (url.pathname === '/events') {
      const since = Number(url.searchParams.get('since') ?? 0)
      return Response.json(this.sql.exec('SELECT seq,command_id,actor,entity,field,value,entity_version,blob FROM events WHERE seq>? ORDER BY seq', since).toArray())
    }
    if (url.pathname === '/export') {
      return Response.json({ events: this.sql.exec('SELECT * FROM events ORDER BY seq').toArray() })
    }
    return new Response('p0 hub', { status: 200 })
  }

  async submit(c: Command) {
    const fingerprint = await sha256(new TextEncoder().encode(JSON.stringify({ ...c, commandId: undefined })))
    // Un único turno síncrono del DO: sin await entre lectura y escritura => serializable por construcción
    const prior = this.sql.exec('SELECT fingerprint,response FROM commands WHERE command_id=?', c.commandId).toArray()[0] as { fingerprint: string; response: string } | undefined
    if (prior) {
      if (prior.fingerprint !== fingerprint) return { status: 'rejected', reason: 'commandId reutilizado con otro contenido' }
      return { ...(JSON.parse(prior.response) as object), replayed: true }
    }
    if (c.blobSha256) {
      const head = await this.env.BLOBS.head('sha256/' + c.blobSha256) // el blob debe existir ANTES del commit
      if (!head) return { status: 'rejected', reason: 'blob no subido o no verificado' }
    }
    return this.state.storage.transactionSync(() => {
      const cur = (this.sql.exec('SELECT version FROM entity_version WHERE entity=? AND field=?', c.entityId, c.field).toArray()[0] as { version: number } | undefined)?.version ?? 0
      let response: object
      if (cur !== c.expectedVersion) {
        response = { status: 'conflict', currentVersion: cur }
      } else {
        const next = cur + 1
        this.sql.exec('INSERT OR REPLACE INTO entity_version VALUES(?,?,?)', c.entityId, c.field, next)
        const seq = this.sql.exec('INSERT INTO events(command_id,actor,entity,field,value,entity_version,blob) VALUES(?,?,?,?,?,?,?) RETURNING seq', c.commandId, c.actorId, c.entityId, c.field, JSON.stringify(c.value), next, c.blobSha256 ?? null).one().seq as number
        response = { status: 'accepted', seq, entityVersion: next }
        for (const ws of this.state.getWebSockets()) ws.send(JSON.stringify({ type: 'event', seq, entity: c.entityId, field: c.field, value: c.value, version: next }))
      }
      this.sql.exec('INSERT INTO commands VALUES(?,?,?)', c.commandId, fingerprint, JSON.stringify(response))
      return response
    })
  }

  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    const m = JSON.parse(String(msg)) as { type: string; since?: number }
    if (m.type === 'replay') {
      for (const e of this.sql.exec('SELECT seq,entity,field,value,entity_version FROM events WHERE seq>? ORDER BY seq', m.since ?? 0).toArray()) ws.send(JSON.stringify({ type: 'event', ...e, replay: true }))
      ws.send(JSON.stringify({ type: 'replay-done' }))
    }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const m = /^\/p\/([\w-]+)(\/.*)?$/.exec(url.pathname)
    if (m) {
      // Autorización de laboratorio: token fijo ficticio; en producción sería la sesión corporativa
      if (req.headers.get('authorization') !== 'Bearer p0-lab-token' && req.headers.get('upgrade') !== 'websocket') return new Response('unauthorized', { status: 401 })
      const stub = env.HUB.get(env.HUB.idFromName(m[1]))
      return stub.fetch(new Request(new URL(m[2] ?? '/', url), req))
    }
    const b = /^\/blob\/([0-9a-f]{64})$/.exec(url.pathname)
    if (b && req.method === 'PUT') {
      if (req.headers.get('authorization') !== 'Bearer p0-lab-token') return new Response('unauthorized', { status: 401 })
      const body = await req.arrayBuffer()
      if ((await sha256(body)) !== b[1]) return new Response('hash mismatch', { status: 422 }) // verificación en servidor
      await env.BLOBS.put('sha256/' + b[1], body)
      return new Response('stored', { status: 201 })
    }
    return new Response('not found', { status: 404 })
  },
}
