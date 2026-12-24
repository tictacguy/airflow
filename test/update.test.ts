import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { download, look, newer } from '../src/main/update.ts'
import { tmp } from './helpers.ts'

const HOME = 'https://github.com/tictacguy/airflow/releases/download/v0.10.0/'
const names = ['Airflow-mac-arm64.dmg', 'Airflow-mac-x64.dmg', 'Airflow-win-x64.exe', 'SHA256SUMS.txt']
const release = (home = HOME): typeof fetch => async () => Response.json({ tag_name: 'v0.10.0', assets: names.map((name) => ({ name, browser_download_url: home + name })) })

test('only a higher version is an update', () => {
  assert.ok(newer('0.10.0', '0.9.9')); assert.ok(newer('1.0.0', '0.99.0')); assert.ok(newer('0.2.1', '0.2.0'))
  for (const [a, b] of [['0.1.0', '0.2.0'], ['0.2.0', '0.2.0'], ['0.3.0-beta', '0.2.0'], ['', '0.2.0'], ['nope', '0.2.0']]) assert.equal(newer(a, b), false, `${a} over ${b}`)
})
test('picks the file for this computer, and only from our releases', async () => {
  assert.equal((await look('0.2.0', 'darwin', 'arm64', release()))?.file, 'Airflow-mac-arm64.dmg')
  assert.equal((await look('0.2.0', 'win32', 'x64', release()))?.file, 'Airflow-win-x64.exe')
  assert.equal(await look('0.10.0', 'darwin', 'arm64', release()), null)
  assert.equal(await look('0.2.0', 'darwin', 'arm64', release('https://example.com/')), null)
})
test('a download that does not match its fingerprint is thrown away', async () => {
  const dir = tmp(), good = Buffer.from('new version'), r = (await look('0.2.0', 'win32', 'x64', release()))!
  const server = (body: Buffer): typeof fetch => async (url) => String(url).endsWith('SHA256SUMS.txt') ? new Response(`${createHash('sha256').update(good).digest('hex')}  Airflow-win-x64.exe\n`) : new Response(new Uint8Array(body), { headers: { 'content-length': String(body.length) } })
  await assert.rejects(download(r, dir, () => {}, server(Buffer.from('something else'))), /broken/)
  assert.deepEqual(readdirSync(dir), [])
  const seen: number[] = [], file = await download(r, dir, (p) => seen.push(p), server(good))
  assert.deepEqual(readFileSync(file), good); assert.equal(seen.at(-1), 100); assert.ok(existsSync(file))
})
test('without a published fingerprint nothing is downloaded', async () => {
  const r = (await look('0.2.0', 'win32', 'x64', release()))!
  const lists: [string, () => Response][] = [['missing', () => new Response('Not Found', { status: 404 })], ['without our file', () => new Response(`${'a'.repeat(64)}  Airflow-mac-arm64.dmg\n`)], ['not a fingerprint', () => new Response('nothing here  Airflow-win-x64.exe\n')]]
  for (const [what, list] of lists) {
    const dir = tmp(), asked: string[] = []
    await assert.rejects(download(r, dir, () => {}, async (url) => { asked.push(String(url)); return String(url).endsWith('SHA256SUMS.txt') ? list() : new Response('a program') }), /could not check/, what)
    assert.deepEqual(asked, [r.sums], what); assert.deepEqual(readdirSync(dir), [], what)
  }
  const bare: typeof fetch = async () => Response.json({ tag_name: 'v0.10.0', assets: names.slice(0, 3).map((name) => ({ name, browser_download_url: HOME + name })) })
  assert.equal(await look('0.2.0', 'win32', 'x64', bare), null, 'a release without the list is not offered')
})
