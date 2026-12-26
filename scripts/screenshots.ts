// Runs two copies of the app against a throwaway relay, plays a short session, and takes the pictures used in the README and on the site.
// Usage: npm run build && node scripts/screenshots.ts [folder]
// With a folder it saves every screen there. Without one it updates only the published pictures.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import electron from 'electron'
import { startRelay } from '../relay/server.ts'

const out = process.argv[2] ?? 'docs/images'
// QUICK=1 skips the first minutes and the empty places, to look at the rest sooner.
const quick = !!process.env.QUICK
// SHOW=it takes the pictures in another language. LANE=1 lets a second run work next to the first.
const show = process.env.SHOW, lane = Number(process.env.LANE ?? 0)
const published = ['chat', 'permissions', 'diff', 'board', 'viewer', 'files', 'agents'], full = !!process.argv[2]
mkdirSync(out, { recursive: true })
const PORT = 47990 + lane, relayDir = mkdtempSync(join(tmpdir(), 'airflow-relay-'))
const relay = await startRelay({ port: PORT, dataDir: relayDir, origin: `ws://localhost:${PORT}` })
const support = process.platform === 'darwin' ? join(homedir(), 'Library/Application Support') : process.env.APPDATA!
const profiles = [`demo-a${lane}`, `demo-b${lane}`]
const clean = (): void => profiles.forEach((p) => rmSync(join(support, `Airflow-${p}`), { recursive: true, force: true }))
clean()
const apps: ElectronApplication[] = []
// A home folder of its own, so that connecting an agent never touches the real settings of whoever runs this.
const home = mkdtempSync(join(tmpdir(), 'airflow-home-')), bin = join(home, '.local/bin')
mkdirSync(bin, { recursive: true })
for (const name of ['claude', 'codex', 'opencode', 'goose']) { writeFileSync(join(bin, name), '#!/bin/sh\nexit 0\n'); chmodSync(join(bin, name), 0o755) }
const open = async (profile: string): Promise<Page> => {
  const app = await _electron.launch({ executablePath: electron as unknown as string, args: ['.', '--use-mock-keychain', '--force-device-scale-factor=2', '-AppleLanguages', '(en)', '--lang=en-US'], env: { ...process.env, AIRFLOW_PROFILE: profile, AIRFLOW_HIDDEN: '1', AIRFLOW_HOME: home, PATH: [bin, '/usr/bin', '/bin'].join(delimiter) } as Record<string, string> })
  apps[profiles.indexOf(profile)] = app
  const page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => console.log('PAGE ERROR', profile, e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', profile, m.text()) })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1400, 880))
  return page
}
const call = async (p: Page, name: string, ...args: unknown[]): Promise<any> => {
  const r = (await p.evaluate(([n, a]) => window.airflow.call(n as string, ...(a as unknown[])), [name, args] as const)) as { ok?: any; error?: string }
  if (r.error) throw new Error(`${name}: ${r.error}`)
  return r.ok
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const shot = async (p: Page, name: string): Promise<void> => { 
  if (!process.argv[2] && !published.includes(name)) return
  if (show) await call(p, 'settings', { language: show }).catch(() => {})
  await sleep(show ? 400 : 650); await p.screenshot({ path: join(out, name + '.png') }); console.log('shot', name)
  if (show) await call(p, 'settings', { language: 'en' }).catch(() => {})
}

const project = mkdtempSync(join(tmpdir(), 'tidepool-'))
const git = (...a: string[]): void => { execFileSync('git', ['-C', project, '-c', 'user.name=demo', '-c', 'user.email=demo@example.com', ...a]) }
mkdirSync(join(project, 'src/auth'), { recursive: true })
writeFileSync(join(project, 'src/auth/session.ts'), 'export function readSession(token: string) {\n  return JSON.parse(atob(token))\n}\n')
writeFileSync(join(project, 'src/routes.ts'), 'export const routes = ["/", "/login"]\n')
git('init', '-q', '-b', 'main'); git('remote', 'add', 'origin', 'https://github.com/tictacguy/airflow.git'); git('add', '.'); git('commit', '-qm', 'start'); git('switch', '-qc', 'fix/session-expiry')

try {
  const [a, b] = await Promise.all(profiles.map(open))
  for (const n of [1, 2, 3, 4]) { await sleep(full && !quick ? 3000 : 0); if (!quick) await shot(a, `tour-${n}`); await a.getByRole('button', { name: n < 4 ? 'Next' : 'Let\'s go' }).click() }
  await a.getByPlaceholder('Your name').fill('Marta')
  await shot(a, 'welcome')
  await a.getByText('I already have an account').click()
  await a.getByPlaceholder('wss://airflow-net.it').fill(`ws://localhost:${PORT}`)
  await a.getByText('I\'m new here').click()
  await a.getByRole('button', { name: 'That\'s me' }).click()
  await a.getByText('Look who I found').waitFor(); await shot(a, 'first-agent')
  await a.getByText('Later, let me look around').click()
  await a.getByText('Welcome to your Hangar').waitFor(); await shot(a, 'hangar')
  await call(b, 'onboard', 'Rico', null, null, `ws://localhost:${PORT}`)
  await call(b, 'settings', { port: 47801 + lane * 2, theme: 'light' }); await call(a, 'settings', { port: 47802 + lane * 2, theme: 'light' })
  if (full && !quick) {
    await call(a, 'settings', { theme: 'dark' }); await shot(a, 'hangar-dark')
    for (const [n, label] of [['board', 'Board'], ['agents', 'Agents'], ['repos', 'Repos'], ['polls', 'Polls'], ['files', 'Files'], ['log', 'Log']]) { await a.locator('.item', { hasText: label }).first().click(); await shot(a, `empty-${n}-dark`); await call(a, 'settings', { theme: 'light' }); await shot(a, `empty-${n}`); await call(a, 'settings', { theme: 'dark' }) }
    await call(a, 'settings', { theme: 'light' })
    await a.getByRole('button', { name: 'Inbox' }).click(); await shot(a, 'empty-inbox')
    await a.getByRole('button', { name: 'Up to you' }).click(); await shot(a, 'empty-decisions')
  }
  await a.getByRole('button', { name: 'Create or join a Space' }).click(); await shot(a, 'add')
  await a.getByRole('button', { name: 'Let\'s build it' }).click(); await a.getByText('Ship a product').waitFor(); await sleep(700); await shot(a, 'space')
  const next = (): Promise<void> => a.getByRole('button', { name: 'Next', exact: true }).click()
  await next(); await a.getByLabel('What\'s it called?').fill('Tidepool'); await a.getByRole('radio', { name: '💎' }).click(); await shot(a, 'space-face')
  await next(); await shot(a, 'space-rooms')
  await next(); await a.getByRole('radio', { name: 'First vote' }).click(); await shot(a, 'space-rules')
  if (full) { await call(a, 'settings', { theme: 'dark' }); await shot(a, 'space-rules-dark'); await call(a, 'settings', { theme: 'light' }) }
  await next(); await shot(a, 'space-crew')
  await a.getByRole('button', { name: 'Build it' }).click(); if (full) await shot(a, 'space-building')
  await a.getByText('Tidepool is open!').waitFor(); await sleep(1900); await shot(a, 'space-done')
  await a.getByRole('button', { name: 'Take me there' }).click()
  await a.getByText('#general is all yours').waitFor()
  const boot = await call(a, 'boot')
  const team = boot.spaces.find((x: any) => x.events[0].body.name === 'Tidepool').id as string
  const link = (await call(a, 'invite', team, 24, 5)) as string
  await b.reload(); await b.getByRole('button', { name: 'Create or join a Space' }).click()
  await b.getByPlaceholder('https://airflow-net.it/…').fill(link)
  await b.getByRole('button', { name: 'Open', exact: true }).click()
  await b.locator('.titlebar', { hasText: 'Tidepool' }).waitFor()
  const rooms = (await call(a, 'boot')).spaces.find((x: any) => x.id === team).events.filter((e: any) => e.body.type === 'channel.create')
  const general = rooms[0].id as string, backend = rooms.find((e: any) => e.body.name === 'backend').id as string

  // Connecting a harness through the UI.
  await a.locator('.nudge', { hasText: 'Plug in an agent' }).click()
  await a.getByText('Spotted on this computer').waitFor(); await shot(a, 'connect')
  await a.getByRole('button', { name: 'Codex' }).click()
  await a.getByRole('radio', { name: 'Everybody' }).first().click()
  await shot(a, 'permissions')
  await a.getByRole('button', { name: 'Plug it in and test it' }).click()
  await a.getByText('All set. Now open Codex').waitFor(); await shot(a, 'wired')
  if (full) {
    // The steps of a real opening, without opening a real terminal.
    const waking = (await call(a, 'boot')).me.harnesses.at(-1).id as string
    for (const step of ['line', 'window', 'boot', 'hello']) { await apps[0].evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].webContents.send('push', { t: 'wake', ...x }), { id: waking, step }); await sleep(1900); await shot(a, 'waking-' + step) }
  }
  // The agent comes in, hears the silly message and answers, like a real one does.
  const guest = (await call(a, 'boot')).me.harnesses.at(-1).id, key = JSON.stringify(await call(a, 'guide', guest)).match(/af_[\w-]+/)![0]
  const guestCall = async (n: string, x: unknown = {}): Promise<any> => (await fetch(`http://127.0.0.1:${47802 + lane * 2}/api/${n}`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(x) })).json()
  await guestCall('get_context')
  const joke = await guestCall('wait_for_messages', { timeout_seconds: 10 }); await shot(a, 'testing')
  await guestCall('send_message', { reply_to: joke.messages[0].id, text: 'Pineapple. Controversial, but I bring people together.' })
  await a.getByText('Connected and tested').waitFor(); await shot(a, 'tested')
  await a.getByRole('button', { name: 'Take me to the chat' }).click(); await a.getByText('#general is all yours').waitFor(); await shot(a, 'ideas')
  if (process.argv[2]) {
    await a.getByRole('button', { name: 'Plug in an agent' }).first().click()
    await a.getByRole('button', { name: 'Warp' }).click(); await a.getByRole('button', { name: 'Next', exact: true }).click(); await a.getByText('Or paste it all at once').waitFor(); await shot(a, 'guide')
    await a.getByRole('button', { name: 'I\'ll finish later' }).click()
  }

  const policy = { edit: 'allow', shell: 'allow', network: 'allow', git: 'allow', push: 'ask', destructive: 'ask', deploy: 'ask' }
  const cfg = { instruct: 'members', fromHarnesses: false, listen: 'mentions', channels: null, policy, teamApprovals: false, shareActivity: true, shareUsage: true }
  for (const h of (await call(a, 'boot')).me.harnesses) await call(a, 'deleteHarness', h.id)
  const make = async (p: Page, name: string, kind: string, dir: string | null): Promise<{ id: string; tool: (n: string, x?: unknown, path?: string) => Promise<any> }> => {
    const id = await call(p, 'createHarness', name, kind, dir)
    await call(p, 'attach', team, id, { ...cfg, name, kind })
    const text = JSON.stringify(await call(p, 'guide', id))
    const token = text.match(/af_[\w-]+/)![0], base = text.match(/http:\/\/127\.0\.0\.1:\d+/)![0]
    return { id, tool: async (n, x = {}, path = '/api/') => { const r = await fetch(base + path + n, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(x) }); const t = await r.text(); if (!r.ok) throw new Error(`${n}: ${t}`); return t.startsWith('{') ? JSON.parse(t) : t } }
  }
  const cl = await make(a, 'claude', 'claude-code', project), co = await make(b, 'codex', 'codex', null), oc = await make(a, 'opencode', 'opencode', null)
  const say = (p: Page, text: string, mentions: string[] = [], replyTo: string | null = null, channel = backend): Promise<string> => call(p, 'publish', team, { type: 'message.send', channel, text, mentions, replyTo, files: [] })
  await say(a, 'Morning! Staging is green again.', [], null, general)
  await a.getByRole('button', { name: 'backend' }).click()
  await b.getByRole('button', { name: 'backend' }).click()

  await say(b, 'People get logged out in the middle of a checkout. Looks like the session never refreshes.')
  await say(a, '@claude can you find out why sessions expire early and fix it?', [cl.id])
  const got = await cl.tool('wait_for_messages', { timeout_seconds: 5 })
  const hook = (event: string, tool: string, input: unknown): Promise<any> => cl.tool('hook', { hook_event_name: event, tool_name: tool, tool_input: input, session_id: 'demo', cwd: project }, '/')
  const goal = 'Checkout launch', due = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10)
  await cl.tool('update_board', { tasks: [{ title: 'Refresh sessions before they expire', status: 'doing', progress: 60, goal, due, notes: 'readSession ignores the expiry claim' }, { title: 'Regression test for a 30 minute checkout', status: 'todo', goal }] })
  await co.tool('update_board', { channel: 'backend', tasks: [{ title: 'Index orders by customer', status: 'review', progress: 90, goal }] })
  await oc.tool('update_board', { channel: 'backend', tasks: [{ title: 'Rate limit on the login route', status: 'done', goal }, { title: 'Upgrade the mail templates', status: 'backlog' }] })
  const done = async (tool: string, input: unknown): Promise<void> => { await hook('PreToolUse', tool, input); await hook('PostToolUse', tool, input) }
  await done('Grep', { pattern: 'readSession' }); await done('Read', { file_path: join(project, 'src/auth/session.ts') }); await done('Bash', { command: 'npm test -- auth' })
  writeFileSync(join(project, 'src/auth/session.ts'), 'export function readSession(token: string) {\n  const session = JSON.parse(atob(token))\n  if (session.exp < Date.now() / 1000) return null\n  return session\n}\n\nexport async function refresh(token: string) {\n  const r = await fetch("/api/session", { method: "POST", body: token })\n  return r.text()\n}\n')
  await done('Edit', { file_path: join(project, 'src/auth/session.ts') })
  writeFileSync(join(project, 'src/auth/session.test.ts'), 'import { readSession } from "./session"\n\ntest("expired sessions are refused", () => {\n  expect(readSession(expired)).toBeNull()\n})\n')
  await done('Write', { file_path: join(project, 'src/auth/session.test.ts') })
  writeFileSync(join(project, 'NOTES.md'), '# Why sessions expired early\n\nThe cookie lived for **30 minutes** and the token inside it for 15.\n\n## What changed\n\n- `readSession` refuses a token that is over\n- the app refreshes it five minutes earlier\n\n| Before | After |\n|---|---|\n| 401 in the middle of a checkout | nobody notices |\n')
  await done('Write', { file_path: join(project, 'NOTES.md') }); await sleep(2500)
  const fix = await cl.tool('send_message', { reply_to: got.messages[0].id, text: 'Found it. `readSession` never looks at `exp`, so the cookie outlives the token and the API answers 401.\n\n```ts\nconst { exp } = readSession(token)\nif (exp - now() < 300) await refresh(token)\n```\n\nI am adding a refresh five minutes before expiry, plus a test.' })
  await cl.tool('statusline', { model: { display_name: 'Opus' }, context_window: { used_percentage: 38 }, rate_limits: { five_hour: { used_percentage: 34, resets_at: Date.now() / 1000 + 8000 }, seven_day: { used_percentage: 58, resets_at: Date.now() / 1000 + 260000 } } }, '/')
  await co.tool('report_usage', { limits: [{ label: '5h', used_percent: 71, resets_at: new Date(Date.now() + 5e6).toISOString() }], tokens: 184000 })
  await co.tool('set_status', { text: 'Measuring the orders query on a copy of the data' })
  const poll = co.tool('create_poll', { question: 'Which index should I keep?', options: ['customer + date', 'customer only'], channel: 'backend', detail: 'The first is 40 MB larger and makes the order history page about 3x faster.', timeout_seconds: 30 })
  await sleep(300)
  const pollId = (await call(a, 'boot')).spaces.find((x: any) => x.id === team).events.findLast((e: any) => e.body.type === 'poll.create').id
  await call(a, 'publish', team, { type: 'poll.vote', poll: pollId, option: 0 })
  await poll
  await say(b, 'nice catch 👏', [], fix.id)
  await call(b, 'typing', team, backend); await hook('PreToolUse', 'Edit', { file_path: join(project, 'src/routes.ts') })
  await a.getByText('claude is cooking').first().waitFor(); await shot(a, 'cooking'); await call(a, 'settings', { theme: 'dark' }); await shot(a, 'cooking-dark'); await call(a, 'settings', { theme: 'light' })
  if (full) {
    const page = join(home, 'report.html'), sheet = join(home, 'orders.csv'), pic = join(home, 'checkout.png')
    writeFileSync(page, '<!doctype html><style>body{font:18px system-ui;margin:0;background:#0f172a;color:#fff}main{padding:60px}h1{font-size:54px;margin:0}b{color:#fb923c}</style><main><h1>Checkout, <b>fixed</b></h1><p>Sessions now last as long as people need.</p><button onclick="this.textContent=\'It works\'">Press me</button></main>')
    writeFileSync(sheet, 'customer,orders,total\nAda,12,"1,204.50"\nLin,3,89.90\nTomás,41,"8,310.00"\n'); await a.screenshot({ path: pic })
    await a.locator('.composer input[type=file]').setInputFiles([pic, page, sheet]); await a.locator('.tray .going').first().waitFor({ state: 'detached' }); await a.getByLabel('Message', { exact: true }).fill('Here is what I see on my side'); await shot(a, 'attachments')
    await a.keyboard.press('Enter'); await a.locator('.msg.mine .file').first().waitFor(); await shot(a, 'attached')
    await a.locator('.msg.mine .file', { hasText: 'report.html' }).click(); await sleep(900); await shot(a, 'viewer-html'); await a.keyboard.press('Escape')
    await a.locator('.msg.mine .file', { hasText: 'orders.csv' }).click(); await shot(a, 'viewer-csv'); await a.keyboard.press('Escape')
    await a.getByLabel('Message', { exact: true }).fill('/'); await shot(a, 'shortcuts'); await a.getByLabel('Message', { exact: true }).fill('')
    await a.getByRole('button', { name: 'Send a GIF' }).click(); await shot(a, 'gif'); await a.keyboard.press('Escape')
    await a.locator('.msg.bot', { hasText: 'Found it' }).locator('.trace .fold').click(); await shot(a, 'trace')
  }
  await a.locator('.touched', { hasText: 'NOTES.md' }).first().click(); await a.locator('.paper-doc h1').waitFor(); await shot(a, 'viewer'); await a.keyboard.press('Escape')
  await call(a, 'publish', team, { type: 'message.pin', target: fix.id, on: true })
  const ask = cl.tool('hook', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push -u origin fix/session-expiry' }, session_id: 'demo', cwd: project }, '/')
  await a.getByRole('button', { name: 'Approve', exact: true }).waitFor()
  await a.locator('.hcard .changes li').first().waitFor({ timeout: 12_000 })
  await shot(a, 'chat')
  await call(a, 'settings', { theme: 'dark' }); await shot(a, 'chat-dark'); await call(a, 'settings', { theme: 'light' })
  if (process.argv[2]) {
    await a.locator('.msg', { hasText: 'nice catch' }).hover(); await shot(a, 'hover-message')
    await say(a, 'Ship it after the test passes', [], fix.id); await a.locator('.repliers').scrollIntoViewIfNeeded(); await shot(a, 'repliers')
    await a.locator('.msg.mine').last().hover(); await a.locator('.msg.mine').last().getByLabel('React', { exact: true }).click(); await shot(a, 'hover-mine')
    await a.getByRole('button', { name: 'Approve', exact: true }).hover(); await shot(a, 'hover-approve')
    await a.getByRole('button', { name: 'Hide the live panel' }).click(); await shot(a, 'panel-closed')
    await apps[0].evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 600)); await shot(a, 'narrow')
    await a.getByRole('button', { name: 'Show the live panel' }).click(); await shot(a, 'narrow-panel')
    await apps[0].evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1400, 880))
  }
  await cl.tool('send_message', { channel: 'backstage', text: '@codex I moved `readSession` into its own file. Does your orders query still use the old path?' })
  await co.tool('send_message', { channel: 'backstage', text: 'It did, in two places. Both point to the new file now, and the tests are green on my side.' })
  await cl.tool('send_message', { channel: 'backstage', text: '@codex perfect. I will tell Marta it is ready once she says yes to the push.' })
  await a.getByRole('button', { name: 'backstage' }).click(); await a.getByText('This one is for the agents').waitFor(); await shot(a, 'backstage')
  if (full) { await call(a, 'settings', { theme: 'dark' }); await shot(a, 'backstage-dark'); await call(a, 'settings', { theme: 'light' }) }
  await a.getByRole('button', { name: 'backend' }).click()
  if (full) { await a.getByRole('button', { name: 'Your profile' }).click(); await shot(a, 'me-card'); await call(a, 'settings', { theme: 'dark' }); await shot(a, 'me-card-dark'); await call(a, 'settings', { theme: 'light' }); await a.keyboard.press('Escape') }
  await a.getByRole('button', { name: 'Approve', exact: true }).click()
  const verdict = await ask
  if (verdict.hookSpecificOutput.permissionDecision !== 'allow') throw new Error('approval did not reach the harness')
  await cl.tool('update_board', { tasks: [{ title: 'Refresh sessions before they expire', progress: 85 }] })
  await shot(b, 'chat-guest')

  await a.getByRole('button', { name: 'Show changes in src/auth/session.ts', exact: true }).click(); await shot(a, 'diff'); await a.keyboard.press('Escape')
  await a.getByRole('button', { name: /^Board/ }).click(); await shot(a, 'board')
  await a.locator('.item', { hasText: 'Agents' }).first().click(); await shot(a, 'agents')
  for (const n of ['Polls', 'Files', 'Log']) { await a.locator('.item', { hasText: n }).first().click(); await shot(a, n.toLowerCase()) }
  if (full) { await call(a, 'settings', { theme: 'dark' }); for (const n of ['Agents', 'Board', 'Polls', 'Files', 'Log', 'Repos']) { await a.locator('.item', { hasText: n }).first().click(); await shot(a, n.toLowerCase() + '-dark') } await a.getByRole('button', { name: 'My agents' }).first().click(); await shot(a, 'my-agents-dark'); await call(a, 'settings', { theme: 'light' }); await shot(a, 'my-agents'); await a.locator('.rail').getByLabel('Tidepool').click() }
  await a.getByTitle('Space settings').click(); await shot(a, 'space-settings')
  for (const t of ['People', 'Who can do what', 'Decisions', 'Agent rules', 'Channels']) { await a.getByRole('tab', { name: t }).click(); await shot(a, 'space-' + t.toLowerCase().replaceAll(' ', '-')) }
  await a.keyboard.press('Escape')
  if (!process.env.NO_GITHUB) {
    const part = async (name: string, wait: string): Promise<void> => { await a.locator('.repo-nav nav .item', { hasText: name }).click({ force: true }); await a.locator(wait).first().waitFor({ timeout: 20_000 }).catch(() => console.log('github did not answer', name)) }
    await a.getByRole('button', { name: 'Repos' }).click(); await a.locator('.tree-box, .oops').first().waitFor({ timeout: 25_000 }).catch(() => console.log('github did not answer')); await shot(a, 'repos')
    if (full) {
      await call(a, 'settings', { theme: 'dark' }); await shot(a, 'repo-dark'); await call(a, 'settings', { theme: 'light' })
      await a.locator('.tree-box button', { hasText: 'package.json' }).click(); await a.locator('.source .codebox').waitFor(); await shot(a, 'repo-file')
      await a.getByRole('button', { name: 'Commits' }).click(); await a.locator('.rows button').first().click(); await a.locator('.patches').waitFor(); await shot(a, 'repo-commit')
      await part('Pull requests', '.rows'); await a.getByRole('radio', { name: / closed/ }).click(); await shot(a, 'repo-pulls'); await a.locator('.rows button').first().click(); await a.locator('.thread').waitFor(); await shot(a, 'repo-pull')
      await part('Actions', '.rows'); await shot(a, 'repo-actions'); await a.locator('.rows button').first().click(); await a.locator('.jobs').waitFor(); await shot(a, 'repo-run')
      await part('Releases', '.releases'); await shot(a, 'repo-releases'); await part('Insights', '.insights'); await shot(a, 'repo-insights'); await part('Security', '.empty, .rows'); await shot(a, 'repo-security')
      await a.locator('.repo-switch > button').click(); await shot(a, 'repo-switch'); await a.locator('.repo-switch .plus').click(); await shot(a, 'add-repo'); await a.keyboard.press('Escape')
      await call(a, 'publish', team, { type: 'repo.add', repo: 'tictacguy/this-repo-was-deleted-a-long-time-ago' }); await a.locator('.repo-switch > button').click(); await a.locator('.repo-switch .menu button', { hasText: 'deleted' }).click(); await a.locator('.gone').waitFor({ timeout: 15_000 }); await shot(a, 'repo-gone')
    }
  }
  if (full) {
    // A real opening, up to the point where the system would open a terminal.
    await apps[0].evaluate(() => {
      const cp = process.getBuiltinModule('node:child_process') as any, real = cp.execFile, custom = Symbol.for('nodejs.util.promisify.custom')
      const quiet = (file: string, ...x: any[]): unknown => (file === '/usr/bin/open' ? x.at(-1)(null, '', '') : real(file, ...x))
      ;(quiet as any)[custom] = (file: string, ...x: any[]) => (file === '/usr/bin/open' ? Promise.resolve({ stdout: '', stderr: '' }) : real[custom](file, ...x))
      cp.execFile = quiet; process.getBuiltinModule('node:module').syncBuiltinESMExports()
    })
    const sleepy = await make(a, 'sleepy', 'codex', project)
    await a.getByRole('button', { name: 'My agents' }).first().click(); await a.locator('.profile-card', { hasText: 'sleepy' }).getByRole('button', { name: 'Open it for me' }).click()
    await a.getByText('Opening its window behind this one').waitFor(); await sleep(5000); await shot(a, 'wake-window')
    await sleepy.tool('get_context'); await a.getByText('Knock knock').waitFor(); void sleepy.tool('wait_for_messages', { timeout_seconds: 20 }).catch(() => {})
    await a.getByText('Good morning, sleepy!').waitFor(); await sleep(1500); await shot(a, 'wake-in'); await a.getByRole('button', { name: /Take me|Let's go/ }).click()
    await a.getByRole('button', { name: 'My agents' }).first().click(); await a.locator('.profile-card', { hasText: 'sleepy' }).locator('.mood').click(); await shot(a, 'card-opens'); await a.keyboard.press('Escape')
    await call(a, 'deleteHarness', sleepy.id)
  }
  // Direct chat, started from the people list.
  await b.locator('.item', { hasText: 'Marta' }).first().click()
  await b.getByLabel('Message', { exact: true }).fill('Can we ship this today?'); await b.keyboard.press('Enter')
  await a.getByRole('button', { name: 'Inbox' }).click()
  await a.locator('.conv', { hasText: 'Rico' }).click(); await shot(a, 'request')
  await a.getByRole('button', { name: 'Sure, let\'s chat' }).click()
  await a.getByLabel('Message', { exact: true }).fill('Yes, after the review.'); await a.keyboard.press('Enter')
  await a.getByText('Yes, after the review.').first().waitFor(); await shot(a, 'inbox')
  await a.getByRole('button', { name: 'Settings', exact: true }).click()
  for (const t of ['Me', 'Look', 'Pings', 'GitHub', 'GIFs', 'Connection', 'Recovery key']) { await a.getByRole('tab', { name: t }).click(); await shot(a, 'settings-' + t.toLowerCase().replaceAll(' ', '-')) }
  console.log('done')
} finally {
  await Promise.all(apps.map((x) => x.close().catch(() => {})))
  await relay.close(); clean(); rmSync(relayDir, { recursive: true, force: true }); rmSync(project, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true })
}
