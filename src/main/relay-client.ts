// One authenticated WebSocket to the relay, reconnecting on its own.
import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
import { signBoxKey, type Identity } from './crypto.ts'

export interface SpaceInfo { space: string; epoch: number; head: number; sealed: string | null }
export type RelayStatus = 'connecting' | 'online' | 'offline'
type Msg = Record<string, unknown>

export class RelayClient extends EventEmitter<{ status: [RelayStatus]; ready: [SpaceInfo[]]; push: [Msg] }> {
  status: RelayStatus = 'offline'
  private ws: WebSocket | null = null
  private token = ''
  private rid = 0
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private retry: NodeJS.Timeout | null = null
  private delay = 500
  private stopped = false
  readonly url: string
  private me: Identity

  constructor(url: string, me: Identity) { super(); this.url = url; this.me = me }
  get httpUrl(): string { return this.url.replace(/^ws/, 'http') }

  connect(): void {
    this.stopped = false
    this.set('connecting')
    const ws = (this.ws = new WebSocket(this.url + '/ws', { maxPayload: 32 * 1024 * 1024, handshakeTimeout: 10_000 }))
    let silence: NodeJS.Timeout
    const heard = (): void => { clearTimeout(silence); silence = setTimeout(() => ws.terminate(), 75_000) }
    heard()
    ws.on('ping', heard)
    ws.on('error', () => {})
    ws.on('close', () => {
      clearTimeout(silence)
      this.token = ''
      for (const w of this.waiting.values()) w.reject(new Error('connection to the relay was lost'))
      this.waiting.clear()
      if (this.stopped) return
      this.set('offline')
      this.retry = setTimeout(() => this.connect(), this.delay * (0.7 + Math.random() * 0.6))
      this.delay = Math.min(this.delay * 2, 30_000)
    })
    ws.on('message', (raw) => {
      heard()
      const m = JSON.parse(String(raw)) as Msg
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'auth', user: this.me.id, boxKey: this.me.boxKey, boxSig: signBoxKey(this.me), sig: this.me.sign(`airflow/auth/v1|${this.url}|${String(m.nonce)}`) }))
      } else if (m.t === 'ready') {
        this.token = m.token as string
        this.delay = 500
        this.set('online')
        this.emit('ready', m.spaces as SpaceInfo[])
      } else if (typeof m.rid === 'number') {
        const w = this.waiting.get(m.rid)
        this.waiting.delete(m.rid)
        if (typeof m.error === 'string') w?.reject(new Error(m.error)); else w?.resolve(m.ok)
      } else if (m.t) this.emit('push', m)
    })
  }
  close(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    this.ws?.close()
    this.set('offline')
  }
  request<T = unknown>(t: string, body: Msg): Promise<T> {
    if (this.status !== 'online') return Promise.reject(new Error('you are offline'))
    const rid = ++this.rid
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(rid, { resolve: resolve as (v: unknown) => void, reject })
      this.ws!.send(JSON.stringify({ t, rid, ...body }))
    })
  }
  async putBlob(space: string, id: string, data: Buffer): Promise<void> {
    const r = await fetch(`${this.httpUrl}/blob/${id}?space=${space}`, { method: 'PUT', body: new Uint8Array(data), headers: { authorization: `Bearer ${this.token}` } })
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `upload failed (${r.status})`)
  }
  async getBlob(id: string): Promise<Buffer> {
    const r = await fetch(`${this.httpUrl}/blob/${id}`, { headers: { authorization: `Bearer ${this.token}` } })
    if (!r.ok) throw new Error('file is not available')
    return Buffer.from(await r.arrayBuffer())
  }
  private set(s: RelayStatus): void { if (s !== this.status) { this.status = s; this.emit('status', s) } }
}
