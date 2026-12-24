// Airflow relay. Orders and stores encrypted events, hands them to the members of a space.
// It has no key: it knows who belongs to which space, sizes and times, never the content.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createReadStream, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'

const MB = 1024 * 1024
export interface RelayOptions { port: number; host?: string; dataDir: string; origin: string; trustProxy?: boolean; maxDiskMb?: number }

const ID = /^[A-Za-z0-9_-]{16,64}$/
const LIMITS = { frame: 256 * 1024, blob: 26_214_400 + 1024, spacesPerUser: 200, members: 200, connectionsPerIp: 40, blobsPerUserPerDay: 500 * MB, burst: 120, perSecond: 30 }

class RelayError extends Error {}
const fail = (m: string): never => { throw new RelayError(m) }
const str = (v: unknown, max: number, name: string): string => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : fail(`bad ${name}`))
const ident = (v: unknown, name: string): string => (typeof v === 'string' && ID.test(v) ? v : fail(`bad ${name}`))
const int = (v: unknown, name: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : fail(`bad ${name}`))
const sha = (s: string): string => createHash('sha256').update(s).digest('base64url')
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

function checkSignature(user: string, text: string, sig: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(user, 'base64url')]), format: 'der', type: 'spki' })
    return verify(null, Buffer.from(text), key, Buffer.from(sig, 'base64url'))
  } catch { return false }
}

interface Client { ws: WebSocket; user: string; token: string; nonce: string; ip: string; budget: number; refilled: number; alive: boolean }
type Msg = Record<string, unknown>

export function startRelay(opts: RelayOptions): Promise<{ port: number; close: () => Promise<void> }> {
  const blobDir = join(opts.dataDir, 'blobs')
  mkdirSync(blobDir, { recursive: true })
  const db = new DatabaseSync(join(opts.dataDir, 'relay.db'))
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, box_key TEXT NOT NULL, sig TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, owner TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS members(space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, user TEXT NOT NULL, admin INTEGER NOT NULL, sealed TEXT, PRIMARY KEY(space, user)) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS members_user ON members(user);
    CREATE TABLE IF NOT EXISTS events(space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, seq INTEGER NOT NULL, epoch INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(space, seq)) STRICT, WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, proof TEXT NOT NULL, keys TEXT NOT NULL, expires INTEGER NOT NULL, uses INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, user TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL) STRICT;
  `)
  const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  const q = (sql: string): ReturnType<DatabaseSync['prepare']> => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql)!
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE')
    try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
  }

  const clients = new Map<string, Set<Client>>()
  const tokens = new Map<string, Client>()
  const perIp = new Map<string, number>()

  const member = (space: string, user: string): { admin: number } =>
    (q('SELECT admin FROM members WHERE space = ? AND user = ?').get(space, user) as { admin: number } | undefined) ?? fail('not a member')
  const admin = (space: string, user: string): void => { if (!member(space, user).admin) fail('admins only') }
  const epochOf = (space: string): number => (q('SELECT epoch FROM spaces WHERE id = ?').get(space) as { epoch: number }).epoch
  const head = (space: string): number => (q('SELECT coalesce(max(seq), 0) AS n FROM events WHERE space = ?').get(space) as { n: number }).n
  const memberIds = (space: string): string[] => q('SELECT user FROM members WHERE space = ?').all(space).map((r) => r.user as string)
  const send = (c: Client, m: unknown): void => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)) }
  const toUser = (user: string, m: unknown): void => clients.get(user)?.forEach((c) => send(c, m))
  const toSpace = (space: string, m: unknown, except?: Client): void => {
    const text = JSON.stringify(m)
    for (const u of memberIds(space)) clients.get(u)?.forEach((c) => { if (c !== except && c.ws.readyState === 1 && c.ws.bufferedAmount < 8 * MB) c.ws.send(text) })
  }
  const spaceInfo = (space: string, user: string): unknown => {
    const m = q('SELECT sealed FROM members WHERE space = ? AND user = ?').get(space, user) as { sealed: string | null }
    return { space, epoch: epochOf(space), head: head(space), sealed: m.sealed }
  }
  const sealedMap = (v: unknown): [string, string][] => {
    if (!v || typeof v !== 'object') return fail('bad sealed keys')
    const list = Object.entries(v as Msg)
    if (!list.length || list.length > LIMITS.members) fail('bad sealed keys')
    return list.map(([u, s]) => [ident(u, 'user'), str(s, 100_000, 'sealed key')])
  }
  const dropBlobs = (space: string): void => {
    for (const b of q('SELECT id FROM blobs WHERE space = ?').all(space)) rmSync(join(blobDir, b.id as string), { force: true })
  }

  const ops: Record<string, (c: Client, m: Msg) => unknown> = {
    lookup: (_c, m) => q('SELECT box_key AS boxKey, sig FROM users WHERE id = ?').get(ident(m.user, 'user')) ?? fail('no such user'),

    create: (c, m) => {
      const space = ident(m.space, 'space')
      const sealed = sealedMap(m.sealed)
      if (!sealed.some(([u]) => u === c.user)) fail('creator must be a member')
      const owned = q('SELECT count(*) AS n FROM spaces WHERE owner = ?').get(c.user) as { n: number }
      if (owned.n >= LIMITS.spacesPerUser) fail('too many spaces')
      tx(() => {
        if (q('SELECT 1 FROM spaces WHERE id = ?').get(space)) fail('space exists')
        q('INSERT INTO spaces VALUES(?, 1, ?)').run(space, c.user)
        for (const [u, s] of sealed) q('INSERT INTO members VALUES(?, ?, ?, ?)').run(space, u, u === c.user || m.equals === true ? 1 : 0, s)
        q('INSERT INTO events VALUES(?, 1, 1, ?)').run(space, str(m.data, LIMITS.frame, 'data'))
      })
      for (const [u] of sealed) if (u !== c.user) toUser(u, { t: 'space', ...(spaceInfo(space, u) as object) })
      return { seq: 1 }
    },
    append: (c, m) => {
      const space = ident(m.space, 'space')
      member(space, c.user)
      const data = str(m.data, LIMITS.frame, 'data')
      const { seq, epoch } = tx(() => {
        const epoch = epochOf(space)
        if (int(m.epoch, 'epoch') !== epoch) fail('stale epoch')
        const seq = head(space) + 1
        q('INSERT INTO events VALUES(?, ?, ?, ?)').run(space, seq, epoch, data)
        return { seq, epoch }
      })
      toSpace(space, { t: 'event', space, seq, epoch, data })
      return { seq }
    },
    cast: (c, m) => {
      const space = ident(m.space, 'space')
      member(space, c.user)
      toSpace(space, { t: 'cast', space, epoch: int(m.epoch, 'epoch'), data: str(m.data, 64 * 1024, 'data') }, c)
      return {}
    },
    sync: (c, m) => {
      const space = ident(m.space, 'space')
      member(space, c.user)
      const events: unknown[] = []
      let size = 0
      for (const e of q('SELECT seq, epoch, data FROM events WHERE space = ? AND seq > ? ORDER BY seq LIMIT 500').iterate(space, int(m.after, 'after'))) {
        events.push(e)
        if ((size += (e.data as string).length) > MB) break
      }
      return { events, head: head(space) }
    },
    invite: (c, m) => {
      const space = ident(m.space, 'space')
      member(space, c.user)
      if (int(m.epoch, 'epoch') !== epochOf(space)) fail('stale epoch')
      const expires = Date.now() + Math.min(Math.max(int(m.hours, 'hours'), 1), 720) * 3_600_000
      q('DELETE FROM invites WHERE expires < ?').run(Date.now())
      const open = q('SELECT count(*) AS n FROM invites WHERE space = ?').get(space) as { n: number }
      if (open.n >= 50) fail('too many open invites')
      q('INSERT INTO invites VALUES(?, ?, ?, ?, ?, ?)').run(ident(m.invite, 'invite'), space, sha(str(m.proof, 64, 'proof')), str(m.keys, 100_000, 'keys'), expires, Math.min(Math.max(int(m.uses, 'uses'), 1), 100))
      return { expires }
    },
    join: (c, m) => {
      const inv = q('SELECT * FROM invites WHERE id = ? AND expires > ?').get(ident(m.invite, 'invite'), Date.now()) as { id: string; space: string; proof: string; keys: string; uses: number } | undefined
      if (!inv || !same(inv.proof, sha(str(m.proof, 64, 'proof')))) return fail('invite is not valid any more')
      tx(() => {
        if (q('SELECT 1 FROM members WHERE space = ? AND user = ?').get(inv.space, c.user)) return
        if (inv.uses < 1) fail('invite is not valid any more')
        if (memberIds(inv.space).length >= LIMITS.members) fail('space is full')
        q('INSERT INTO members VALUES(?, ?, 0, NULL)').run(inv.space, c.user)
        q('UPDATE invites SET uses = uses - 1 WHERE id = ?').run(inv.id)
      })
      return { ...(spaceInfo(inv.space, c.user) as object), keys: inv.keys }
    },
    seal: (c, m) => {
      // A member stores their own copy of the keys, for their other devices.
      const space = ident(m.space, 'space')
      member(space, c.user)
      if (int(m.epoch, 'epoch') !== epochOf(space)) fail('stale epoch')
      q('UPDATE members SET sealed = ? WHERE space = ? AND user = ?').run(str(m.sealed, 100_000, 'sealed key'), space, c.user)
      return {}
    },
    rotate: (c, m) => {
      // New key for everyone listed. Whoever is not listed is out, and old invites stop working.
      const space = ident(m.space, 'space')
      admin(space, c.user)
      const sealed = new Map(sealedMap(m.sealed))
      if (!sealed.has(c.user)) fail('cannot remove yourself')
      const owner = (q('SELECT owner FROM spaces WHERE id = ?').get(space) as { owner: string }).owner
      if (!sealed.has(owner) && memberIds(space).includes(owner)) fail('cannot remove the owner')
      const epoch = int(m.epoch, 'epoch')
      const gone: string[] = []
      tx(() => {
        if (epoch !== epochOf(space) + 1) fail('stale epoch')
        q('UPDATE spaces SET epoch = ? WHERE id = ?').run(epoch, space)
        for (const u of memberIds(space)) {
          const s = sealed.get(u)
          if (s) q('UPDATE members SET sealed = ? WHERE space = ? AND user = ?').run(s, space, u)
          else { q('DELETE FROM members WHERE space = ? AND user = ?').run(space, u); gone.push(u) }
        }
        q('DELETE FROM invites WHERE space = ?').run(space)
      })
      for (const u of memberIds(space)) toUser(u, { t: 'rotated', ...(spaceInfo(space, u) as object) })
      for (const u of gone) toUser(u, { t: 'removed', space })
      return {}
    },
    admin: (c, m) => {
      const space = ident(m.space, 'space')
      const s = q('SELECT owner FROM spaces WHERE id = ?').get(space) as { owner: string } | undefined
      if (s?.owner !== c.user) fail('owner only')
      q('UPDATE members SET admin = ? WHERE space = ? AND user = ? AND user <> ?').run(m.admin === true ? 1 : 0, space, ident(m.user, 'user'), c.user)
      return {}
    },
    leave: (c, m) => {
      const space = ident(m.space, 'space')
      member(space, c.user)
      q('DELETE FROM members WHERE space = ? AND user = ?').run(space, c.user)
      if (!memberIds(space).length) { dropBlobs(space); q('DELETE FROM spaces WHERE id = ?').run(space) }
      return {}
    },
    destroy: (c, m) => {
      const space = ident(m.space, 'space')
      const s = q('SELECT owner FROM spaces WHERE id = ?').get(space) as { owner: string } | undefined
      if (s?.owner !== c.user) fail('owner only')
      const all = memberIds(space)
      dropBlobs(space)
      q('DELETE FROM spaces WHERE id = ?').run(space)
      for (const u of all) toUser(u, { t: 'removed', space })
      return {}
    }
  }

  const ipOf = (req: IncomingMessage): string =>
    (opts.trustProxy && (req.headers['x-real-ip'] as string)) || req.socket.remoteAddress || ''

  const page = readFileSync(join(import.meta.dirname, 'join.html'), 'utf8')
  const http = createServer((req, res) => { handle(req, res).catch((e) => { if (!(e instanceof RelayError)) console.error(e); if (!res.headersSent) reply(res, e instanceof RelayError ? 400 : 500, { error: e instanceof RelayError ? e.message : 'internal error' }); else res.destroy() }) })
  const reply = (res: ServerResponse, code: number, body: unknown): void => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://relay')
    if (url.pathname === '/health') return reply(res, 200, { ok: true })
    // Invite links carry their secret after "#", which browsers never send to the server.
    if (req.method === 'GET' && (url.pathname === '/join' || url.pathname === '/add')) {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-" + createHash('sha256').update(page.match(/<script>([\s\S]*?)<\/script>/)![1]).digest('base64') + "'"
      })
      res.end(page); return
    }
    if (url.pathname === '/' && req.method === 'GET') { res.writeHead(302, { location: 'https://tictacguy.github.io/airflow/' }).end(); return }

    const blob = url.pathname.match(/^\/blob\/([A-Za-z0-9_-]{16,64})$/)
    if (!blob) return reply(res, 404, { error: 'not found' })
    const c = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''))
    if (!c) return reply(res, 401, { error: 'not connected' })
    const file = join(blobDir, blob[1])

    if (req.method === 'PUT') {
      const space = ident(url.searchParams.get('space'), 'space')
      member(space, c.user)
      if (q('SELECT 1 FROM blobs WHERE id = ?').get(blob[1])) fail('blob exists')
      const day = q('SELECT coalesce(sum(size), 0) AS n FROM blobs WHERE user = ? AND at > ?').get(c.user, Date.now() - 86_400_000) as { n: number }
      const total = q('SELECT coalesce(sum(size), 0) AS n FROM blobs').get() as { n: number }
      if (day.n > LIMITS.blobsPerUserPerDay) fail('daily upload limit reached')
      if (total.n > (opts.maxDiskMb ?? 20_000) * MB) fail('relay storage is full')
      const parts: Buffer[] = []
      let size = 0
      for await (const p of req) { if ((size += (p as Buffer).length) > LIMITS.blob) return reply(res, 413, { error: 'file too large' }); parts.push(p as Buffer) }
      writeFileSync(file, Buffer.concat(parts), { flag: 'wx' })
      q('INSERT INTO blobs VALUES(?, ?, ?, ?, ?)').run(blob[1], space, c.user, size, Date.now())
      return reply(res, 200, { size })
    }
    if (req.method === 'GET') {
      const b = q('SELECT space FROM blobs WHERE id = ?').get(blob[1]) as { space: string } | undefined
      if (!b || !q('SELECT 1 FROM members WHERE space = ? AND user = ?').get(b.space, c.user)) return reply(res, 404, { error: 'not found' })
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size })
      createReadStream(file).pipe(res); return
    }
    reply(res, 405, { error: 'method not allowed' })
  }

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 24 * MB })
  wss.on('connection', (ws, req) => {
    const ip = ipOf(req)
    const open = (perIp.get(ip) ?? 0) + 1
    if (open > LIMITS.connectionsPerIp) { ws.close(1013, 'too many connections'); return }
    perIp.set(ip, open)
    const c: Client = { ws, user: '', token: '', nonce: randomBytes(24).toString('base64url'), ip, budget: LIMITS.burst, refilled: Date.now(), alive: true }
    const timer = setTimeout(() => { if (!c.user) ws.close(1008, 'auth timeout') }, 10_000)
    send(c, { t: 'hello', nonce: c.nonce })
    ws.on('pong', () => { c.alive = true })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(timer)
      const left = (perIp.get(ip) ?? 1) - 1
      if (left > 0) perIp.set(ip, left); else perIp.delete(ip)
      tokens.delete(c.token)
      const set = clients.get(c.user)
      if (set?.delete(c) && !set.size) clients.delete(c.user)
    })
    ws.on('message', (raw) => {
      const now = Date.now()
      c.budget = Math.min(LIMITS.burst, c.budget + ((now - c.refilled) / 1000) * LIMITS.perSecond)
      c.refilled = now
      let m: Msg
      try { m = JSON.parse(String(raw)) as Msg } catch { ws.close(1007, 'bad json'); return }
      if (!m || typeof m !== 'object') { ws.close(1007, 'bad json'); return }
      try {
        if (--c.budget < 0) fail('slow down')
        if (!c.user) {
          if (m.t !== 'auth') fail('authenticate first')
          const user = ident(m.user, 'user'), boxKey = ident(m.boxKey, 'box key'), boxSig = str(m.boxSig, 100, 'signature')
          // The relay's own address is part of what is signed, so a login cannot be replayed to another relay.
          if (!checkSignature(user, `airflow/auth/v1|${opts.origin}|${c.nonce}`, str(m.sig, 100, 'signature')) ||
              !checkSignature(user, `airflow/box-key/v1|${user}|${boxKey}`, boxSig)) { ws.close(1008, 'bad signature'); return }
          clearTimeout(timer)
          q('INSERT INTO users VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET box_key = excluded.box_key, sig = excluded.sig').run(user, boxKey, boxSig)
          c.user = user
          c.token = randomBytes(32).toString('base64url')
          tokens.set(c.token, c)
          if (!clients.has(user)) clients.set(user, new Set())
          clients.get(user)!.add(c)
          const spaces = q('SELECT space FROM members WHERE user = ?').all(user).map((r) => spaceInfo(r.space as string, user))
          send(c, { t: 'ready', token: c.token, spaces }); return
        }
        const op = Object.hasOwn(ops, String(m.t)) ? ops[String(m.t)] : fail('unknown request')
        send(c, { rid: m.rid, ok: op(c, m) })
      } catch (e) {
        if (!(e instanceof RelayError)) console.error(e)
        send(c, { rid: m.rid, error: e instanceof RelayError ? e.message : 'internal error' })
      }
    })
  })
  const heartbeat = setInterval(() => {
    for (const set of clients.values()) for (const c of set) {
      if (!c.alive) { c.ws.terminate(); continue }
      c.alive = false
      c.ws.ping()
    }
  }, 30_000)

  return new Promise((resolve, reject) => {
    wss.once('error', reject) // it passes on the errors of the HTTP server
    http.listen(opts.port, opts.host ?? '127.0.0.1', () => resolve({
      port: (http.address() as { port: number }).port,
      close: async () => {
        clearInterval(heartbeat)
        wss.clients.forEach((w) => w.terminate())
        await new Promise((r) => http.close(r))
        db.close()
      }
    }))
  })
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 47810)
  const origin = process.env.RELAY_ORIGIN ?? `ws://localhost:${port}`
  const relay = await startRelay({ port, host: process.env.HOST, dataDir: process.env.DATA_DIR ?? join(import.meta.dirname, 'data'), origin, trustProxy: process.env.TRUST_PROXY === '1', maxDiskMb: Number(process.env.MAX_DISK_MB ?? 20_000) })
  console.log(`relay ready on port ${relay.port} as ${origin}`)
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { void relay.close().then(() => process.exit(0)) })
}
