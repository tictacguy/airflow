import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'jsonc-parser'
import { parse as yaml } from 'yaml'
import { connect, detect, disconnect, seated, starter, type Machine } from '../src/main/connect.ts'
import type { LocalHarness } from '../src/main/vault.ts'
import { HARNESS_KINDS, guide } from '../src/shared/harnesses.ts'
import { tmp } from './helpers.ts'

const BASE = 'http://127.0.0.1:47800', unix = process.platform !== 'win32'
const machine = (): Machine => ({ home: tmp(), platform: 'linux', env: { PATH: '' }, data: tmp() })
const harness = (kind: string, dir: string | null = null): LocalHarness => ({ id: 'h_' + kind, seed: '', token: `af_${kind}-token`, name: kind, kind, dir, cursors: {}, connectedAt: null })
const put = (file: string, text: string): string => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); return file }
const get = (file: string): string => readFileSync(file, 'utf8')

test('JSON: comments and other servers stay, and disconnecting restores the file', async () => {
  const m = machine(), h = harness('zed')
  const before = '// my settings\n{\n    "theme": "One Dark", // nice\n    "context_servers": {\n        "other": { "url": "https://x.example" }\n    }\n}\n'
  const f = put(join(m.home, '.config/zed/settings.json'), before)
  await connect(m, h, BASE, false)
  const after = get(f)
  assert.match(after, /\/\/ my settings/); assert.match(after, /\/\/ nice/)
  assert.deepEqual(parse(after).context_servers.airflow, { url: BASE + '/mcp', headers: { Authorization: 'Bearer af_zed-token' } })
  assert.equal(parse(after).context_servers.other.url, 'https://x.example')
  await connect(m, h, BASE, false)
  assert.equal(get(f), after, 'connecting twice changes nothing')
  await disconnect(m, h)
  assert.deepEqual(parse(get(f)), parse(before))
  assert.ok(readdirSync(join(m.data, 'backups')).length > 0, 'keeps a copy of the previous version')
})
test('TOML and YAML: only our entry is touched', async () => {
  const m = machine(), codex = harness('codex'), hermes = harness('hermes-agent')
  const t = put(join(m.home, '.codex/config.toml'), 'model = "x"\n\n[mcp_servers.other]\nurl = "https://x.example"\n\n[tools]\nweb = true\n')
  const original = get(t)
  await connect(m, codex, BASE, false); await connect(m, codex, 'http://127.0.0.1:5000', false)
  assert.equal(get(t).match(/\[mcp_servers\.airflow\]/g)!.length, 1)
  assert.match(get(t), /127\.0\.0\.1:5000/); assert.match(get(t), /\[tools\]\nweb = true/)
  await disconnect(m, codex)
  assert.equal(get(t), original)
  const y = put(join(m.home, '.hermes/config.yaml'), '# keep me\nmodel: big # and me\nmcp_servers:\n  other:\n    url: https://x.example\n')
  await connect(m, hermes, BASE, false)
  assert.match(get(y), /# keep me/); assert.match(get(y), /# and me/)
  assert.equal(yaml(get(y)).mcp_servers.airflow.url, BASE + '/mcp'); assert.equal(yaml(get(y)).mcp_servers.other.url, 'https://x.example')
  await disconnect(m, hermes)
  assert.deepEqual(yaml(get(y)), { model: 'big', mcp_servers: { other: { url: 'https://x.example' } } })
})
test('a broken file is left alone, and somebody else\'s entry is not removed', async () => {
  const m = machine()
  const f = put(join(m.home, '.cursor/mcp.json'), '{ "mcpServers": { oops')
  await assert.rejects(connect(m, harness('cursor'), BASE, false), /typo/)
  assert.equal(get(f), '{ "mcpServers": { oops')
  const g = put(join(m.home, '.qwen/settings.json'), '{"mcpServers":{"airflow":{"httpUrl":"x","headers":{"Authorization":"Bearer af_another"}}}}')
  await disconnect(m, harness('qwen-code'))
  assert.match(get(g), /af_another/)
})
test('every automatic harness can be connected and cleaned up from nothing', async () => {
  for (const kind of ['codex', 'opencode', 'hermes-agent', 'goose', 'cursor', 'windsurf', 'zed', 'continue', 'crush', 'qwen-code', 'kimi-cli']) {
    const m = machine(), h = harness(kind)
    const done = await connect(m, h, BASE, false)
    const file = join(m.home, done[0].replace(/^Added Airflow to ~[\\/]/, ''))
    assert.match(get(file), new RegExp(`Bearer af_${kind}-token`), kind)
    if (unix) assert.equal(statSync(file).mode & 0o077, 0, kind + ' is private')
    await disconnect(m, h)
    assert.ok(!existsSync(file) || !get(file).includes('af_'), kind)
  }
})
test('dotfiles that are links stay links', { skip: !unix }, async () => {
  const m = machine(), real = put(join(tmp(), 'opencode.json'), '{}')
  mkdirSync(join(m.home, '.config/opencode'), { recursive: true }); symlinkSync(real, join(m.home, '.config/opencode/opencode.json'))
  await connect(m, harness('opencode'), BASE, false)
  assert.match(get(real), /af_opencode-token/)
})
test('Claude Code: hooks are merged, the token stays out of git, a chosen status line is kept', { skip: !unix }, async () => {
  const m = machine(), dir = tmp(), log = join(m.home, 'log')
  const bin = put(join(m.home, '.local/bin/claude'), `#!/bin/sh\necho "$PWD $@" >> '${log}'\n`); execFileSync('chmod', ['+x', bin])
  execFileSync('git', ['init', '-q', dir])
  put(join(m.home, '.claude/settings.json'), '{"statusLine":{"type":"command","command":"mine"}}')
  const f = put(join(dir, '.claude/settings.local.json'), '{"permissions":{"allow":["Bash(ls)"]},"hooks":{"Stop":[{"hooks":[{"type":"command","command":"say done"}]}]}}')
  const before = parse(get(f)), h = harness('claude-code', dir)
  assert.deepEqual(detect(m).map((x) => x.kind), ['claude-code'])
  await connect(m, h, BASE, true); await connect(m, h, BASE, true)
  const s = parse(get(f))
  assert.deepEqual(s.permissions.allow, ['Bash(ls)', 'mcp__airflow'])
  assert.equal(s.hooks.Stop.length, 2); assert.equal(s.hooks.PreToolUse.length, 1); assert.equal(s.hooks.PreToolUse[0].hooks[0].onFailure, 'block')
  assert.equal(s.statusLine, undefined)
  assert.match(get(log), /mcp add --scope local --transport http airflow http:\/\/127\.0\.0\.1:47800\/mcp --header Authorization: Bearer af_claude-code-token/)
  assert.equal(execFileSync('git', ['-C', dir, 'status', '--porcelain']).toString(), '')
  await disconnect(m, h)
  assert.deepEqual(parse(get(f)), { ...before, hooks: { Stop: before.hooks.Stop } })
})
test('the start script survives odd folder names', { skip: !unix }, async () => {
  const m: Machine = { ...machine(), platform: 'darwin' }, dir = join(tmp(), "it's $(touch pwned) here"); mkdirSync(dir)
  const bin = put(join(m.home, '.local/bin/claude'), '#!/bin/sh\npwd; echo "$1"\n'); execFileSync('chmod', ['+x', bin])
  const s = starter(m, harness('claude-code', dir))!
  const out = execFileSync('sh', [s.file], { env: { ...process.env, TERM: 'dumb' } }).toString()
  assert.match(out, /it's \$\(touch pwned\) here\nJoin Airflow/)
})
test('every harness has a guide that ends with something to do', () => {
  for (const { kind } of [...HARNESS_KINDS, { kind: 'custom' }]) { const g = guide(kind, BASE, 'af_x', false); assert.ok(g.length >= 2, kind); assert.ok(g.some((x) => x.text?.includes('af_x')), kind) }
})

test('two of the same kind can work side by side, one per folder', async () => {
  const m = { ...machine(), env: process.env }
  for (const [kind, file] of [['codex', '.codex/config.toml'], ['opencode', '.opencode/opencode.json'], ['cursor', '.cursor/mcp.json'], ['qwen-code', '.qwen/settings.json']]) {
    const one = { ...harness(kind, tmp()), token: 'af_one' }, two = { ...harness(kind, tmp()), token: 'af_two' }
    execFileSync('git', ['init', '-q', one.dir!])
    await connect(m, one, BASE, false); await connect(m, two, BASE, false)
    assert.match(get(join(one.dir!, file)), /af_one/); assert.match(get(join(two.dir!, file)), /af_two/)
    assert.equal(execFileSync('git', ['-C', one.dir!, 'status', '--porcelain'], { encoding: 'utf8' }), '', 'the key stays out of git')
    assert.equal(seated(m, kind, one.dir, [one, two]), one); assert.equal(seated(m, kind, tmp(), [one, two]), undefined)
    assert.equal(seated(m, kind, null, [one, two]), undefined, 'the seat for the whole computer is still free')
    await disconnect(m, one)
    assert.doesNotMatch(get(join(one.dir!, file)), /af_one/); assert.match(get(join(two.dir!, file)), /af_two/)
  }
})
test('an agent that was set up for the whole computer stays there', async () => {
  const m = machine(), h = { ...harness('codex', tmp()), token: 'af_old' }
  const f = put(join(m.home, '.codex/config.toml'), '[mcp_servers.airflow]\nurl = "http://127.0.0.1:1/mcp"\nhttp_headers = { "Authorization" = "Bearer af_old" }\n')
  await connect(m, h, BASE, false)
  assert.match(get(f), /47800/); assert.equal(existsSync(join(h.dir!, '.codex')), false)
  await disconnect(m, h)
  assert.doesNotMatch(get(f), /af_old/)
})
test('a key never goes in a file that is shared through git, not even from a subfolder or a worktree', async () => {
  const m = { ...machine(), env: process.env }, repo = tmp(), git = (...a: string[]): string => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8' })
  put(join(repo, '.cursor/mcp.json'), '{}\n'); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x')
  await assert.rejects(connect(m, harness('cursor', repo), BASE, false), /shared through git/)
  assert.equal(get(join(repo, '.cursor/mcp.json')), '{}\n')
  const sub = join(repo, 'packages/web'); mkdirSync(sub, { recursive: true })
  await connect(m, harness('codex', sub), BASE, false)
  assert.equal(git('status', '--porcelain'), '')
  const tree = join(tmp(), 'tree'); git('worktree', 'add', '-q', tree)
  await connect(m, harness('codex', tree), BASE, false)
  assert.equal(execFileSync('git', ['-C', tree, 'status', '--porcelain'], { encoding: 'utf8' }), '')
})
