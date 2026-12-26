import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse as yaml } from 'yaml'
import { connect, disconnect, newLine, serviceOf, starter, type Machine } from '../src/main/connect.ts'
import type { LocalHarness } from '../src/main/vault.ts'
import { wakeUp, type Wake } from '../src/main/wake.ts'
import { tmp } from './helpers.ts'

const BASE = 'http://127.0.0.1:47800', unix = process.platform !== 'win32'
const agent = (kind: string): LocalHarness => ({ id: 'h_' + kind, seed: '', token: `af_${kind}`, name: kind, kind, dir: null, cursors: {}, connectedAt: null, auto: true })
function hermes(pid: number | null): Machine {
  const m: Machine = { home: tmp(), platform: 'linux', env: { PATH: '' }, data: tmp() }
  mkdirSync(join(m.home, '.hermes'))
  writeFileSync(join(m.home, '.hermes/config.yaml'), 'mcp_servers:\n  other:\n    url: https://x.example\n')
  if (pid) writeFileSync(join(m.home, '.hermes/gateway.pid'), JSON.stringify({ pid }))
  return m
}
const servers = (m: Machine): string[] => Object.keys(yaml(readFileSync(join(m.home, '.hermes/config.yaml'), 'utf8')).mcp_servers)

test('the entry of Hermes moves between two names, and there is never more than one', async () => {
  const m = hermes(process.pid), h = agent('hermes-agent')
  await connect(m, h, BASE, false)
  assert.deepEqual(servers(m), ['other', 'airflow'])
  newLine(m, h, BASE); assert.deepEqual(servers(m), ['other', 'airflow-chat'])
  await connect(m, h, BASE, false); assert.deepEqual(servers(m), ['other', 'airflow-chat'], 'setting it up again changes nothing')
  newLine(m, h, BASE); assert.deepEqual(servers(m), ['other', 'airflow'])
  newLine(m, h, BASE); await disconnect(m, h)
  assert.deepEqual(servers(m), ['other'])
  assert.deepEqual([serviceOf(m, h), serviceOf(hermes(null), h), serviceOf(hermes(2 ** 30), h), serviceOf(m, agent('codex'))], [true, false, false, false])
})

interface Act { seen: () => void; sit: () => void; mark: string }
/** What a pretend agent does after each step that was told, or only when its window opens. */
type Life = Partial<Record<string, (x: Act) => void>>
/** A pretend agent. Its contacts always come after the step that caused them, never at a fixed time. */
async function follow(m: Machine, h: LocalHarness, life: Life, met = false): Promise<string[]> {
  const steps: string[] = [], mark = join(m.data, 'mark.txt')
  let seen = met ? 1 : 0, state = 'offline'
  const later = (f: () => void): void => { setTimeout(f, 5) }
  const act = { seen: () => { seen = Date.now(); state = 'idle' }, sit: () => { seen = Date.now(); state = 'listening' }, mark }
  const w: Wake = { machine: m, base: BASE, watch: { seen: () => seen, state: () => state }, script: { file: 'x', mark }, tell: (s) => { steps.push(s); if (s === 'line') later(act.seen); else if (s !== 'window') later(() => life[s]?.(act)) }, open: async () => { state = 'offline'; later(() => life.window?.(act)) }, signal: new AbortController().signal, pace: { look: 5, line: 10_000, quiet: life.quiet ? 250 : 10_000, end: 20_000 } }
  await wakeUp(h, w)
  return steps
}
test('waking up: a new line only for a service that lost us, then every step as it happens', async () => {
  const good: Life = { window: (x) => writeFileSync(x.mark, 'open\n'), boot: (x) => x.seen(), hello: (x) => x.sit() }
  const m = hermes(process.pid), h = agent('hermes-agent')
  await connect(m, h, BASE, false)
  assert.deepEqual(await follow(m, h, good), ['line', 'window', 'boot', 'hello', 'in'])
  assert.deepEqual(servers(m), ['other', 'airflow-chat'])
  assert.deepEqual(await follow(m, h, good, true), ['window', 'boot', 'hello', 'in'])
  assert.deepEqual(servers(m), ['other', 'airflow-chat'], 'a line that works is left alone')
  assert.deepEqual(await follow(hermes(null), h, good), ['window', 'boot', 'hello', 'in'])
})
test('waking up: closed at once, or never coming in', async () => {
  const m = hermes(null), h = agent('codex')
  assert.deepEqual(await follow(m, h, { window: (x) => writeFileSync(x.mark, 'open\n'), boot: (x) => writeFileSync(x.mark, 'closed\n') }), ['window', 'boot', 'closed'])
  assert.deepEqual(await follow(m, h, { window: (x) => writeFileSync(x.mark, 'open\n'), quiet: (x) => x.sit() }), ['window', 'boot', 'quiet', 'in'], 'late is better than never')
})
test('the start script says when it opens and when the agent closes', { skip: !unix }, () => {
  const m: Machine = { home: tmp(), platform: 'darwin', env: { PATH: '' }, data: tmp() }, bin = join(m.home, '.local/bin/codex')
  mkdirSync(join(m.home, '.local/bin'), { recursive: true })
  const s0 = join(m.home, 'during.txt')
  writeFileSync(bin, `#!/bin/sh\ncat "${join(m.data, 'start/h_codex.txt')}" > "${s0}"\n`); chmodSync(bin, 0o755)
  const s = starter(m, agent('codex'))!
  execFileSync('/bin/sh', [s.file], { env: { TERM: 'dumb', PATH: '/usr/bin:/bin' } })
  assert.deepEqual([readFileSync(s0, 'utf8').trim(), readFileSync(s.mark, 'utf8').trim()], ['open', 'closed'])
})
