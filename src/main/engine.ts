// Spaces, keys and events. Everything the UI and the harnesses do ends up here.
import { t } from '../shared/i18n.ts'
import { EventEmitter } from 'node:events'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as c from './crypto.ts'
import { RelayClient, type RelayStatus, type SpaceInfo } from './relay-client.ts'
import type { LocalHarness, Vault } from './vault.ts'
import { bodySchema, id as idSchema, liveSchema, type Body, type FileRef, type HarnessConfig, type Live, type SpaceEvent, type SpacePlan } from '../shared/events.ts'
import { activeMembers, apply, atLeast, backstages, emptySpace, inChannel, type SpaceState } from '../shared/reducer.ts'

interface Envelope { seq: number; epoch: number; data: string }
export interface Space { id: string; state: SpaceState; events: SpaceEvent[]; ring: string[]; seq: number; error: string | null; busy: Promise<void> }
interface Events {
  status: [RelayStatus]
  space: [Space]
  gone: [string]
  event: [Space, SpaceEvent, boolean]
  live: [string, string, Live]
  local: []
  replaced: [string]
}
/** The room where agents talk to each other. Every space has one. */
const backstage = (): { name: string; topic: string } => ({ name: 'backstage', topic: t('Agents sort things out with each other in here') })
const ringContext = (space: string, epoch: number): string => `airflow/ring/v1|${space}|${epoch}`

export class Engine extends EventEmitter<Events> {
  readonly vault: Vault
  readonly me: c.Identity
  readonly relay: RelayClient
  readonly spaces = new Map<string, Space>()
  private identities = new Map<string, c.Identity>()
  private dropped = new Map<string, string>()
  private cache: string
  private homing = false
  /** Spaces that are still being put together. */
  private making = new Set<string>()

  constructor(vault: Vault) {
    super()
    if (!vault.data) throw new Error('no identity yet')
    this.setMaxListeners(200)
    this.vault = vault
    this.me = c.identity(vault.data.seed)
    this.identities.set(this.me.id, this.me)
    this.cache = join(vault.dir, 'spaces')
    mkdirSync(this.cache, { recursive: true })
    for (const h of vault.data.harnesses) this.identities.set(h.id, c.identity(h.seed))
    for (const id of Object.keys(vault.data.spaces)) this.loadCache(id)
    this.relay = new RelayClient(vault.data.relay, this.me)
    this.relay.on('status', (s) => this.emit('status', s))
    this.relay.on('ready', (list) => void this.onReady(list))
    this.relay.on('push', (m) => this.onPush(m))
  }
  get data(): NonNullable<Vault['data']> { return this.vault.data! }
  start(): void { this.relay.connect() }
  stop(): void { this.relay.close() }
  space(id: string): Space { const s = this.spaces.get(id); if (!s) throw new Error('unknown space'); return s }

  // --- log -----------------------------------------------------------------

  private cacheFile(id: string): string { return join(this.cache, idSchema.parse(id) + '.jsonl') }
  private loadCache(id: string): void {
    const s = this.addSpace(id, this.data.spaces[id].keys)
    const file = this.cacheFile(id)
    if (!existsSync(file)) return
    const lines = readFileSync(file, 'utf8').split('\n')
    let good = 0
    for (const line of lines) {
      if (!line) continue
      // A crash can cut the last line. Whatever is missing is fetched again.
      let e: Envelope
      try { e = JSON.parse(line) as Envelope } catch { break }
      if (e.seq !== s.seq + 1) break
      this.ingest(s, e, false)
      good++
    }
    if (good !== lines.filter(Boolean).length) writeFileSync(file, lines.slice(0, good).map((l) => l + '\n').join(''))
  }
  private addSpace(id: string, ring: string[]): Space {
    const s: Space = { id, state: emptySpace(id), events: [], ring: [...ring], seq: 0, error: null, busy: Promise.resolve() }
    this.spaces.set(id, s)
    return s
  }
  /** A key for a later epoch counts only if an admin announced its hash in the epoch before. */
  private key(s: Space, epoch: number): string {
    const key = s.ring[epoch - 1]
    if (!key) throw new Error('missing key')
    if (epoch > 1 && !s.state.rotations[epoch]?.includes(c.keyHash(key))) throw new Error('this key was not announced by an admin')
    return key
  }
  private ingest(s: Space, e: Envelope, fresh: boolean): void {
    const key = this.key(s, e.epoch)
    s.seq = e.seq
    let ev: SpaceEvent
    // Anything malformed or forged is skipped, it cannot stop the log.
    try { ev = c.openEvent(key, s.id, e.epoch, e.seq, e.data) } catch { return }
    const why = apply(s.state, ev)
    s.state.epoch = Math.max(s.state.epoch, e.epoch)
    if (why) { if (fresh && this.identities.has(ev.author)) this.dropped.set(ev.id, why); return }
    s.events.push(ev)
    this.emit('event', s, ev, fresh)
  }
  private receive(s: Space, list: Envelope[], fresh: boolean): void {
    let text = ''
    try {
      for (const e of list) {
        if (e.seq !== s.seq + 1) continue
        this.ingest(s, e, fresh)
        text += JSON.stringify({ seq: e.seq, epoch: e.epoch, data: e.data }) + '\n'
      }
    } catch (err) { s.error = (err as Error).message }
    if (text) appendFileSync(this.cacheFile(s.id), text, { mode: 0o600 })
  }
  private sync(s: Space): Promise<void> {
    s.busy = s.busy.then(async () => {
      for (;;) {
        const before = s.seq
        const r = await this.relay.request<{ events: Envelope[]; head: number }>('sync', { space: s.id, after: s.seq })
        this.receive(s, r.events, true)
        if (s.seq >= r.head || s.seq === before) break
      }
      this.tidy(s)
    }).catch(() => {})
    return s.busy
  }
  private takeKeys(info: SpaceInfo, ring?: string[]): Space | null {
    let s = this.spaces.get(info.space)
    const have = s?.ring ?? []
    if (have.length < info.epoch) {
      if (!ring) {
        if (!info.sealed) return s ?? null
        try { ring = JSON.parse(this.me.open(info.sealed, ringContext(info.space, info.epoch))) as string[] } catch { return s ?? null }
      }
      if (ring.length !== info.epoch || have.some((k, i) => k !== ring![i])) { if (s) s.error = 'the relay sent keys that do not match'; return s ?? null }
      this.data.spaces[info.space] = { keys: ring, read: this.data.spaces[info.space]?.read ?? {} }
      this.vault.save()
      if (s) { s.ring = ring; s.error = null } else { s = this.addSpace(info.space, ring); this.emit('space', s) }
    }
    return s ?? null
  }
  private async onReady(list: SpaceInfo[]): Promise<void> {
    const mine = new Set(list.map((i) => i.space))
    for (const id of [...this.spaces.keys()]) if (!mine.has(id)) this.forget(id)
    await Promise.all(list.map(async (i) => { const s = this.takeKeys(i); if (s) await this.sync(s) }))
    this.emit('local')
    await this.ensureHome().catch(() => {})
    for (const s of this.spaces.values()) await this.ensureBackstage(s).catch(() => {})
  }
  /** Spaces made before agents had a room of their own get one, from their owner. */
  private async ensureBackstage(s: Space): Promise<void> {
    if (!this.making.has(s.id) && s.state.kind === 'team' && s.state.owner === this.me.id && Object.keys(s.state.channels).length && !backstages(s.state).length) await this.publish(s.id, { type: 'channel.create', ...backstage(), agents: true })
  }
  /** Everybody has a space of their own from the first minute, so there is always somewhere to work alone. */
  private async ensureHome(): Promise<void> {
    // A space that could not be read yet may well be the one we look for.
    if (this.homing || [...this.spaces.values()].some((s) => !s.state.owner || (s.state.kind === 'team' && s.state.owner === this.me.id))) return
    this.homing = true
    try { await this.createSpace(`${this.data.name.trim().split(/\s+/)[0].slice(0, 60)}'s Hangar`) } finally { this.homing = false }
  }
  private onPush(m: Record<string, unknown>): void {
    if (m.t === 'space' || m.t === 'rotated') {
      const s = this.takeKeys(m as unknown as SpaceInfo)
      if (s) void this.sync(s)
      return
    }
    const s = this.spaces.get(m.space as string)
    if (!s) return
    if (m.t === 'removed') this.forget(s.id)
    if (m.t === 'event') {
      const e = m as unknown as Envelope
      if (e.seq === s.seq + 1) { this.receive(s, [e], true); this.tidy(s) } else if (e.seq > s.seq) void this.sync(s)
    }
    if (m.t === 'cast') {
      try {
        const { author, content } = c.openSigned(this.key(s, m.epoch as number), s.id, m.epoch as number, m.data as string, 'live')
        const { ts, live } = content as { ts: number; live: unknown }
        if (Math.abs(Date.now() - ts) > 120_000) return
        const l = liveSchema.parse(live)
        const h = s.state.harnesses[author]
        if (l.type === 'harness' ? author === l.harness && h?.active : s.state.members[author]?.active) this.emit('live', s.id, author, l)
      } catch { /* not for us or not valid */ }
    }
  }
  /** After somebody left or was removed the key must change. The first admin online does it. */
  private tidy(s: Space): void {
    const stale = (): boolean => this.spaces.has(s.id) && s.state.kind === 'team' && atLeast(s.state, this.me.id, 'admin') &&
      s.events.findLast((e) => e.body.type === 'member.leave' || e.body.type === 'member.remove')?.epoch === s.ring.length
    if (!stale()) return
    setTimeout(() => { if (stale()) void this.rotate(s.id).catch(() => {}) }, 2000 + Math.random() * 3000)
  }
  private forget(id: string): void {
    this.spaces.delete(id)
    delete this.data.spaces[id]
    for (const h of this.data.harnesses) delete h.cursors[id]
    this.vault.save()
    rmSync(this.cacheFile(id), { force: true })
    this.emit('gone', id)
  }

  // --- publishing ----------------------------------------------------------

  /** Signs as `author` (you or one of your harnesses), encrypts, and waits until it is in the log. */
  async publish(spaceId: string, input: Body, author: string = this.me.id): Promise<string> {
    const s = this.space(spaceId)
    const who = this.identities.get(author)
    if (!who) throw new Error('unknown author')
    const body = bodySchema.parse(input)
    const id = c.newId()
    for (let attempt = 0; ; attempt++) {
      const epoch = s.ring.length
      const data = c.sealEvent(this.key(s, epoch), who, s.id, epoch, { id, ts: Date.now(), body })
      try { await this.relay.request('append', { space: s.id, epoch, data }); break } catch (e) {
        // The key changed while we were writing: wait for the new one and encrypt again.
        if ((e as Error).message !== 'stale epoch' || attempt >= 5) throw e
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)))
      }
    }
    await s.busy
    const why = this.dropped.get(id)
    if (why) { this.dropped.delete(id); throw new Error(why) }
    return id
  }
  cast(spaceId: string, live: Live, author: string = this.me.id): void {
    const s = this.spaces.get(spaceId)
    const who = this.identities.get(author)
    if (!s || !who) return
    if (this.relay.status !== 'online') return
    try {
      const epoch = s.ring.length
      void this.relay.request('cast', { space: s.id, epoch, data: c.sealEvent(this.key(s, epoch), who, s.id, epoch, { ts: Date.now(), live }, 'live') }).catch(() => {})
    } catch { /* key change in progress */ }
  }

  // --- spaces --------------------------------------------------------------

  private async create(kind: 'team' | 'dm', name: string, peer?: { id: string; boxKey: string }, plan?: SpacePlan): Promise<string> {
    const id = c.newId()
    const ring = [c.newKey()]
    const sealed: Record<string, string> = { [this.me.id]: c.seal(this.me.boxKey, JSON.stringify(ring), ringContext(id, 1)) }
    if (peer) sealed[peer.id] = c.seal(peer.boxKey, JSON.stringify(ring), ringContext(id, 1))
    const body = bodySchema.parse({ type: 'space.create', kind, name, peers: peer ? [this.me.id, peer.id] : [] })
    const data = c.sealEvent(ring[0], this.me, id, 1, { id: c.newId(), ts: Date.now(), body })
    this.making.add(id)
    try {
      await this.relay.request('create', { space: id, sealed, equals: kind === 'dm', data })
      const s = this.takeKeys({ space: id, epoch: 1, head: 1, sealed: null }, ring)!
      await this.sync(s)
      await this.join(id)
      for (const x of plan?.channels ?? [{ name: kind === 'dm' ? 'direct' : 'general', topic: '' }]) await this.publish(id, { type: 'channel.create', name: x.name, topic: x.topic })
      if (kind === 'team') await this.publish(id, { type: 'channel.create', ...(plan?.backstage ?? backstage()), agents: true })
      if (plan?.settings || plan?.avatar) await this.publish(id, { type: 'space.update', ...(plan.avatar ? { avatar: plan.avatar } : {}), ...(plan.settings ? { settings: plan.settings } : {}) })
    } finally { this.making.delete(id) }
    return id
  }
  createSpace(name: string, plan?: SpacePlan): Promise<string> { return this.create('team', name, undefined, plan) }
  async startDirect(user: string): Promise<string> {
    if (user === this.me.id) throw new Error('that is your own code')
    const known = [...this.spaces.values()].find((s) => s.state.kind === 'dm' && s.state.peers.includes(user))
    if (known) return known.id
    const found = await this.relay.request<{ boxKey: string; sig: string }>('lookup', { user: idSchema.parse(user) })
    if (!c.checkBoxKey(user, found.boxKey, found.sig)) throw new Error('the relay returned a key that does not belong to this person')
    return this.create('dm', 'direct', { id: user, boxKey: found.boxKey })
  }
  /** Introduces you in a space. For a direct chat this is what "accept" does. */
  async join(id: string): Promise<void> { await this.publish(id, { type: 'member.join', name: this.data.name, avatar: this.data.avatar, boxKey: this.me.boxKey }) }

  async createInvite(id: string, hours: number, uses: number): Promise<string> {
    const s = this.space(id)
    const invite = c.newId(), secret = c.newKey()
    const { proof, key } = c.inviteKeys(secret)
    const epoch = s.ring.length
    this.key(s, epoch)
    await this.relay.request('invite', { space: id, epoch, invite, proof, hours, uses, keys: c.encrypt(key, JSON.stringify(s.ring), ringContext(id, epoch)) })
    return `${this.relay.httpUrl}/join#${invite}.${secret}`
  }
  get contactLink(): string { return `${this.relay.httpUrl}/add#${this.me.id}` }

  /** Accepts https links, airflow:// links and bare contact codes. */
  async openLink(link: string): Promise<string> {
    const text = link.trim()
    const m = text.match(/^(?:airflow:\/\/(join|add)\/([^/]+)\/|https?:\/\/([^/]+)\/(join|add)\/?#)([A-Za-z0-9_.-]+)$/)
    if (!m) { if (idSchema.safeParse(text).success) return this.startDirect(text); throw new Error('this does not look like an Airflow link') }
    const kind = m[1] ?? m[4], host = m[2] ?? m[3], payload = m[5]
    if (host !== new URL(this.relay.httpUrl).host) throw new Error(t('this link belongs to another relay ({host})', { host }))
    if (kind === 'add') return this.startDirect(payload)
    const [invite, secret] = payload.split('.')
    const { proof, key } = c.inviteKeys(secret ?? '')
    const r = await this.relay.request<SpaceInfo & { keys: string }>('join', { invite, proof })
    if (!this.spaces.has(r.space)) {
      const ring = JSON.parse(c.decrypt(key, r.keys, ringContext(r.space, r.epoch)).toString()) as string[]
      const s = this.takeKeys(r, ring)
      if (!s) throw new Error('the invite does not match this space')
      await this.relay.request('seal', { space: r.space, epoch: r.epoch, sealed: c.seal(this.me.boxKey, JSON.stringify(ring), ringContext(r.space, r.epoch)) })
      await this.sync(s)
    }
    if (!this.space(r.space).state.members[this.me.id]?.active) await this.join(r.space)
    return r.space
  }
  /** Fresh key for the current members. */
  async rotate(id: string): Promise<void> {
    const s = this.space(id)
    const epoch = s.ring.length + 1
    const ring = [...s.ring, c.newKey()]
    await this.publish(id, { type: 'key.rotate', epoch, keyHash: c.keyHash(ring[epoch - 1]) })
    const sealed: Record<string, string> = {}
    for (const m of activeMembers(s.state)) sealed[m.id] = c.seal(m.boxKey, JSON.stringify(ring), ringContext(id, epoch))
    await this.relay.request('rotate', { space: id, epoch, sealed })
  }
  async removeMember(id: string, user: string): Promise<void> {
    await this.publish(id, { type: 'member.remove', user })
    await this.rotate(id)
  }
  async setRole(id: string, user: string, role: 'admin' | 'moderator' | 'member' | 'guest'): Promise<void> {
    const was = this.space(id).state.members[user]?.role
    await this.publish(id, { type: 'member.role', user, role })
    // The relay only needs to know who may change the keys.
    if ((was === 'admin') !== (role === 'admin')) await this.relay.request('admin', { space: id, user, admin: role === 'admin' })
  }
  async leave(id: string): Promise<void> {
    const s = this.space(id)
    if (s.state.kind === 'team' && s.state.owner === this.me.id) { await this.relay.request('destroy', { space: id }); if (this.spaces.has(id)) this.forget(id); await this.ensureHome().catch(() => {}); return }
    if (s.state.members[this.me.id]?.active) await this.publish(id, { type: 'member.leave' })
    await this.relay.request('leave', { space: id })
    this.forget(id)
  }
  markRead(id: string, channel: string): void {
    const k = this.data.spaces[id]
    if (!k || k.read[channel] === this.space(id).state.seq) return
    k.read[channel] = this.space(id).state.seq
    this.vault.save()
  }
  async updateProfile(name: string, avatar: string | null): Promise<void> {
    this.data.name = name; this.data.avatar = avatar
    this.vault.save()
    for (const s of this.spaces.values()) if (s.state.members[this.me.id]?.active) await this.publish(s.id, { type: 'member.update', name, avatar })
    this.emit('local')
  }

  // --- files ---------------------------------------------------------------

  async upload(spaceId: string, name: string, mime: string, data: Uint8Array): Promise<FileRef> {
    if (data.length > 26_214_400) throw new Error('files can be up to 25 MB')
    const blob = c.newId(), key = c.newKey()
    await this.relay.putBlob(spaceId, blob, c.encryptBytes(c.unb64(key), data, `airflow/file/v1|${blob}`))
    return { blob, key, name: name.replace(/[/\\\0]/g, '_').slice(-200), mime, size: data.length, hash: c.sha256(data) }
  }
  async download(f: FileRef): Promise<Buffer> {
    const plain = c.decrypt(c.unb64(f.key), await this.relay.getBlob(f.blob), `airflow/file/v1|${f.blob}`)
    if (c.sha256(plain) !== f.hash) throw new Error('file does not match its fingerprint')
    return plain
  }

  // --- your harnesses ------------------------------------------------------

  createHarness(name: string, kind: string, dir: string | null, strict = false): LocalHarness {
    const seed = c.newKey()
    const who = c.identity(seed)
    const h: LocalHarness = { id: who.id, seed, token: 'af_' + c.newKey(), name, kind, dir, cursors: {}, connectedAt: null, strict }
    this.identities.set(h.id, who)
    this.data.harnesses.push(h)
    this.vault.save()
    this.emit('local')
    return h
  }
  harness(id: string): LocalHarness { const h = this.data.harnesses.find((x) => x.id === id); if (!h) throw new Error('unknown harness'); return h }
  async attach(spaceId: string, id: string, config: HarnessConfig): Promise<void> {
    const h = this.harness(id)
    const there = this.space(spaceId).state.harnesses[id]
    await this.publish(spaceId, { type: there?.active ? 'harness.update' : 'harness.add', harness: id, config })
    // It starts from now: old messages are context, not instructions.
    if (!there?.active) h.cursors[spaceId] = this.space(spaceId).state.seq
    this.vault.save()
    this.emit('local')
  }
  async deleteHarness(id: string): Promise<void> {
    for (const s of this.spaces.values()) if (s.state.harnesses[id]?.active) await this.publish(s.id, { type: 'harness.remove', harness: id })
    this.data.harnesses = this.data.harnesses.filter((h) => h.id !== id)
    this.identities.delete(id)
    this.vault.save()
    this.emit('local')
  }
  /** Spaces and rooms this harness is allowed in. */
  homes(id: string): { space: Space; channels: string[] }[] {
    return [...this.spaces.values()].flatMap((space) => {
      const h = space.state.harnesses[id]
      if (!h?.active) return []
      return [{ space, channels: Object.values(space.state.channels).filter((ch) => !ch.archived && inChannel(h, ch.id)).map((ch) => ch.id) }]
    })
  }
}
