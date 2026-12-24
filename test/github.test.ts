import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { GitHub } from '../src/main/github.ts'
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
