import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { gifs } from '../src/main/giphy.ts'
import { GitHub } from '../src/main/github.ts'
import { repoOf } from '../src/main/monitor.ts'
import type { Vault } from '../src/main/vault.ts'

test('caches with etags, explains limits, and logs in with the device flow', async () => {
  let polls = 0, hits304 = 0, limited = false
  const s = createServer((q, r) => {
    const send = (o: unknown, code = 200, h = {}): void => { r.writeHead(code, { 'content-type': 'application/json', etag: '"1"', ...h }); r.end(JSON.stringify(o)) }
    if (q.url === '/login/device/code') return send({ device_code: 'd', user_code: 'AB-12', verification_uri: 'https://github.com/login/device', interval: 0.01, expires_in: 5 })
    if (q.url === '/login/oauth/access_token') return send(++polls < 3 ? { error: 'authorization_pending' } : { access_token: 't0k' })
    if (limited) return send({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' })
    if (q.headers['if-none-match']) { hits304++; r.writeHead(304).end(); return }
    if (q.url === '/user') return send({ login: 'ann' }, q.headers.authorization === 'Bearer t0k' ? 200 : 401)
    if (q.url!.includes('/issues')) return send([{ number: 1, title: 'bug', user: { login: 'x' }, state: 'open' }, { number: 2, title: 'pr', pull_request: {}, user: null }])
    if (q.url!.includes('/pulls')) return send([{ number: 2, title: 'pr', merged_at: 'x', state: 'closed', user: null }])
    if (q.url!.includes('/actions')) return send({ workflow_runs: [{ id: 1, name: 'ci', status: 'completed', conclusion: 'success' }] })
    if (q.url!.includes('/releases')) return send([])
    send({ private: false, stargazers_count: 3, default_branch: 'main' })
  })
  await new Promise<void>((r) => s.listen(0, r))
  const base = `http://127.0.0.1:${(s.address() as { port: number }).port}`
  const vault = { data: { githubToken: null as string | null }, save: () => {} } as unknown as Vault
  const gh = new GitHub(vault, base, base)
  const r = await gh.load('a/b')
  assert.deepEqual([r.issues.length, r.pulls[0].state, r.pulls[0].author, r.runs[0].conclusion], [1, 'merged', 'ghost', 'success'])
  r.fetchedAt = 0
  await gh.load('a/b')
  assert.equal(hits304, 5)
  let code = ''
  assert.equal(await gh.deviceLogin((c) => { code = c.userCode }, 'client'), 'ann')
  assert.deepEqual([code, vault.data!.githubToken], ['AB-12', 't0k'])
  await assert.rejects(gh.setToken('bad'), /refused/)
  assert.equal(vault.data!.githubToken, 't0k', 'a bad token does not replace a good one')
  limited = true
  await assert.rejects(gh.load('c/d'), /hourly limit/)
  await assert.rejects(gh.load('../x'), /owner\/name/)
  s.close(); s.closeAllConnections()
})

const serve = async (answer: (url: URL, auth?: string) => [number, unknown]): Promise<{ base: string; close: () => void }> => {
  const s = createServer((q, r) => { const [code, o] = answer(new URL(q.url!, 'http://x'), q.headers.authorization); r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o)) })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${(s.address() as { port: number }).port}`, close: () => { s.close(); s.closeAllConnections() } }
}
test('your own repositories come page by page, and only with an account', async () => {
  const s = await serve((u) => [200, Array.from({ length: u.searchParams.get('page') === '1' ? 100 : 3 }, (_, i) => ({ full_name: `ann/${u.searchParams.get('page')}-${i}`, private: i === 0, description: null, pushed_at: 'x' }))])
  const vault = { data: { githubToken: null as string | null }, save: () => {} } as unknown as Vault
  const gh = new GitHub(vault, s.base, s.base)
  assert.deepEqual(await gh.mine(), [])
  vault.data!.githubToken = 't'
  const mine = await gh.mine()
  assert.deepEqual([mine.length, mine[0].private, mine[0].description, mine[102].repo], [103, true, '', 'ann/2-2'])
  s.close()
})
test('the repository of a folder is read from its remote address', () => {
  for (const x of ['https://github.com/ann/app.git', 'git@github.com:ann/app.git', 'ssh://git@github.com/ann/app', 'https://ann:secret@github.com/ann/app/']) assert.equal(repoOf(x), 'ann/app', x)
  for (const x of ['https://gitlab.com/ann/app', 'https://github.com.evil.net/ann/app', '/home/ann/app', '']) assert.equal(repoOf(x), null, x)
})
test('GIFs: searches, shows the popular ones, and explains what is wrong', async () => {
  const seen: string[] = []
  const pic = { fixed_width: { url: 'u', width: '200', height: '100' } }
  const s = await serve((u) => { seen.push(u.pathname); return u.searchParams.get('api_key') === 'good' ? [200, { data: [{ id: 'abcDEF123', title: 'cat', images: pic }, { id: '../evil', images: pic }] }] : [401, {}] })
  const found = await gifs('good', ' cat ', s.base)
  await gifs('good', '', s.base)
  assert.deepEqual([found.length, found[0].width, found[0].url], [1, 200, 'https://media.giphy.com/media/abcDEF123/giphy.gif'])
  assert.deepEqual(seen, ['/v1/gifs/search', '/v1/gifs/trending'])
  await assert.rejects(gifs('bad', 'x', s.base), /refused the key/)
  s.close()
  await assert.rejects(gifs('good', 'x', s.base), /does not answer/)
})
