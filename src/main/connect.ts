// Connects a harness by editing its own configuration, so that nobody has to copy tokens around.
// It only adds or removes Airflow's entry: comments, order and everything else in the file stay as they are.
import { t } from '../shared/i18n.ts'
import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, delimiter, dirname, join, relative, resolve } from 'node:path'
import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser'
import { parseDocument } from 'yaml'
import { HELLO, claudeHooks, entryFor } from '../shared/harnesses.ts'
import type { LocalHarness } from './vault.ts'

export interface Machine { home: string; platform: NodeJS.Platform; env: NodeJS.ProcessEnv; /** Where backups and start scripts go. */ data: string }
/** `folder` says if it can be set up for one project only: that is what allows several of the same kind. */
export interface Found { kind: string; auto: boolean; folder: 'must' | 'can' | 'no'; starts: boolean }
type Path = (string | number)[]

// --- finding things on this computer -----------------------------------------

const windows = (m: Machine): boolean => m.platform === 'win32'
const appData = (m: Machine): string => (windows(m) ? m.env.APPDATA ?? join(m.home, 'AppData/Roaming') : m.platform === 'darwin' ? join(m.home, 'Library/Application Support') : join(m.home, '.config'))

/** Apps opened from the Dock get a short PATH, so the usual install folders are searched as well. */
export function which(m: Machine, bin: string): string | null {
  const usual = ['.local/bin', '.opencode/bin', '.bun/bin', '.cargo/bin', '.npm-global/bin', '.volta/bin', 'go/bin'].map((d) => join(m.home, d))
  const dirs = [...(m.env.PATH ?? '').split(delimiter), ...usual, ...(windows(m) ? [join(appData(m), 'npm')] : ['/opt/homebrew/bin', '/usr/local/bin'])]
  for (const d of dirs) for (const ext of windows(m) ? ['.exe', '.cmd'] : ['']) {
    const p = join(d || '.', bin + ext)
    if (d && existsSync(p) && statSync(p).isFile()) return p
  }
  return null
}

interface Way {
  bin?: string
  /** Any of these on disk means that it is installed. */
  traces: (m: Machine) => string[]
  /** The files to edit. Only those of an installed variant are returned. */
  files?: (m: Machine) => string[]
  /** Its settings for one project, when it reads them from there. The first one that exists is used. */
  project?: string[]
  /** How to open it with a first message. Without it, the message goes to the clipboard. */
  args?: (hello: string) => string[]
  /** How to open it with a given model. */
  model?: (name: string) => string[]
}
const inHome = (...p: string[]) => (m: Machine): string[] => p.map((x) => join(m.home, x))
const firstExisting = (list: string[]): string[] => [list.find(existsSync) ?? list[0]]
/** Settings of a VS Code extension, in every editor that has it. */
const extension = (id: string, file: string) => (m: Machine): string[] =>
  ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf'].map((app) => join(appData(m), app, 'User/globalStorage', id)).filter(existsSync).map((d) => join(d, 'settings', file))

export const WAYS: Record<string, Way> = {
  'claude-code': { bin: 'claude', traces: () => [], args: (t) => [t], model: (n) => ['--model', n] },
  codex: { bin: 'codex', traces: inHome('.codex'), files: inHome('.codex/config.toml'), project: ['.codex/config.toml'], args: (t) => [t], model: (n) => ['-m', n] },
  opencode: { bin: 'opencode', traces: inHome('.config/opencode'), files: (m) => firstExisting(inHome('.config/opencode/opencode.json', '.config/opencode/opencode.jsonc')(m)), project: ['.opencode/opencode.json', '.opencode/opencode.jsonc'], args: (t) => ['--prompt', t], model: (n) => ['-m', n] },
  'hermes-agent': { bin: 'hermes', traces: inHome('.hermes/config.yaml'), files: inHome('.hermes/config.yaml'), args: (t) => ['chat', '-q', t] },
  goose: { bin: 'goose', traces: inHome('.config/goose'), files: (m) => [windows(m) ? join(appData(m), 'Block/goose/config/config.yaml') : join(m.home, '.config/goose/config.yaml')], args: (t) => ['run', '-s', '-t', t] },
  cursor: { traces: inHome('.cursor'), files: inHome('.cursor/mcp.json'), project: ['.cursor/mcp.json'] },
  windsurf: { traces: inHome('.codeium/windsurf'), files: inHome('.codeium/windsurf/mcp_config.json') },
  zed: { traces: (m) => [windows(m) ? join(appData(m), 'Zed') : join(m.home, '.config/zed')], files: (m) => [windows(m) ? join(appData(m), 'Zed/settings.json') : join(m.home, '.config/zed/settings.json')] },
  cline: { bin: 'cline', traces: (m) => [...extension('saoudrizwan.claude-dev', '')(m).map(dirname), join(m.home, '.cline')], files: (m) => [...extension('saoudrizwan.claude-dev', 'cline_mcp_settings.json')(m), ...(existsSync(join(m.home, '.cline')) ? inHome('.cline/data/settings/cline_mcp_settings.json')(m) : [])] },
  'roo-code': { traces: (m) => extension('rooveterinaryinc.roo-cline', '')(m).map(dirname), files: extension('rooveterinaryinc.roo-cline', 'mcp_settings.json'), project: ['.roo/mcp.json'] },
  'kilo-code': { traces: (m) => extension('kilocode.kilo-code', '')(m).map(dirname), files: extension('kilocode.kilo-code', 'mcp_settings.json') },
  continue: { traces: inHome('.continue'), files: inHome('.continue/mcpServers/airflow.yaml') },
  crush: { bin: 'crush', traces: inHome('.config/crush'), files: inHome('.config/crush/crush.json') },
  'qwen-code': { bin: 'qwen', traces: inHome('.qwen'), files: inHome('.qwen/settings.json'), project: ['.qwen/settings.json'] },
  'kimi-cli': { bin: 'kimi', traces: inHome('.kimi'), files: inHome('.kimi/mcp.json') }
}
const present = (m: Machine, w: Way): boolean => !!(w.bin && which(m, w.bin)) || w.traces(m).some(existsSync)
export const detect = (m: Machine): Found[] => Object.entries(WAYS).filter(([, w]) => present(m, w)).map(([kind, w]) => ({ kind, auto: kind === 'claude-code' || w.files!(m).length > 0, folder: kind === 'claude-code' ? 'must' : w.project ? 'can' : 'no', starts: !!(w.bin && which(m, w.bin)) }))

// --- editing files -----------------------------------------------------------

const read = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '')
const name = (m: Machine, file: string): string => (file.startsWith(m.home) ? '~' + file.slice(m.home.length) : file).replaceAll('\\', '/')

/** Keeps a copy of the previous version, then replaces the file in one step. */
function write(m: Machine, link: string, text: string): void {
  // Dotfiles are often links into a repository: follow them instead of replacing them.
  const file = existsSync(link) ? realpathSync(link) : link
  if (read(file) === text) return
  mkdirSync(dirname(file), { recursive: true })
  let mode = 0o600
  if (existsSync(file)) {
    mode = statSync(file).mode & 0o777
    const keep = join(m.data, 'backups'); mkdirSync(keep, { recursive: true, mode: 0o700 })
    const copy = join(keep, `${new Date().toISOString().replace(/[:.]/g, '-')}-${basename(dirname(file))}-${basename(file)}`)
    copyFileSync(file, copy); chmodSync(copy, 0o600)
  }
  const tmp = `${file}.airflow-tmp`
  writeFileSync(tmp, text, { mode }); renameSync(tmp, file)
}
function readJson(m: Machine, file: string): { text: string; data: any } {
  const text = read(file), errors: ParseError[] = []
  const data = text.trim() ? parse(text, errors, { allowTrailingComma: true }) : {}
  if (errors.length || typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error(t('{file} has a typo in it, so I left it alone. Fix it and try again.', { file: name(m, file) }))
  return { text: text.trim() ? text : '{}\n', data }
}
function setJson(text: string, path: Path, value: unknown): string {
  const indent = /^\t/m.test(text) ? { insertSpaces: false, tabSize: 1 } : { insertSpaces: true, tabSize: text.match(/^( +)"/m)?.[1].length ?? 2 }
  return applyEdits(text, modify(text, path, value, { formattingOptions: { ...indent, eol: text.includes('\r\n') ? '\r\n' : '\n' } }))
}
const tomlBlock = /^\[mcp_servers\.airflow(\.[^\]]*)?\][^\n]*\n?(?:(?!\s*\[)[^\n]*\n?)*/gm

const SPARE = 'airflow-chat'
/** Adds (or, with null, removes) the entry in one file. */
function edit(m: Machine, kind: string, file: string, entry: ReturnType<typeof entryFor> | null, moved = false): void {
  const path = entryFor(kind, '', '')!.path
  if (kind === 'continue') { if (entry) write(m, file, entry.text); else rmSync(file, { force: true }); return }
  if (!entry && !existsSync(file)) return
  if (file.endsWith('.toml')) {
    const rest = read(file).replace(tomlBlock, '').trimEnd()
    write(m, file, entry ? `${rest}${rest ? '\n\n' : ''}${entry.text}\n` : rest + '\n')
  } else if (file.endsWith('.yaml')) {
    const doc = parseDocument(read(file))
    if (doc.errors.length) throw new Error(t('{file} has a typo in it, so I left it alone. Fix it and try again.', { file: name(m, file) }))
    const spare = kind === 'hermes-agent' ? [path[0], SPARE] : null, had = [path, ...(spare ? [spare] : [])].filter((p) => doc.hasIn(p))
    if (!entry && !had.length) return
    // Hermes only notices that a name is new, so its entry can move between two names.
    const to = entry && spare && moved ? (doc.hasIn(path) ? spare : path) : had[0] ?? path
    for (const p of had) if (!entry || p !== to) doc.deleteIn(p)
    if (entry) doc.setIn(to, doc.createNode(entry.value))
    write(m, file, doc.toString({ lineWidth: 0 }))
  } else {
    const { text, data } = readJson(m, file)
    if (!entry && path.reduce((o: any, k) => o?.[k], data) === undefined) return
    write(m, file, setJson(text, path, entry ? entry.value : undefined))
  }
}

// --- Claude Code: its own command for the server, plus the hooks that enforce permissions -----------

function run(m: Machine, bin: string, args: string[], cwd: string): Promise<void> {
  // A .cmd file only runs through the shell. The arguments are ours: a URL and a base64url token.
  const cmd = bin.endsWith('.cmd')
  return new Promise((ok, no) => execFile(cmd ? `"${bin}"` : bin, cmd ? args.map((a) => `"${a}"`) : args, { cwd, timeout: 30_000, env: m.env, shell: cmd, windowsHide: true }, (e, _out, err) => (e ? no(new Error((err || e.message).trim().split('\n')[0])) : ok())))
}
const CLAUDE_FILE = '.claude/settings.local.json'
type HookEntry = { hooks?: { url?: string }[] }
const isOurs = (h: HookEntry): boolean => !!h.hooks?.some((x) => /^http:\/\/127\.0\.0\.1:\d+\/hook$/.test(x.url ?? ''))
const isOurLine = (s: any): boolean => /127\.0\.0\.1:\d+\/statusline/.test(s?.command ?? '')
function claudeFile(m: Machine, dir: string, base: string, token: string, strict: boolean, on: boolean): void {
  const file = join(dir, CLAUDE_FILE)
  if (!on && !existsSync(file)) return
  let { text, data } = readJson(m, file)
  for (const [event, ours] of Object.entries(claudeHooks(base, token, strict))) {
    const others = ((data.hooks?.[event] ?? []) as HookEntry[]).filter((h) => !isOurs(h))
    if (on || data.hooks?.[event]) text = setJson(text, ['hooks', event], on ? [...others, ours] : others.length ? others : undefined)
  }
  const allow = ((data.permissions?.allow ?? []) as string[]).filter((x) => x !== 'mcp__airflow')
  if (on || data.permissions?.allow) text = setJson(text, ['permissions', 'allow'], on ? [...allow, 'mcp__airflow'] : allow.length ? allow : undefined)
  // Plan limits come from the status line. A status line that somebody chose is never replaced.
  const taken = [data, ...['.claude/settings.json'].flatMap((f) => [join(dir, f), join(m.home, f)]).map((f) => { try { return readJson(m, f).data } catch { return {} } })].some((d) => d.statusLine && !isOurLine(d.statusLine))
  if (on && !taken && !windows(m)) text = setJson(text, ['statusLine'], { type: 'command', command: `curl -s -m 2 -H 'Authorization: Bearer ${token}' --data-binary @- ${base}/statusline` })
  if (!on && isOurLine(data.statusLine)) text = setJson(text, ['statusLine'], undefined)
  write(m, file, text)
}
/** The file holds a private key, so it must never be committed. The list of ignored files is local to the clone. */
async function keepOutOfGit(m: Machine, dir: string, file: string): Promise<void> {
  let root = realpathSync(dir)
  const inside = join(root, relative(dir, file))
  while (!existsSync(join(root, '.git'))) { const up = dirname(root); if (up === root) return; root = up }
  const path = relative(root, inside).replaceAll('\\', '/')
  const git = which(m, 'git') ?? 'git'
  // It answers with an error for a file that it does not follow, which is what we want.
  if (await run(m, git, ['-C', root, 'ls-files', '--error-unmatch', '--', path], root).then(() => true, () => false)) throw new Error(t('{file} is shared through git, so I won\'t put a private key in it. Take it out of git first', { file: path }))
  // In a worktree .git is a file that points to the real folder, and the list lives in the shared one.
  let real = join(root, '.git')
  if (statSync(real).isFile()) real = resolve(root, read(real).replace(/^gitdir:\s*/, '').trim())
  const common = read(join(real, 'commondir')).trim()
  const list = join(common ? resolve(real, common) : real, 'info/exclude'), line = path.replace(/[\\*?[]/g, '\\$&'), text = read(list)
  if (text.split('\n').includes(line)) return
  mkdirSync(dirname(list), { recursive: true })
  writeFileSync(list, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
}

// --- the three things the app asks for ----------------------------------------

const projectFile = (kind: string, dir: string): string | null => { const p = WAYS[kind]?.project; return p ? firstExisting(p.map((x) => join(dir, x)))[0] : null }
/** Every file that may hold the entry of an agent of this kind. */
function places(m: Machine, kind: string, dir: string | null): string[] {
  if (kind === 'claude-code') return dir ? [join(dir, CLAUDE_FILE)] : []
  const own = dir && projectFile(kind, dir)
  return [...(own ? [own] : []), ...(WAYS[kind]?.files?.(m) ?? [])]
}
/** An agent stays where it was set up. A new one goes in its project when it has one, so that several can live side by side. */
function target(m: Machine, h: Pick<LocalHarness, 'kind' | 'dir' | 'token'>): string[] {
  const all = places(m, h.kind, h.dir), own = h.dir && projectFile(h.kind, h.dir)
  const used = h.token ? all.filter((f) => read(f).includes(h.token)) : []
  return used.length ? used : own ? [own] : all
}
/** The agent that already sits where a new one would go. */
export const seated = (m: Machine, kind: string, dir: string | null, others: LocalHarness[]): LocalHarness | undefined => {
  const texts = target(m, { kind, dir, token: '' }).map(read)
  return others.find((o) => o.kind === kind && texts.some((x) => x.includes(o.token)))
}
/** Returns what was done, in words. */
export async function connect(m: Machine, h: LocalHarness, base: string, strict: boolean): Promise<string[]> {
  const way = WAYS[h.kind]
  if (!way) throw new Error('this one needs a hand from you')
  if (h.kind === 'claude-code') {
    const bin = which(m, 'claude')
    if (!bin) throw new Error('I cannot find the claude command on this computer')
    if (!h.dir || !existsSync(h.dir)) throw new Error('pick a project folder first')
    await keepOutOfGit(m, h.dir, join(h.dir, CLAUDE_FILE))
    claudeFile(m, h.dir, base, h.token, strict, true)
    await run(m, bin, ['mcp', 'remove', '--scope', 'local', 'airflow'], h.dir).catch(() => {})
    await run(m, bin, ['mcp', 'add', '--scope', 'local', '--transport', 'http', 'airflow', `${base}/mcp`, '--header', `Authorization: Bearer ${h.token}`], h.dir)
    return [t('Added Airflow to {place}', { place: `Claude Code (${basename(h.dir)})` }), t('Switched on the permission checks')]
  }
  const files = target(m, h)
  if (!files.length) throw new Error('I cannot find where it keeps its settings')
  if (h.dir && files[0] === projectFile(h.kind, h.dir)) await keepOutOfGit(m, h.dir, files[0])
  for (const f of files) edit(m, h.kind, f, entryFor(h.kind, base, h.token))
  return files.map((f) => t('Added Airflow to {place}', { place: h.dir && f.startsWith(h.dir) ? join(basename(h.dir), f.slice(h.dir.length)).replaceAll('\\', '/') : name(m, f) }))
}
/** Takes out only an entry that carries this harness's token. */
export async function disconnect(m: Machine, h: LocalHarness): Promise<void> {
  const way = WAYS[h.kind]
  if (!way) return
  if (h.kind === 'claude-code') {
    if (!h.dir || !read(join(h.dir, CLAUDE_FILE)).includes(h.token)) return
    claudeFile(m, h.dir, '', h.token, false, false)
    const bin = which(m, 'claude')
    if (bin) await run(m, bin, ['mcp', 'remove', '--scope', 'local', 'airflow'], h.dir).catch(() => {})
    return
  }
  for (const f of places(m, h.kind, h.dir)) if (read(f).includes(h.token)) edit(m, h.kind, f, null)
}
/** Hermes keeps a service running all day, and every window it opens uses the connections of that service. */
export function serviceOf(m: Machine, h: Pick<LocalHarness, 'kind' | 'auto'>): boolean {
  if (h.kind !== 'hermes-agent' || !h.auto) return false
  try { process.kill(Number(JSON.parse(read(join(m.home, '.hermes/gateway.pid'))).pid), 0); return true } catch { return false }
}
/** Makes that service connect again: it does so within a minute when it finds an entry with a name it does not know. */
export function newLine(m: Machine, h: LocalHarness, base: string): void { for (const f of target(m, h)) edit(m, h.kind, f, entryFor(h.kind, base, h.token), true) }
/** After an update: the checks of an agent that Airflow set up are written again, in case there are new ones. */
export function refresh(m: Machine, h: LocalHarness, base: string): void {
  if (h.kind === 'claude-code' && h.auto && h.dir && read(join(h.dir, CLAUDE_FILE)).includes(h.token)) claudeFile(m, h.dir, base, h.token, !!h.strict, true)
}
/** Models that this agent can be opened with. Null when Airflow cannot choose one for it. */
export async function models(m: Machine, h: LocalHarness): Promise<string[] | null> {
  const way = WAYS[h.kind], bin = way?.model && way.bin && which(m, way.bin)
  if (!bin) return null
  // Names that always mean the latest of each family.
  if (h.kind === 'claude-code') return ['opus', 'sonnet', 'haiku', 'fable']
  if (h.kind === 'codex') {
    try { return (JSON.parse(read(join(m.home, '.codex/models_cache.json'))).models as { slug: string; visibility?: string }[]).filter((x) => x.visibility !== 'hide').map((x) => x.slug).slice(0, 60) } catch { return [] }
  }
  const cmd = bin.endsWith('.cmd')
  return new Promise((ok) => execFile(cmd ? `"${bin}"` : bin, ['models'], { cwd: h.dir && existsSync(h.dir) ? h.dir : m.home, timeout: 20_000, env: m.env, shell: cmd, windowsHide: true }, (e, out) => ok(e ? [] : out.split('\n').map((l) => l.trim()).filter((l) => /^[\w.@:/-]+$/.test(l)).slice(0, 200))))
}
const quote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`
/** A script that opens the harness in a terminal, and the same thing as a line to paste. It is the harness that runs, in its own window: Airflow only opens the door. */
export function starter(m: Machine, h: LocalHarness): { file: string; mark: string; pasted: boolean; line: string } | null {
  const way = WAYS[h.kind], bin = way?.bin && which(m, way.bin)
  if (!way || !bin || (m.platform !== 'darwin' && !windows(m))) return null
  const args = [...(h.model && way.model ? way.model(h.model) : []), ...(way.args?.(HELLO) ?? [])], dir = h.dir && existsSync(h.dir) ? h.dir : m.home
  const folder = join(m.data, 'start'); mkdirSync(folder, { recursive: true, mode: 0o700 })
  // The script notes when it starts and when the agent closes, so that the app can say so.
  const file = join(folder, h.id + (windows(m) ? '.cmd' : '.command')), mark = join(folder, h.id + '.txt')
  // cmd expands % and reads quotes in its own way, so a folder that contains them is refused.
  if (windows(m) && /["%\r\n]/.test(dir + bin + mark + (h.model ?? ''))) return null
  writeFileSync(file, windows(m)
    ? `@echo off\r\ncd /d "${dir}"\r\n>"${mark}" echo open\r\ncall "${bin}" ${args.map((a) => `"${a}"`).join(' ')}\r\n>"${mark}" echo closed\r\n`
    : `#!/bin/sh\ncd ${quote(dir)} || exit 1\nclear\necho open > ${quote(mark)}\n${[bin, ...args].map(quote).join(' ')}\necho closed > ${quote(mark)}\n`, { mode: 0o700 })
  chmodSync(file, 0o700)
  return { file, mark, pasted: !way.args, line: windows(m) ? `cd /d "${dir}" && ${way.bin} ${args.map((a) => (/^[\w.:/-]+$/.test(a) ? a : `"${a}"`)).join(' ')}` : `cd ${quote(dir)} && ${[way.bin!, ...args].map((a) => (/^[\w.:/-]+$/.test(a) ? a : quote(a))).join(' ')}` }
}
