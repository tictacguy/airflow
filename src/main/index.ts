// Electron shell: window, IPC, notifications, links.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, Notification, protocol, safeStorage, session, shell } from 'electron'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { b64, identity, newKey, safetyNumber, unb64 } from './crypto.ts'
import { Engine } from './engine.ts'
import { GitHub, GITHUB_CLIENT_ID, type GhPages } from './github.ts'
import { HarnessHost } from './harness-host.ts'
import { Monitor } from './monitor.ts'
import { mimeOf } from './tools.ts'
import { DEFAULT_RELAY, Vault } from './vault.ts'
import { gifs } from './giphy.ts'
import { connect, detect, disconnect, models, refresh, seated, starter, which, type Machine } from './connect.ts'
import { download, look, type Release } from './update.ts'
import { wakeUp } from './wake.ts'
import { bodySchema, fileSchema, harnessConfigSchema, spacePlanSchema } from '../shared/events.ts'
import { LANGUAGES, setLanguage, t, type Language } from '../shared/i18n.ts'
import { guide, HELLO } from '../shared/harnesses.ts'
import { eligibleVoters } from '../shared/reducer.ts'
import type { Boot, Me, Push, SpaceDump, WakeStep } from '../shared/ipc.ts'

// A second identity on the same machine, for trying a space on your own.
const profile = process.env.AIRFLOW_PROFILE?.replace(/[^\w-]/g, '')
if (profile) app.setPath('userData', join(app.getPath('appData'), `Airflow-${profile}`))
if (!app.requestSingleInstanceLock()) app.exit()
// Pages made by agents are shown in a corner of their own: they may run their scripts, but reach neither the app nor the internet.
protocol.registerSchemesAsPrivileged([{ scheme: 'airflow-page', privileges: { standard: true, secure: true } }])
const pages = new Map<string, string>()
const PAGE_RULES = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'"

let win: BrowserWindow | null = null
let vault: Vault
let engine: Engine | null = null
let monitor: Monitor
let github: GitHub
let host: HarnessHost | null = null
let hostError: string | null = null
let pendingLink: string | null = null
let release: Release | null = null
const send = (p: Push): void => { if (win && !win.isDestroyed()) win.webContents.send('push', p) }

function me(): Me | null {
  if (!engine) return null
  const d = engine.data
  return {
    id: engine.me.id, name: d.name, avatar: d.avatar, relay: d.relay, contactLink: engine.contactLink, theme: d.theme, notifications: d.notifications, port: d.port, hostError,
    harnesses: d.harnesses.map(({ id, name, kind, dir, connectedAt, auto, strict, model, repo }) => ({ id, name, kind, dir, connectedAt, auto: !!auto, strict: !!strict, model: model ?? null, repo: repo ?? null })),
    language: d.language ?? 'system', languages: app.getPreferredSystemLanguages(), giphy: !!d.giphyKey,
    github: !!d.githubToken, githubApp: !!GITHUB_CLIENT_ID, read: Object.fromEntries(Object.entries(d.spaces).map(([k, v]) => [k, v.read])), version: app.getVersion(), platform: process.platform
  }
}
const pushMe = (): void => { const m = me(); if (m) send({ t: 'me', me: m }) }
const dump = (id: string): SpaceDump => { const s = engine!.space(id); return { id, events: s.events, error: s.error } }

const speak = (): void => setLanguage(engine?.data.language ?? 'system', app.getPreferredSystemLanguages())
async function openDoor(): Promise<void> {
  host?.close()
  host = new HarnessHost(engine!, monitor, github)
  try { await host.listen(engine!.data.port); hostError = null } catch (e) { hostError = (e as Error).message; host = null }
}
async function startEngine(): Promise<void> {
  const e = (engine = new Engine(vault))
  github = new GitHub(vault)
  monitor = new Monitor(e)
  e.on('status', (status) => send({ t: 'status', status }))
  e.on('space', (s) => send({ t: 'space', space: { id: s.id, events: s.events, error: s.error } }))
  e.on('gone', (space) => send({ t: 'gone', space }))
  e.on('live', (space, author, live) => send({ t: 'live', space, author, live }))
  e.on('local', pushMe)
  e.on('event', (s, event, fresh) => { send({ t: 'event', space: s.id, event }); if (fresh) notify(s.id, event) })
  await openDoor()
  speak()
  if (e.data.version !== app.getVersion()) {
    for (const h of e.data.harnesses) try { refresh(machine(), h, base()) } catch { /* its file has a typo: it keeps the checks it has */ }
    e.data.version = app.getVersion(); vault.save()
  }
  e.start()
}

function notify(space: string, ev: import('../shared/events.ts').SpaceEvent): void {
  if (!engine || win?.isFocused() || !engine.data.notifications || Date.now() - ev.ts > 60_000) return
  const s = engine.space(space).state, b = ev.body
  const mine = (id: string): boolean => id === engine!.me.id
  if (mine(ev.author) || (b.type !== 'message.send' && b.type !== 'poll.create')) return
  const m = s.index.get(ev.id)
  if (!m) return
  const wanted = m.poll ? eligibleVoters(s, m.poll, m.author).includes(engine.me.id)
    : s.kind === 'dm' || m.mentions.includes(engine.me.id) || (m.replyTo !== null && mine(s.index.get(m.replyTo)?.author ?? ''))
  // What agents say to each other never disturbs anybody.
  if (!wanted || s.channels[m.channel].agents) return
  const who = s.harnesses[ev.author]?.config.name ?? s.members[ev.author]?.name ?? 'Airflow'
  const n = new Notification({ title: m.poll ? t('{name} needs a decision', { name: who }) : who, subtitle: s.kind === 'dm' ? undefined : `${s.name} / #${s.channels[m.channel].name}`, body: m.text.slice(0, 200) || t('Sent a file') })
  n.on('click', () => { win?.show(); win?.focus(); send({ t: 'show', space, channel: m.channel }) })
  n.show()
}

function takeLink(link: string | undefined): void {
  if (!link?.startsWith('airflow://')) return
  pendingLink = link
  if (win) { win.show(); win.focus(); send({ t: 'link', link }) }
}

const E = (): Engine => { if (!engine) throw new Error('not ready'); return engine }
const text = z.string()
/** Scripts that take pictures run hidden: they must not open terminals or installers on somebody's screen. */
const openFile = (file: string): Promise<string> => (process.env.AIRFLOW_HIDDEN ? Promise.resolve('') : shell.openPath(file))
/** Opens a terminal behind the window: whoever is writing here keeps writing here. */
async function openBehind(file: string): Promise<void> {
  if (process.env.AIRFLOW_HIDDEN) return
  if (process.platform === 'darwin') await promisify(execFile)('/usr/bin/open', ['-g', file])
  else if (process.platform === 'win32') await promisify(execFile)('cmd.exe', ['/d', '/c', 'start', '/min', '', file], { windowsHide: true })
  else throw new Error('open it yourself and send it the hello message')
}
const base = (): string => `http://127.0.0.1:${E().data.port}`
const machine = (): Machine => ({ home: process.env.AIRFLOW_HOME ?? homedir(), platform: process.platform, env: process.env, data: app.getPath('userData') })
async function wire(id: string): Promise<string[]> {
  const h = E().harness(id)
  const done = await connect(machine(), h, base(), !!h.strict)
  h.auto = true; vault.save(); pushMe()
  return done
}
const waking = new Map<string, AbortController>()
/** Opens an agent and tells the window how it goes. Returns true when its hello message has to be pasted by hand. */
function rouse(id: string, again = false): boolean {
  const h = E().harness(id), s = starter(machine(), h)
  if (!s || (again && s.pasted)) throw new Error(again ? 'close it and open it again yourself' : 'open it yourself and send it the hello message')
  if (hostError) throw new Error(hostError)
  if (s.pasted) clipboard.writeText(HELLO)
  if (again) monitor.replace(h.id)
  waking.get(id)?.abort()
  const stop = new AbortController(); waking.set(id, stop)
  const tell = (step: WakeStep): void => { if (!stop.signal.aborted) send({ t: 'wake', id, step }) }
  void wakeUp(h, { machine: machine(), base: base(), watch: { seen: (x) => monitor.seen(x), state: (x) => monitor.snapshot(x).state }, script: s, open: openBehind, tell, signal: stop.signal })
    .catch(() => tell('closed')).finally(() => { if (waking.get(id) === stop) waking.delete(id) })
  return s.pasted
}
/** Everything the window can ask for. Nothing else crosses the bridge. */
const api: Record<string, (...a: any[]) => unknown> = {
  boot: (): Boot => ({
    me: me(), spaces: engine ? [...engine.spaces.keys()].map(dump) : [], status: engine?.relay.status ?? 'offline', link: pendingLink,
    live: engine ? Object.fromEntries(engine.data.harnesses.map((h) => [h.id, monitor.snapshot(h.id)])) : {}
  }),
  linkSeen: () => { pendingLink = null },
  onboard: async (name: string, avatar: string | null, recovery: string | null, relay: string | null) => {
    if (vault.data) throw new Error('there is already an identity here')
    let seed = newKey()
    if (recovery) {
      const raw = recovery.replace(/[\s]/g, '')
      if (!/^[A-Za-z0-9_-]{43}$/.test(raw) || unb64(raw).length !== 32) throw new Error('that is not a recovery key')
      seed = b64(unb64(raw))
    }
    const url = relay?.trim() ? new URL(relay.trim()) : null
    if (url && url.protocol !== 'wss:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('the relay address must start with wss://')
    identity(seed)
    vault.create({ seed, name: z.string().trim().min(1).max(80).parse(name), avatar, relay: url ? `${url.protocol}//${url.host}` : DEFAULT_RELAY })
    await startEngine()
    pushMe()
  },
  publish: (space, body) => E().publish(text.parse(space), bodySchema.parse(body)),
  createSpace: (input) => { const plan = spacePlanSchema.parse(input); return E().createSpace(plan.name, plan) },
  openLink: (link) => E().openLink(text.parse(link)),
  acceptDirect: (id) => E().join(text.parse(id)),
  leave: (id) => E().leave(text.parse(id)),
  invite: (id, hours, uses) => E().createInvite(text.parse(id), z.number().parse(hours), z.number().parse(uses)),
  removeMember: (id, user) => E().removeMember(text.parse(id), text.parse(user)),
  setRole: (id, user, role) => E().setRole(text.parse(id), text.parse(user), z.enum(['admin', 'moderator', 'member', 'guest']).parse(role)),
  markRead: (id, channel) => { E().markRead(text.parse(id), text.parse(channel)) },
  typing: (id, channel) => E().cast(text.parse(id), { type: 'typing', channel: text.parse(channel) }),
  badge: (n) => { app.setBadgeCount(z.number().int().min(0).parse(n)) },

  upload: (space, name, data: ArrayBuffer) => E().upload(text.parse(space), text.parse(name), mimeOf(text.parse(name)), new Uint8Array(data)),
  file: (ref) => E().download(fileSchema.parse(ref)),
  saveFile: async (input) => {
    const ref = fileSchema.parse(input)
    const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('downloads'), basename(ref.name)) })
    if (r.filePath) await writeFile(r.filePath, await E().download(ref))
  },

  pickFolder: async () => (await dialog.showOpenDialog(win!, { properties: ['openDirectory'] })).filePaths[0] ?? null,
  createHarness: (name, kind, dir: string | null, strict) => {
    const folder = dir && existsSync(dir) ? dir : null, there = seated(machine(), text.parse(kind), folder, E().data.harnesses)
    if (there) throw new Error(folder ? t('{name} already works in that folder. Pick another one', { name: there.name }) : t('{name} already has that seat. Pick a project folder for this one', { name: there.name }))
    return E().createHarness(text.parse(name), text.parse(kind), folder, strict === true).id
  },
  detect: () => detect(machine()),
  connect: (id) => wire(text.parse(id)),
  strict: async (id, on) => { const h = E().harness(text.parse(id)); h.strict = on === true; vault.save(); if (h.auto) await wire(h.id); pushMe() },
  startHarness: (id) => rouse(text.parse(id)),
  startLine: (id) => starter(machine(), E().harness(text.parse(id)))?.line ?? null,
  models: (id) => models(machine(), E().harness(text.parse(id))),
  // A model is chosen when an agent opens. One that is already open keeps its own until it is opened again.
  setModel: (id, model: string | null) => { E().harness(text.parse(id)).model = z.string().regex(/^[\w.@:/-]{1,120}$/).nullable().parse(model); vault.save(); pushMe() },
  reopen: (id) => { rouse(text.parse(id), true) },
  halt: (id) => { monitor.halt(E().harness(text.parse(id)).id) },
  attach: (space, id, config) => E().attach(text.parse(space), text.parse(id), harnessConfigSchema.parse(config)),
  deleteHarness: async (id) => {
    const h = E().harness(text.parse(id))
    // Its token stops working in any case, even when its settings file cannot be cleaned.
    const left = h.auto ? await disconnect(machine(), h).then(() => null, (e: Error) => e.message) : null
    await E().deleteHarness(h.id)
    waking.get(h.id)?.abort()
    if (left) throw new Error(t('unplugged, but its settings still mention Airflow: {files}', { files: left }))
  },
  guide: (id) => { const h = E().harness(text.parse(id)); return guide(h.kind, base(), h.token, !!h.strict) },
  peek: (id, path) => monitor.peek(text.parse(id), text.parse(path)),
  page: (html) => { const id = newKey().replace(/[^A-Za-z0-9]/g, '').toLowerCase(); if (pages.size > 20) pages.delete(pages.keys().next().value!); pages.set(id, z.string().max(26_214_400).parse(html)); return `airflow-page://${id}/` },
  diff: (id, path) => monitor.diff(text.parse(id), text.parse(path)),
  // Shows a changed file, or the project folder, in Finder or Explorer. It never opens the file itself.
  reveal: (id, path: string | null) => {
    const h = E().harness(text.parse(id))
    if (!h.dir) throw new Error('it has no project folder')
    if (path !== null && !monitor.snapshot(h.id).files.some((f) => f.path === path)) throw new Error('this file has no changes')
    shell.showItemInFolder(path === null ? h.dir : join(h.dir, path))
  },

  repo: (repo, force) => github.load(text.parse(repo), force === true),
  repoPage: (repo, what, ask) => github.page(text.parse(repo), text.parse(what) as keyof GhPages, z.object({ at: z.string().max(250), path: z.string().max(2000), id: z.string().regex(/^[0-9a-f]{1,40}$/) }).partial().parse(ask)),
  githubToken: async (token: string | null) => { const login = await github.setToken(token?.trim() || null); pushMe(); return login },
  githubLogin: async () => { const login = await github.deviceLogin((c) => { send({ t: 'device', ...c }); void shell.openExternal('https://github.com/login/device') }); pushMe(); return login },

  // The login of GitHub's own command line tool, if it is here. Read only when somebody presses the button.
  githubCli: async () => {
    const gh = which(machine(), 'gh')
    if (!gh) throw new Error('GitHub\'s command line tool is not on this computer')
    const token = await promisify(execFile)(gh, ['auth', 'token'], { timeout: 10_000, windowsHide: true }).then((r) => r.stdout.trim(), () => '')
    if (!token) throw new Error('GitHub\'s command line tool is here, but nobody signed in to it')
    const login = await github.setToken(token); pushMe(); return login
  },
  hasGithubCli: () => !!which(machine(), 'gh'),
  myRepos: () => github.mine(),
  giphyKey: async (key: string | null) => { const k = key?.trim() || null; if (k) await gifs(k, ''); E().data.giphyKey = k; vault.save(); pushMe() },
  gifs: (query) => { const k = E().data.giphyKey; if (!k) throw new Error('add your Giphy key in Settings first'); return gifs(k, text.parse(query)) },

  profile: (name, avatar) => E().updateProfile(z.string().trim().min(1).max(80).parse(name), avatar),
  settings: async (patch) => {
    const p = z.object({ theme: z.enum(['system', 'light', 'dark']), notifications: z.boolean(), port: z.number().int().min(1024).max(65535), language: z.enum(['system', ...(Object.keys(LANGUAGES) as [Language])]) }).partial().parse(patch)
    const moved = p.port !== undefined && p.port !== E().data.port
    Object.assign(E().data, p); vault.save(); speak()
    if (moved) {
      await openDoor()
      // Their configuration carries the old address.
      for (const h of E().data.harnesses) if (h.auto) await wire(h.id).catch(() => {})
    }
    pushMe()
  },
  recoveryKey: () => E().data.seed.match(/.{1,6}/g)!.join(' '),
  safetyNumber: (id) => safetyNumber(E().me.id, text.parse(id)),
  checkUpdate: async () => { release = await look(app.getVersion(), process.platform, process.arch); return release?.version ?? null },
  getUpdate: async () => {
    if (!release) throw new Error('you already have the latest one')
    const file = await download(release, join(app.getPath('userData'), 'updates'), (percent) => send({ t: 'update', percent }))
    const problem = await openFile(file)
    if (problem) throw new Error(problem)
    // The Windows installer replaces the app on its own. On a Mac people drag it, and that needs the app to be closed.
    if (process.platform === 'win32') setTimeout(() => app.quit(), 800)
  },
  quit: () => { setTimeout(() => app.quit(), 100) }
}
ipcMain.handle('call', async (e, name: string, ...args: unknown[]) => {
  if (e.senderFrame !== win?.webContents.mainFrame) return { error: 'not allowed' }
  try {
    if (!Object.hasOwn(api, name)) throw new Error('unknown call')
    return { ok: await api[name](...args) }
  } catch (err) { return { error: err instanceof z.ZodError ? z.prettifyError(err) : (err as Error).message } }
})

function openWindow(): void {
  const mac = process.platform === 'darwin'
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 900, minHeight: 600, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#151515' : '#fafafa',
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 12 } } : { autoHideMenuBar: true }),
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  // The screenshot script runs in the background, without taking the keyboard from whoever is at the computer.
  if (process.env.AIRFLOW_HIDDEN) app.dock?.hide(); else win.once('ready-to-show', () => win?.show())
  win.on('closed', () => { win = null })
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-frame-navigate', (e) => { if (!e.url.startsWith('airflow-page://')) e.preventDefault() })
  if (process.env.ELECTRON_RENDERER_URL && !app.isPackaged) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

app.setAsDefaultProtocolClient('airflow')
app.on('open-url', (e, url) => { e.preventDefault(); takeLink(url) })
app.on('second-instance', (_e, argv) => { win?.show(); win?.focus(); takeLink(argv.find((a) => a.startsWith('airflow://'))) })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (!win && app.isReady()) openWindow() })
app.on('before-quit', () => { host?.close(); monitor?.stop(); engine?.stop() })

void app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === 'clipboard-sanitized-write'))
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
  protocol.handle('airflow-page', (req) => { const html = pages.get(new URL(req.url).hostname); return new Response(html ?? '', { status: html === undefined ? 404 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_RULES } }) })
  setLanguage('system', app.getPreferredSystemLanguages())
  try {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('This system offers no secure storage, so your keys cannot be protected.')
    vault = new Vault(join(app.getPath('userData'), 'data'), { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b) })
    if (vault.data) await startEngine()
  } catch (e) {
    dialog.showErrorBox('Airflow cannot open your keys', `${(e as Error).message}\n\nNothing was changed. Your data is in ${app.getPath('userData')}.`)
    app.exit(1); return
  }
  takeLink(process.argv.find((a) => a.startsWith('airflow://')))
  openWindow()
})
