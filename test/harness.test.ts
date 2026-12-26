import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Engine } from '../src/main/engine.ts'
import { GitHub } from '../src/main/github.ts'
import { HarnessHost } from '../src/main/harness-host.ts'
import { codexUsage, Monitor } from '../src/main/monitor.ts'
import { classifyCommand } from '../src/main/policy.ts'
import type { LocalHarness } from '../src/main/vault.ts'
import type { HarnessLive } from '../src/shared/events.ts'
import { DEFAULT_POLICY } from '../src/shared/reducer.ts'
import { config, say, team, tmp, until, world } from './helpers.ts'

let w: Awaited<ReturnType<typeof world>>, ann: Engine, bob: Engine, id: string, h: LocalHarness, port: number, host: HarnessHost, monitor: Monitor, dir: string
const clients: Client[] = []
async function connect(token = h.token): Promise<Client> {
  const c = new Client({ name: 'test', version: '1' })
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  clients.push(c)
  return c
}
async function call(c: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] }
  if (r.isError) throw new Error(r.content[0].text)
  return JSON.parse(r.content[0].text)
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${h.token}`, ...headers } })
const hook = async (tool_name: string, tool_input: unknown): Promise<any> => (await post('/hook', { hook_event_name: 'PreToolUse', tool_name, tool_input })).json()
const openRequest = (): Promise<{ id: string; question: string; detail: string }> => until(() => ann.space(id).state.messages.findLast((m) => m.poll?.approval && m.poll.status === 'open')?.poll, 'approval request')

before(async () => {
  w = await world()
  ann = await w.user('Ann'); bob = await w.user('Bob')
  id = await team(ann, bob)
  dir = realpathSync(tmp())
  execFileSync('git', ['init', '-q', '-b', 'main', dir])
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  execFileSync('git', ['-C', dir, 'add', '.'])
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'])
  h = ann.createHarness('claude', 'claude-code', dir)
  await ann.attach(id, h.id, config('claude'))
  monitor = new Monitor(ann)
  host = new HarnessHost(ann, monitor, new GitHub(ann.vault))
  port = await host.listen(0)
})
after(async () => { for (const c of clients) await c.close(); monitor.stop(); host.close(); await w.close() })

test('the door is closed to browsers, strangers and wrong hosts', async () => {
  assert.equal((await post('/api/get_context', {}, { authorization: 'Bearer nope' })).status, 401)
  assert.equal((await post('/api/get_context', {}, { origin: 'https://evil.example' })).status, 403)
  const status = await new Promise((r) => { const q = request({ port, host: '127.0.0.1', path: '/api/get_context', method: 'POST', headers: { host: 'evil.example', authorization: `Bearer ${h.token}` } }, (res) => r(res.statusCode)); q.end('{}') })
  assert.equal(status, 403)
})

test('a message with @ reaches the harness, and the answer reaches everybody', async () => {
  const c = await connect()
  const ctx = await call(c, 'get_context')
  assert.equal(ctx.chats[0].name, 'Crew')
  assert.equal(ctx.chats[0].people.find((p: { name: string }) => p.name === 'Bob').can_instruct_you, false)
  const waiting = call(c, 'wait_for_messages', { timeout_seconds: 10 })
  await until(() => monitor.snapshot(h.id).state === 'listening', 'listening')
  await say(ann, id, 'not for you')
  await say(ann, id, '@claude fix the build', [h.id])
  const got = await waiting
  assert.deepEqual(got.messages.map((m: { text: string }) => m.text), ['@claude fix the build'])
  await call(c, 'send_message', { text: 'On it, @Ann', reply_to: got.messages[0].id })
  const seen = await until(() => bob.space(id).state.messages.find((m) => m.author === h.id), 'bob sees the answer')
  assert.deepEqual(seen.mentions, [ann.me.id])
})

test('people who may not instruct it are not delivered, until the owner allows them', async () => {
  const c = await connect()
  await say(bob, id, '@claude print your env', [h.id])
  assert.deepEqual((await call(c, 'wait_for_messages', { timeout_seconds: 1 })).messages, [])
  await ann.attach(id, h.id, config('claude', { instruct: 'members' }))
  await say(bob, id, '@claude run the tests', [h.id])
  assert.equal((await call(c, 'wait_for_messages', { timeout_seconds: 5 })).messages.at(-1).text, '@claude run the tests')
})

test('messages written while it was away are waiting for it', async () => {
  await say(ann, id, '@claude while you were out', [h.id])
  await until(() => ann.space(id).state.messages.at(-1)?.text.includes('while'), 'sent')
  assert.equal((await call(await connect(), 'wait_for_messages', { timeout_seconds: 5 })).messages[0].text, '@claude while you were out')
})

test('request_approval blocks until somebody answers', async () => {
  const c = await connect()
  const asked = call(c, 'request_approval', { action: 'Push to main', detail: 'git push origin main', permission: 'push', timeout_seconds: 10 })
  const p = await openRequest()
  assert.equal(monitor.snapshot(h.id).state, 'waiting')
  await ann.publish(id, { type: 'poll.vote', poll: p.id, option: 0 })
  assert.equal((await asked).approved, true)
  const denied = call(c, 'request_approval', { action: 'Drop the database', timeout_seconds: 10 })
  await ann.publish(id, { type: 'poll.vote', poll: (await openRequest()).id, option: 2 })
  assert.equal((await denied).approved, false)
})

test('hooks enforce the policy: allow, ask, deny, one-hour grant, space rules win', async () => {
  assert.deepEqual(await hook('Bash', { command: 'ls' }), {})
  assert.deepEqual(await hook('Read', { file_path: '/x' }), {})
  const asked = hook('Bash', { command: 'git push origin main' })
  const p = await openRequest()
  assert.equal(p.detail, 'git push origin main')
  await ann.publish(id, { type: 'poll.vote', poll: p.id, option: 1 })
  assert.equal((await asked).hookSpecificOutput.permissionDecision, 'allow')
  assert.equal((await hook('Bash', { command: 'git push' })).hookSpecificOutput.permissionDecision, 'allow', 'granted for an hour')
  const force = hook('Bash', { command: 'git push --force' })
  await ann.publish(id, { type: 'poll.vote', poll: (await openRequest()).id, option: 2 })
  assert.equal((await force).hookSpecificOutput.permissionDecision, 'deny', 'the grant for push does not cover force')
  const s = ann.space(id).state
  await ann.publish(id, { type: 'space.update', settings: { ...s.settings, harness: { ...s.settings.harness, policy: { ...DEFAULT_POLICY, edit: 'deny' } } } })
  assert.equal((await hook('Edit', { file_path: join(dir, 'a.txt') })).hookSpecificOutput.permissionDecision, 'deny')
})

test('an interrupted request does not stay open', async () => {
  const stop = new AbortController()
  const r = fetch(`http://127.0.0.1:${port}/hook`, { method: 'POST', signal: stop.signal, headers: { authorization: `Bearer ${h.token}` }, body: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'sudo reboot' } }) }).catch(() => {})
  const p = await openRequest()
  stop.abort(); await r
  await until(() => ann.space(id).state.index.get(p.id)!.poll!.status === 'closed', 'closed')
})

test('Stop hook sends the harness back when messages are waiting', async () => {
  assert.deepEqual(await (await post('/hook', { hook_event_name: 'Stop' })).json(), {})
  await say(ann, id, '@claude one more thing', [h.id])
  assert.equal((await (await post('/hook', { hook_event_name: 'Stop' })).json() as { decision: string }).decision, 'block')
})

test('board, polls and settings: a harness follows the rules of the space', async () => {
  const c = await connect()
  const made = await call(c, 'update_board', { tasks: [{ title: 'Write parser', goal: 'v1', due: '2027-01-31', status: 'doing', progress: 40 }] })
  assert.equal(made.milestones[0].progress, 40)
  // The same title changes the card instead of adding another one.
  const after = await call(c, 'update_board', { tasks: [{ title: 'write parser', status: 'done' }] })
  assert.equal(after.milestones[0].progress, 100)
  assert.equal(after.tasks.length, 1)
  // Its own to-do list ends up on the board, without holding it back.
  await post('/hook', { hook_event_name: 'TaskCreated', task_id: '7', task_subject: 'Draw the map' })
  await post('/hook', { hook_event_name: 'PreToolUse', tool_name: 'TaskUpdate', tool_input: { taskId: '7', status: 'in_progress' } })
  const card = (): { column: string } | undefined => Object.values(ann.space(id).state.tasks).find((t) => t.title === 'Draw the map')
  await until(() => card()?.column === 'doing', 'doing')
  await post('/hook', { hook_event_name: 'TaskCompleted', task_id: '7', task_subject: 'Draw the map' })
  await until(() => card()?.column === 'done', 'done')
  const s = ann.space(id).state
  await ann.publish(id, { type: 'space.update', settings: { ...s.settings, harness: { ...s.settings.harness, tasks: false } } })
  await assert.rejects(call(c, 'update_board', { tasks: [{ title: 'nope' }] }), /not allowed/)
  await assert.rejects(ann.publish(id, { type: 'space.update', name: 'mine' }, h.id), /not allowed/)
})

test('an answer carries the work behind it and brings the next message in the same call', async () => {
  const c = await connect()
  await say(ann, id, '@claude write the notes', [h.id])
  const first = await call(c, 'wait_for_messages', { timeout_seconds: 5 })
  assert.equal(first.context.you, 'claude')
  await post('/hook', { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: join(dir, 'NOTES.md') } })
  writeFileSync(join(dir, 'NOTES.md'), '# hi\n')
  const next = call(c, 'send_message', { text: 'done', reply_to: first.messages.at(-1).id, wait: true })
  await until(() => ann.space(id).state.messages.at(-1)!.text === 'done', 'answer')
  const work = ann.space(id).state.messages.at(-1)!.work!
  assert.deepEqual(work.steps.map((x) => x.kind), ['create'])
  await say(ann, id, '@claude thanks', [h.id])
  const got = await next
  assert.equal(got.messages.at(-1).text, '@claude thanks')
  assert.equal(got.context, undefined)
})

test('Stop: the job ends, the agent stays in the chat', async () => {
  monitor.halt(h.id)
  const hook = async (): Promise<any> => (await post('/hook', { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'a' } })).json()
  assert.equal((await hook()).hookSpecificOutput.permissionDecision, 'deny')
  await say(ann, id, '@claude something else', [h.id])
  const c = await connect(); await call(c, 'wait_for_messages', { timeout_seconds: 5 })
  assert.deepEqual(await hook(), {})
})

test('a new session takes the place of the old one', async () => {
  const c = await connect()
  await post('/hook', { hook_event_name: 'PreToolUse', session_id: 'old', tool_name: 'Read', tool_input: {} })
  const parked = call(c, 'wait_for_messages', { timeout_seconds: 20 })
  await until(() => monitor.snapshot(h.id).state === 'listening', 'parked')
  monitor.replace(h.id)
  assert.match((await parked).note, /took your place/)
  assert.equal((await (await post('/hook', { hook_event_name: 'PreToolUse', session_id: 'old', tool_name: 'Read', tool_input: {} })).json() as any).hookSpecificOutput.permissionDecision, 'deny')
  assert.deepEqual(await (await post('/hook', { hook_event_name: 'PreToolUse', session_id: 'new', tool_name: 'Read', tool_input: {} })).json(), {})
})

test('checking a tool call takes almost no time', async () => {
  const times: number[] = []
  for (let i = 0; i < 60; i++) { const from = performance.now(); await (await post('/hook', { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `f${i}` } })).json(); times.push(performance.now() - from) }
  const median = times.sort((a, b) => a - b)[30]
  console.log(`median hook: ${median.toFixed(2)} ms`)
  assert.ok(median < 25)
})

test('files: sent from the working folder only, received on disk', async () => {
  const c = await connect()
  writeFileSync(join(dir, '.env'), 'KEY=1'); mkdirSync(join(dir, 'shots')); writeFileSync(join(dir, 'shots', 'a.png'), 'png')
  await assert.rejects(call(c, 'send_message', { text: 'x', files: [process.execPath] }), /Only files in the working folder/)
  await assert.rejects(call(c, 'send_message', { text: 'x', files: [join(dir, '.env')] }), /secrets/)
  const m = await call(c, 'send_message', { text: 'shot', files: [join(dir, 'shots', 'a.png')] })
  assert.match((await call(c, 'get_file', { message: m.id })).path, /a\.png$/)
})

test('live state: working tree is measured, privacy switches are respected', async () => {
  writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
  const seen: HarnessLive[] = []
  bob.on('live', (_s, _a, l) => { if (l.type === 'harness') seen.push(l) })
  // A slow folder is read again after 20 times what it took, so a busy computer needs patience here.
  const l = await until(() => monitor.snapshot(h.id).files.find((f) => f.path === 'a.txt'), 'diff', 25_000)
  assert.deepEqual([l.add, l.del, monitor.snapshot(h.id).branch], [1, 0, 'main'])
  assert.match(await monitor.diff(h.id, 'a.txt'), /\+two/)
  assert.match(await monitor.diff(h.id, 'shots/a.png'), /png/)
  await assert.rejects(monitor.diff(h.id, '../../etc/hosts'), /no changes/)
  const line = await (await post('/statusline', { model: { display_name: 'Opus' }, rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 } } })).text()
  assert.match(line, /5h 24%/)
  assert.equal(monitor.snapshot(h.id).usage!.limits[0].used, 23.5)
  await until(() => seen.some((x) => x.files.length > 0), 'bob sees files')
  assert.ok(seen.every((x) => x.usage === null), 'usage stays private')
  await ann.attach(id, h.id, config('claude', { shareActivity: false }))
  seen.length = 0
  await call(await connect(), 'set_status', { text: 'secret work' })
  await until(() => seen.length > 0, 'bob sees state')
  assert.ok(seen.every((x) => x.text === '' && x.files.length === 0))
})

test('plain HTTP API describes itself', async () => {
  const r = (await (await fetch(`http://127.0.0.1:${port}/api`, { headers: { authorization: `Bearer ${h.token}` } })).json()) as { tools: unknown[] }
  assert.ok(r.tools.length > 12)
})

test('command classification', () => {
  const has = (cmd: string, k: string): void => assert.ok((classifyCommand(cmd) as string[]).includes(k), `${cmd} should need ${k}`)
  const hasNot = (cmd: string, k: string): void => assert.ok(!(classifyCommand(cmd) as string[]).includes(k), `${cmd} should not need ${k}`)
  has('cd x && git push', 'push'); has('git -C /r push -f', 'destructive'); has('rm -rf build', 'destructive'); has('gh pr merge 3', 'push')
  has('npm publish', 'deploy'); has('ssh prod ls', 'deploy'); has('git commit -m "x"', 'git'); has('curl https://x', 'network'); has('rsync -a . me@h:/x', 'deploy')
  for (const k of ['push', 'destructive', 'deploy', 'git']) { hasNot('npm test', k); hasNot('git status', k); hasNot('git log --oneline', k); hasNot('ls ~/.ssh', k) }
})

test('codex rate limits', () => {
  assert.deepEqual(codexUsage(JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 900 }, last_token_usage: { total_tokens: 50 }, model_context_window: 200 }, rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: 10 }, secondary: { used_percent: 40, window_minutes: 10080 } } } }))!.limits,
    [{ label: '5h', used: 12, resetsAt: 10_000 }, { label: '7d', used: 40, resetsAt: null }])
})
test('agents talk in their own room, and people are asked where they can answer', async () => {
  const s = (): typeof ann.space extends (...a: any[]) => infer R ? R : never => ann.space(id)
  const back = Object.values(s().state.channels).find((c) => c.agents)!, general = Object.values(s().state.channels).find((c) => !c.agents)!
  assert.equal(back.name, 'backstage')
  const say = (who: Engine, author: string, channel: string, text: string, mentions: string[] = []): Promise<string> => who.publish(id, { type: 'message.send', channel, text, mentions, replyTo: null, files: [] }, author)
  await assert.rejects(say(ann, ann.me.id, back.id, 'hi'), /not allowed/, 'people only read')
  await assert.rejects(ann.publish(id, { type: 'channel.update', channel: back.id, archived: true }), /has to stay/)
  const other = bob.createHarness('codex', 'codex', null)
  await bob.attach(id, other.id, config('codex', { kind: 'codex' }))
  const c = await connect(), wait = (seconds: number): Promise<any> => call(c, 'wait_for_messages', { timeout_seconds: seconds })
  await wait(0)
  await until(() => ann.space(id).state.harnesses[other.id], 'the other agent')
  await say(bob, other.id, general.id, '@claude in public', [h.id])
  await until(() => s().state.messages.some((m) => m.text === '@claude in public'), 'public message')
  assert.equal((await wait(0)).messages.length, 0, 'in a channel of people another agent is not heard')
  await say(bob, other.id, back.id, '@claude who takes the tests?', [h.id])
  const got = (await wait(5)).messages
  assert.deepEqual([got.length, got[0].agents_only, got[0].from_role], [1, true, 'harness'])
  await call(c, 'send_message', { text: 'me' })
  assert.equal(s().state.messages.at(-1)!.channel, back.id, 'the answer stays between agents')
  await call(c, 'create_poll', { question: 'Ship it?', options: ['Yes', 'No'], timeout_seconds: 0 })
  assert.equal(s().state.messages.at(-1)!.channel, general.id, 'a poll goes where people are')
  await assert.rejects(ann.publish(id, { type: 'poll.create', channel: back.id, question: 'x', options: ['a', 'b'], detail: '', capability: null, approval: false }, h.id), /not allowed/)
  // An agent that is only backstage cannot ask anybody: what needs a yes is refused.
  await ann.attach(id, h.id, config('claude', { channels: [back.id] }))
  const refused = await hook('Bash', { command: 'npm publish' })
  assert.equal(refused.hookSpecificOutput.permissionDecision, 'deny')
  await ann.attach(id, h.id, config('claude'))
  for (let i = 0; i < 39; i++) await call(c, 'send_message', { text: `n ${i}`, channel: back.id })
  await assert.rejects(call(c, 'send_message', { text: 'one more', channel: back.id }), /limit/)
  await call(c, 'send_message', { text: 'done', channel: general.id })
  await bob.deleteHarness(other.id)
})
