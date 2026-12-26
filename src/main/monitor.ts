// What each of your harnesses is doing: state, working tree, usage. Shared with a Space only if you chose to.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { lstat, open, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type { HarnessLive, Step, Usage, Work } from '../shared/events.ts'
import type { Engine } from './engine.ts'
import { secret } from './policy.ts'
import type { LocalHarness } from './vault.ts'

const run = promisify(execFile)
// The folder may belong to a repository somebody else wrote: no hooks, no fsmonitor, no external diff programs.
const git = async (dir: string, ...args: string[]): Promise<string> =>
  (await run('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotepath=false', '-C', dir, ...args], { timeout: 15_000, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })).stdout

const OFFLINE_AFTER = 15 * 60_000
/** `owner/name` of a GitHub address, in any of the ways git writes it. */
export const repoOf = (url: string): string | null => url.trim().match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/)?.[1] ?? null

interface Runtime {
  /** Everything since the last message it sent, and how the files looked when the job began. */
  trace: Step[]; before: Map<string, string>; touched: Set<string>
  halted: boolean; session: string | null; replaced: Set<string>; repoAt: number; treeAt: number
  live: HarnessLive; seen: number; waits: number; asks: number; sent: string; sentAt: number; transcript: { path: string; offset: number; lastId: string; last: number } | null
}
const sign = (f: HarnessLive['files'][number]): string => `${f.status} ${f.add} ${f.del}`

/** Git does not count the lines of files it does not track yet. */
async function countLines(path: string): Promise<number> {
  const s = await lstat(path).catch(() => null)
  if (!s?.isFile() || s.size > 1_000_000) return 0
  const b = await readFile(path).catch(() => Buffer.alloc(0))
  return b.includes(0) ? 0 : b.toString().split('\n').length - (b.at(-1) === 10 ? 1 : 0)
}

export class Monitor {
  private engine: Engine
  private map = new Map<string, Runtime>()
  private timer: NodeJS.Timeout
  private busy = false

  constructor(engine: Engine) {
    this.engine = engine
    this.timer = setInterval(() => void this.tick(), 4000)
  }
  stop(): void { clearInterval(this.timer) }

  private rt(id: string): Runtime {
    let r = this.map.get(id)
    if (!r) {
      r = { live: { type: 'harness', harness: id, state: 'offline', text: '', channel: null, branch: null, files: [], usage: null, steps: [], since: null }, trace: [], before: new Map(), touched: new Set(), halted: false, session: null, replaced: new Set(), repoAt: 0, treeAt: 0, seen: 0, waits: 0, asks: 0, sent: '', sentAt: 0, transcript: null }
      this.map.set(id, r)
    }
    return r
  }
  snapshot(id: string): HarnessLive { return this.rt(id).live }
  /** When it last talked to us since the app was opened. Zero if it never did. */
  seen(id: string): number { return this.rt(id).seen }
  touch(id: string): void {
    const r = this.rt(id)
    const wasOffline = r.live.state === 'offline'
    r.seen = Date.now()
    if (wasOffline) { r.live.state = 'idle'; this.flush(id); void this.tick() }
  }
  /** A job begins: from here on, what it does is remembered for its answer. */
  begin(id: string, channel: string): void {
    const r = this.rt(id)
    r.halted = false; r.trace = []; r.touched.clear(); r.before = new Map(r.live.files.map((f) => [f.path, sign(f)])); r.live.steps = []
    this.set(id, { state: 'working', text: '', channel }, Date.now())
  }
  step(id: string, s: Step, path?: string): void {
    const r = this.rt(id)
    r.live.since ??= Date.now()
    if (path) r.touched.add(path)
    const last = r.trace.at(-1)
    if (last?.label !== s.label) { r.trace = [...r.trace, s].slice(-40); r.live.steps = [...r.live.steps, s].slice(-8) }
    this.set(id, { state: 'working', text: s.label })
  }
  /** What was done since the last answer. The next one starts from a clean sheet. */
  async takeWork(id: string): Promise<Work | undefined> {
    const h = this.engine.harness(id), r = this.rt(id)
    // Git usually answers in a few milliseconds. In a huge repository the last look is good enough: nobody waits for this.
    if (h.dir) await Promise.race([this.readTree(h.dir, r).catch(() => {}), new Promise((ok) => setTimeout(ok, 150))])
    const files = r.live.files.filter((f) => r.before.get(f.path) !== sign(f) || [...r.touched].some((p) => p.replaceAll('\\', '/').endsWith('/' + f.path))).slice(0, 50)
    const w = { steps: r.trace.map((s) => ({ ...s })), files, ms: r.live.since ? Math.max(0, Date.now() - r.live.since) : 0 }
    r.trace = []; r.touched.clear(); r.before = new Map(r.live.files.map((f) => [f.path, sign(f)]))
    return w.steps.length || w.files.length ? w : undefined
  }
  halt(id: string): void { const r = this.rt(id); r.halted = true; this.set(id, { text: '' }) }
  halted(id: string): boolean { return this.rt(id).halted }
  /** Notes which session is talking. False when another one took its place. */
  session(id: string, session: unknown): boolean {
    const r = this.rt(id)
    if (typeof session !== 'string') return true
    if (r.replaced.has(session)) return false
    r.session = session
    return true
  }
  /** A new session takes over: the old one is told to stop as soon as it talks to us. */
  replace(id: string): void {
    const r = this.rt(id)
    if (r.session) r.replaced.add(r.session)
    r.session = null
    this.engine.emit('replaced', id)
  }
  /** The program hung up while it was listening. If it does not come back soon, it was closed. */
  left(id: string): void { this.rt(id).seen = Date.now() - OFFLINE_AFTER + 45_000 }
  set(id: string, patch: Partial<Pick<HarnessLive, 'state' | 'text' | 'channel'>>, since?: number): void {
    const r = this.rt(id)
    if (patch.text !== undefined) patch.text = patch.text.slice(0, 300)
    Object.assign(r.live, patch)
    if (since) r.live.since = since; else if (patch.state && patch.state !== 'working' && patch.state !== 'waiting') { r.live.since = null; r.live.steps = [] }
    this.flush(id)
  }
  /** Marks the harness as listening (or waiting for a decision) while a call is parked here. */
  async during<T>(id: string, kind: 'waits' | 'asks', work: () => Promise<T>): Promise<T> {
    const r = this.rt(id)
    const before = r.live.state
    r[kind]++
    this.set(id, kind === 'waits' ? { state: 'listening', text: '' } : { state: 'waiting' })
    try { return await work() } finally {
      r[kind]--
      r.seen = Date.now()
      if (!r.waits && !r.asks) this.set(id, { state: kind === 'asks' && before === 'working' ? 'working' : 'idle' })
    }
  }
  usage(id: string, u: Partial<Usage>): void {
    const r = this.rt(id)
    r.live.usage = { tokens: 0, model: null, context: null, limits: [], ...r.live.usage, ...u }
    this.flush(id)
  }
  private flush(id: string): void {
    const r = this.rt(id)
    const text = JSON.stringify(r.live)
    if (text === r.sent && Date.now() - r.sentAt < 20_000) return
    r.sent = text; r.sentAt = Date.now()
    for (const { space } of this.engine.homes(id)) {
      this.engine.emit('live', space.id, id, structuredClone(r.live))
      const cfg = space.state.harnesses[id].config
      this.engine.cast(space.id, {
        ...r.live,
        ...(cfg.shareActivity ? {} : { text: '', branch: null, files: [], steps: [] }),
        usage: cfg.shareUsage ? r.live.usage : null
      }, id)
    }
  }

  private async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      for (const h of this.engine.data.harnesses) {
        const r = this.rt(h.id)
        if (h.dir && Date.now() - r.repoAt > 60_000) { r.repoAt = Date.now(); await this.readRepo(h) }
        if (r.live.state === 'offline') continue
        if (!r.waits && !r.asks && Date.now() - r.seen > OFFLINE_AFTER) { this.set(h.id, { state: 'offline', text: '' }); continue }
        // A repository that is slow to read is read less often, so that the agent working in it keeps the disk for itself.
        if (h.dir && Date.now() >= r.treeAt) { const from = Date.now(); await this.readTree(h.dir, r).catch(() => { r.live.branch = null; r.live.files = [] }); r.treeAt = Date.now() + Math.min(60_000, (Date.now() - from) * 20) }
        if (h.kind === 'codex' && h.dir) await this.readCodex(h, r).catch(() => {})
        this.flush(h.id)
      }
    } finally { this.busy = false }
  }
  /** The Space sees which repository an agent is on, if its owner shares what it does. */
  private async readRepo(h: LocalHarness): Promise<void> {
    const repo = repoOf(await git(h.dir!, 'remote', 'get-url', 'origin').catch(() => ''))
    if (h.repo !== repo) { h.repo = repo; this.engine.vault.save(); this.engine.emit('local') }
    if (this.engine.relay.status !== 'online') return
    for (const { space } of this.engine.homes(h.id)) {
      const there = space.state.harnesses[h.id], shown = there.config.shareActivity ? repo : null
      if (there.repo !== shown) await this.engine.publish(space.id, { type: 'harness.repo', repo: shown }, h.id).catch(() => {})
    }
  }
  private async readTree(dir: string, r: Runtime): Promise<void> {
    const status = (await git(dir, 'status', '--porcelain=v1', '--branch', '--untracked-files=all', '--no-renames', '-z')).split('\0').filter(Boolean)
    r.live.branch = (status.shift() ?? '').replace(/^## (No commits yet on )?/, '').split('...')[0].slice(0, 200) || null
    const lines = new Map<string, [number, number]>()
    const diff = await git(dir, 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--numstat', '-z', 'HEAD').catch(() => '')
    for (const l of diff.split('\0')) { const [a, d, p] = l.split('\t'); if (p) lines.set(p, [Number(a) || 0, Number(d) || 0]) }
    r.live.files = await Promise.all(status.slice(0, 200).map(async (l) => {
      const path = l.slice(3), code = l.slice(0, 2).trim()
      const [add, del] = lines.get(path) ?? [code === '??' ? await countLines(join(dir, path)) : 0, 0]
      return { path: path.slice(0, 500), add, del, status: code }
    }))
  }
  /** A changed file as it is now, to look at it. Like the patch, it never leaves this machine. */
  async peek(id: string, path: string): Promise<string> {
    const h = this.engine.harness(id)
    if (!h.dir) throw new Error('it has no project folder')
    const root = await realpath(h.dir), file = await realpath(join(root, path)).catch(() => { throw new Error('that file is not there any more') })
    if (!file.startsWith(root + sep) || secret(file)) throw new Error('that file may hold secrets, so I will not open it')
    if ((await stat(file)).size > 3_000_000) throw new Error('that file is too big to show here')
    return readFile(file, 'utf8')
  }
  /** The patch of one changed file. Only for your own harnesses, it never leaves this machine. */
  async diff(id: string, path: string): Promise<string> {
    const h = this.engine.harness(id)
    const f = this.rt(id).live.files.find((x) => x.path === path)
    if (!h.dir || !f) throw new Error('this file has no changes')
    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames']
    if (f.status !== '??') return git(h.dir, ...args, 'HEAD', '--', path)
    // Comparing with an empty file exits with 1 when they differ, which is always.
    return git(h.dir, ...args, '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', path).catch((e: { stdout?: string }) => e.stdout ?? '')
  }

  /** Claude Code hooks tell us where the session transcript is: count the tokens of the new lines. */
  async readTranscript(id: string, path: string): Promise<void> {
    if (!resolve(path).startsWith(join(homedir(), '.claude')) || !path.endsWith('.jsonl')) return
    const r = this.rt(id)
    if (r.transcript?.path !== path) r.transcript = { path, offset: 0, lastId: '', last: 0 }
    const t = r.transcript
    const size = (await stat(path).catch(() => null))?.size ?? 0
    if (size <= t.offset) return
    const f = await open(path)
    try {
      const buf = Buffer.alloc(Math.min(size - t.offset, 64 * 1024 * 1024))
      await f.read(buf, 0, buf.length, t.offset)
      const end = buf.lastIndexOf(10) + 1
      t.offset += end
      let tokens = r.live.usage?.tokens ?? 0
      for (const line of buf.subarray(0, end).toString().split('\n')) {
        if (!line.includes('"usage"')) continue
        try {
          const m = (JSON.parse(line) as { message?: { id?: string; usage?: Record<string, number> } }).message
          if (!m?.usage || !m.id) continue
          const n = (m.usage.input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0) + (m.usage.output_tokens ?? 0)
          // One reply is written on several lines with the same id and the same counters.
          tokens += m.id === t.lastId ? n - t.last : n
          t.lastId = m.id; t.last = n
        } catch { /* not a message */ }
      }
      this.usage(id, { tokens })
    } finally { await f.close() }
  }
  /** Codex writes its token counts and rate limits in the session log of the folder. */
  private async readCodex(h: LocalHarness, r: Runtime): Promise<void> {
    for (const daysAgo of [0, 1]) {
      const d = new Date(Date.now() - daysAgo * 86_400_000)
      const dir = join(homedir(), '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().reverse().slice(0, 10)) {
        const lines = (await readFile(join(dir, name), 'utf8')).split('\n')
        if (!lines[0].includes(JSON.stringify(h.dir))) continue
        const last = lines.findLast((l) => l.includes('"token_count"'))
        if (last) r.live.usage = codexUsage(last) ?? r.live.usage
        return
      }
    }
  }
}

interface CodexWindow { used_percent: number; window_minutes?: number; resets_at?: number }
export function codexUsage(line: string): Usage | null {
  const p = (JSON.parse(line) as { payload?: { type?: string; info?: { total_token_usage?: { total_tokens?: number }; last_token_usage?: { total_tokens?: number }; model_context_window?: number }; rate_limits?: { primary?: CodexWindow; secondary?: CodexWindow } } }).payload
  if (p?.type !== 'token_count') return null
  const window = p.info?.model_context_window, used = p.info?.last_token_usage?.total_tokens
  return {
    tokens: p.info?.total_token_usage?.total_tokens ?? 0, model: null,
    context: window && used ? Math.round((used / window) * 100) : null,
    limits: [p.rate_limits?.primary, p.rate_limits?.secondary].filter((w) => !!w).map((w) => ({
      label: !w.window_minutes ? 'limit' : w.window_minutes >= 1440 ? `${Math.round(w.window_minutes / 1440)}d` : `${Math.round(w.window_minutes / 60)}h`,
      used: w.used_percent, resetsAt: w.resets_at ? w.resets_at * 1000 : null
    }))
  }
}
