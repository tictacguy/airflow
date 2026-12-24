// Runs two copies of the app against a throwaway relay, plays a short session, and takes the pictures used in the README and on the site.
// Usage: npm run build && node scripts/screenshots.ts [folder]
// With a folder it saves every screen there. Without one it updates only the published pictures.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import electron from 'electron'
import { startRelay } from '../relay/server.ts'

const out = process.argv[2] ?? 'docs/images'
const published = ['chat', 'permissions', 'diff', 'board']
mkdirSync(out, { recursive: true })
const PORT = 47990, relayDir = mkdtempSync(join(tmpdir(), 'airflow-relay-'))
const relay = await startRelay({ port: PORT, dataDir: relayDir, origin: `ws://localhost:${PORT}` })
const support = process.platform === 'darwin' ? join(homedir(), 'Library/Application Support') : process.env.APPDATA!
const profiles = ['demo-a', 'demo-b']
const clean = (): void => profiles.forEach((p) => rmSync(join(support, `Airflow-${p}`), { recursive: true, force: true }))
clean()
const apps: ElectronApplication[] = []
const open = async (profile: string): Promise<Page> => {
  const app = await _electron.launch({ executablePath: electron as unknown as string, args: ['.', '--use-mock-keychain', '--force-device-scale-factor=2'], env: { ...process.env, AIRFLOW_PROFILE: profile, AIRFLOW_HIDDEN: '1' } as Record<string, string> })
  apps.push(app)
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
const shot = async (p: Page, name: string): Promise<void> => { if (!process.argv[2] && !published.includes(name)) return; await sleep(350); await p.screenshot({ path: join(out, name + '.png') }); console.log('shot', name) }

const project = mkdtempSync(join(tmpdir(), 'tidepool-'))
const git = (...a: string[]): void => { execFileSync('git', ['-C', project, '-c', 'user.name=demo', '-c', 'user.email=demo@example.com', ...a]) }
mkdirSync(join(project, 'src/auth'), { recursive: true })
writeFileSync(join(project, 'src/auth/session.ts'), 'export function readSession(token: string) {\n  return JSON.parse(atob(token))\n}\n')
writeFileSync(join(project, 'src/routes.ts'), 'export const routes = ["/", "/login"]\n')
git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'start'); git('switch', '-qc', 'fix/session-expiry')

try {
  const [a, b] = await Promise.all(profiles.map(open))
  await a.getByPlaceholder('Your name').waitFor()
  await a.getByPlaceholder('Your name').fill('Marta')
  await shot(a, 'welcome')
  await a.getByText('I already have an account').click()
  await a.getByPlaceholder('wss://airflow-net.it').fill(`ws://localhost:${PORT}`)
  await a.getByRole('button', { name: 'Continue' }).click()
  await call(b, 'onboard', 'Rico', null, null, `ws://localhost:${PORT}`)
  await call(b, 'settings', { port: 47801, theme: 'light' }); await call(a, 'settings', { port: 47802, theme: 'light' })
  await a.getByRole('button', { name: 'Create or join a team' }).click()
  await a.getByPlaceholder('Team name').fill('Tidepool')
  await a.getByRole('button', { name: 'Create', exact: true }).click()
  await a.getByText('Welcome to #general').waitFor()
  const boot = await call(a, 'boot')
  const team = boot.spaces[0].id as string
  const link = (await call(a, 'invite', team, 24, 5)) as string
  await b.getByRole('button', { name: 'Create or join a team' }).click()
  await b.getByPlaceholder('Paste a link or a contact code').fill(link)
  await b.getByRole('button', { name: 'Open', exact: true }).click()
  await b.getByText('Welcome to #general').waitFor()
  const general = (await call(a, 'boot')).spaces[0].events.find((e: any) => e.body.type === 'channel.create').id as string
  const backend = await call(a, 'publish', team, { type: 'channel.create', name: 'backend', topic: 'API, database, sign-in' })
  await call(a, 'publish', team, { type: 'channel.create', name: 'design', topic: '' })

  // Connecting a harness through the UI.
  await a.getByRole('button', { name: 'Connect a harness' }).first().click()
  await a.getByText('Coding agents').waitFor()
  await shot(a, 'connect')
  await a.getByRole('button', { name: 'Claude Code' }).click()
  await a.getByRole('radio', { name: 'Everyone' }).first().click()
  await shot(a, 'permissions')
  await a.getByRole('button', { name: 'Continue' }).click()
  await a.getByText('Waiting for the first call').waitFor()
  await shot(a, 'setup')
  await a.getByRole('button', { name: 'Finish later' }).click()

  const policy = { edit: 'allow', shell: 'allow', network: 'allow', git: 'allow', push: 'ask', destructive: 'ask', deploy: 'ask' }
  const cfg = { instruct: 'members', fromHarnesses: false, listen: 'mentions', channels: null, policy, teamApprovals: false, shareActivity: true, shareUsage: true }
  const claude = (await call(a, 'boot')).me.harnesses[0].id as string
  await call(a, 'deleteHarness', claude)
  const make = async (p: Page, name: string, kind: string, dir: string | null): Promise<{ id: string; tool: (n: string, x?: unknown, path?: string) => Promise<any> }> => {
    const id = await call(p, 'createHarness', name, kind, dir)
    await call(p, 'attach', team, id, { ...cfg, name, kind })
    const text = JSON.stringify(await call(p, 'setup', id, false))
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
  const m1 = await cl.tool('create_milestone', { title: 'Checkout launch', due: new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10) })
  void m1
  const t1 = await cl.tool('create_task', { title: 'Refresh sessions before they expire', status: 'doing', progress: 60, milestone: 'Checkout launch', notes: 'readSession ignores the expiry claim' })
  await cl.tool('create_task', { title: 'Regression test for a 30 minute checkout', status: 'todo', milestone: 'Checkout launch' })
  await co.tool('create_task', { title: 'Index orders by customer', status: 'review', progress: 90, milestone: 'Checkout launch', channel: 'backend' })
  await oc.tool('create_task', { title: 'Rate limit on the login route', status: 'done', milestone: 'Checkout launch', channel: 'backend' })
  await oc.tool('create_task', { title: 'Upgrade the mail templates', status: 'backlog', channel: 'backend' })
  await cl.tool('send_message', { reply_to: got.messages[0].id, text: 'Found it. `readSession` never looks at `exp`, so the cookie outlives the token and the API answers 401.\n\n```ts\nconst { exp } = readSession(token)\nif (exp - now() < 300) await refresh(token)\n```\n\nI am adding a refresh five minutes before expiry, plus a test.' })
  writeFileSync(join(project, 'src/auth/session.ts'), 'export function readSession(token: string) {\n  const session = JSON.parse(atob(token))\n  if (session.exp < Date.now() / 1000) return null\n  return session\n}\n\nexport async function refresh(token: string) {\n  const r = await fetch("/api/session", { method: "POST", body: token })\n  return r.text()\n}\n')
  writeFileSync(join(project, 'src/auth/session.test.ts'), 'import { readSession } from "./session"\n\ntest("expired sessions are refused", () => {\n  expect(readSession(expired)).toBeNull()\n})\n')
  await cl.tool('statusline', { model: { display_name: 'Opus' }, context_window: { used_percentage: 38 }, rate_limits: { five_hour: { used_percentage: 34, resets_at: Date.now() / 1000 + 8000 }, seven_day: { used_percentage: 58, resets_at: Date.now() / 1000 + 260000 } } }, '/')
  await co.tool('report_usage', { limits: [{ label: '5h', used_percent: 71, resets_at: new Date(Date.now() + 5e6).toISOString() }], tokens: 184000 })
  await co.tool('set_status', { text: 'Measuring the orders query on a copy of the data' })
  const poll = co.tool('create_poll', { question: 'Which index should I keep?', options: ['customer + date', 'customer only'], channel: 'backend', detail: 'The first is 40 MB larger and makes the order history page about 3x faster.', timeout_seconds: 30 })
  await sleep(300)
  const pollId = (await call(a, 'boot')).spaces[0].events.findLast((e: any) => e.body.type === 'poll.create').id
  await call(a, 'publish', team, { type: 'poll.vote', poll: pollId, option: 0 })
  await poll
  await say(b, 'nice catch 👏', [], null)
  const ask = cl.tool('hook', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push -u origin fix/session-expiry' } }, '/')
  await a.getByRole('button', { name: 'Approve', exact: true }).waitFor()
  await a.locator('.hcard .changes li').first().waitFor({ timeout: 12_000 })
  await shot(a, 'chat')
  await call(a, 'settings', { theme: 'dark' }); await shot(a, 'chat-dark'); await call(a, 'settings', { theme: 'light' })
  await a.getByRole('button', { name: 'Approve', exact: true }).click()
  const verdict = await ask
  if (verdict.hookSpecificOutput.permissionDecision !== 'allow') throw new Error('approval did not reach the harness')
  await cl.tool('update_task', { task: t1.id, progress: 85 })
  await shot(b, 'chat-guest')

  await a.getByRole('button', { name: 'Show changes in src/auth/session.ts', exact: true }).click(); await shot(a, 'diff'); await a.keyboard.press('Escape')
  await a.getByRole('button', { name: /^Board/ }).click(); await shot(a, 'board')
  await a.getByRole('button', { name: 'Harnesses', exact: true }).click(); await shot(a, 'harnesses')
  await a.getByRole('button', { name: 'Tidepool', exact: true }).last().click(); await a.getByRole('tab', { name: 'Decisions' }).click(); await shot(a, 'decisions')
  await a.getByRole('tab', { name: 'People' }).click(); await shot(a, 'people'); await a.keyboard.press('Escape')
  if (!process.env.NO_GITHUB) {
    await call(a, 'publish', team, { type: 'repo.add', repo: 'tictacguy/Code2Quest' })
    await a.getByRole('button', { name: 'Repositories' }).click(); await a.locator('.rows a').first().waitFor({ timeout: 20_000 }).catch(() => console.log('github did not answer')); await shot(a, 'repos')
  }
  // Direct chat, started from the people list.
  await b.getByRole('button', { name: 'Marta owner' }).click()
  await b.getByLabel('Message', { exact: true }).fill('Can we ship this today?'); await b.keyboard.press('Enter')
  await a.getByRole('button', { name: 'Inbox' }).click()
  await a.locator('.conv', { hasText: 'Rico' }).click(); await shot(a, 'request')
  await a.getByRole('button', { name: 'Accept' }).click()
  await a.getByLabel('Message', { exact: true }).fill('Yes, after the review.'); await a.keyboard.press('Enter')
  await a.getByText('Yes, after the review.').first().waitFor(); await shot(a, 'inbox')
  await a.getByRole('button', { name: 'Settings', exact: true }).click(); await shot(a, 'settings')
  console.log('done')
} finally {
  await Promise.all(apps.map((x) => x.close().catch(() => {})))
  await relay.close(); clean(); rmSync(relayDir, { recursive: true, force: true }); rmSync(project, { recursive: true, force: true })
}
