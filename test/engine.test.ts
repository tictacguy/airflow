import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import * as c from '../src/main/crypto.ts'
import { DEFAULT_SETTINGS, OWNER_APPROVES } from '../src/shared/reducer.ts'
import { channelOf, config, say, team, tmp, until, world } from './helpers.ts'

let w: Awaited<ReturnType<typeof world>>
before(async () => { w = await world() })
after(() => w.close())

test('invite, talk, and the relay never sees the content', async () => {
  const [ann, bob] = [await w.user('Annabelle'), await w.user('Bob')]
  const id = await team(ann, bob)
  await say(ann, id, 'the launch code is swordfish')
  await until(() => bob.space(id).state.messages.some((m) => m.text.includes('swordfish')), 'bob reads')
  for (const f of readdirSync(w.relayDir)) if (f.startsWith('relay.db')) {
    const raw = readFileSync(join(w.relayDir, f)).toString('latin1')
    // Long words only: three letters turn up by chance in encrypted text, about 3 times in 100.
    for (const word of ['swordfish', 'Crew', 'Annabelle', 'general']) assert.ok(!raw.includes(word), `${word} found in ${f}`)
  }
})

test('files are encrypted, checked, and closed to outsiders', async () => {
  const [ann, eve] = [await w.user('Ann'), await w.user('Eve')]
  const id = await team(ann)
  const f = await ann.upload(id, '../../etc/x.txt', 'text/plain', Buffer.from('plain secret'))
  assert.equal(f.name, '.._.._etc_x.txt')
  assert.ok(!readFileSync(join(w.relayDir, 'blobs', f.blob)).includes('plain secret'))
  assert.equal((await ann.download(f)).toString(), 'plain secret')
  await assert.rejects(eve.download(f), /not available/)
  await assert.rejects(ann.download({ ...f, key: c.newKey() }))
})

test('a removed member loses the relay, the new key and the old invite', async () => {
  const [ann, bob, cat] = [await w.user('Ann'), await w.user('Bob'), await w.user('Cat')]
  const id = await team(ann, bob, cat)
  const link = await ann.createInvite(id, 1, 5)
  const old = [...bob.space(id).ring]
  await ann.removeMember(id, bob.me.id)
  await until(() => !bob.spaces.has(id), 'bob is out')
  await until(() => cat.space(id).ring.length === 2, 'cat has the new key')
  await say(cat, id, 'after bob')
  await until(() => ann.space(id).state.messages.some((m) => m.text === 'after bob'), 'ann reads')
  const db = new DatabaseSync(join(w.relayDir, 'relay.db'), { readOnly: true })
  const last = db.prepare('SELECT * FROM events WHERE space = ? ORDER BY seq DESC LIMIT 1').get(id) as { epoch: number; seq: number; data: string }
  db.close()
  assert.equal(last.epoch, 2)
  assert.throws(() => c.openEvent(old[0], id, 2, last.seq, last.data))
  await assert.rejects(bob.openLink(link), /not valid/)
})

test('when somebody leaves, an admin changes the key', async () => {
  const [ann, bob] = [await w.user('Ann'), await w.user('Bob')]
  const id = await team(ann, bob)
  await bob.leave(id)
  await until(() => ann.space(id).ring.length === 2, 'rotated')
})

test('a relay that offers its own key is refused', async () => {
  const ann = await w.user('Ann')
  const id = await team(ann)
  const s = ann.space(id)
  const evil = [...s.ring, c.newKey()]
  ann.relay.emit('push', { t: 'rotated', space: id, epoch: 2, head: s.seq, sealed: c.seal(ann.me.boxKey, JSON.stringify(evil), `airflow/ring/v1|${id}|2`) })
  await assert.rejects(say(ann, id, 'hello?'), /not announced by an admin/)
})

test('forged, altered and replayed events do nothing', async () => {
  const [ann, bob] = [await w.user('Ann'), await w.user('Bob')]
  const id = await team(ann, bob)
  const key = bob.space(id).ring[0], ch = channelOf(bob, id)
  const body = { type: 'message.send', channel: ch, text: 'I am Ann', mentions: [], replyTo: null, files: [] }
  // Bob signs but claims to be Ann.
  const forged = c.sealEvent(key, { ...bob.me, id: ann.me.id }, id, 1, { id: c.newId(), ts: Date.now(), body })
  await bob.relay.request('append', { space: id, epoch: 1, data: forged })
  const good = c.sealEvent(key, bob.me, id, 1, { id: c.newId(), ts: Date.now(), body: { ...body, text: 'once' } })
  for (let i = 0; i < 2; i++) await bob.relay.request('append', { space: id, epoch: 1, data: good })
  await bob.relay.request('append', { space: id, epoch: 1, data: 'AAAA' })
  await say(bob, id, 'end')
  await until(() => ann.space(id).state.messages.some((m) => m.text === 'end'), 'log goes on')
  assert.deepEqual(ann.space(id).state.messages.map((m) => m.text), ['once', 'end'])
  assert.throws(() => c.openEvent(key, id, 2, 1, good), 'epoch is bound')
})

test('members cannot do what only admins can', async () => {
  const [ann, bob, cat] = [await w.user('Ann'), await w.user('Bob'), await w.user('Cat')]
  const id = await team(ann, bob, cat)
  await assert.rejects(bob.removeMember(id, cat.me.id), /not allowed/)
  await assert.rejects(bob.rotate(id), /not allowed/)
  await assert.rejects(bob.publish(id, { type: 'channel.create', name: 'x', topic: '' }), /not allowed/)
  await assert.rejects(bob.publish(id, { type: 'member.role', user: bob.me.id, role: 'admin' }), /not allowed/)
  await assert.rejects(bob.relay.request('rotate', { space: id, epoch: 2, sealed: { [bob.me.id]: 'x' } }), /admins only/)
  await assert.rejects(bob.relay.request('destroy', { space: id }), /owner only/)
  await ann.setRole(id, bob.me.id, 'admin')
  await until(() => bob.space(id).state.members[bob.me.id].role === 'admin', 'promoted')
  await bob.removeMember(id, cat.me.id)
  await assert.rejects(bob.removeMember(id, ann.me.id), /not allowed/)
})

test('roles: a moderator keeps order, a guest only talks, and nobody lifts others above themselves', async () => {
  const [ann, mod, gus] = [await w.user('Ann'), await w.user('Mod'), await w.user('Gus')]
  const id = await team(ann, mod, gus)
  await ann.setRole(id, mod.me.id, 'moderator')
  await ann.setRole(id, gus.me.id, 'guest')
  const role = (who: string): string => gus.space(id).state.members[who].role
  await until(() => role(mod.me.id) === 'moderator' && role(gus.me.id) === 'guest', 'roles arrive')
  await say(gus, id, 'hello')
  const sent = await until(() => mod.space(id).state.messages.find((m) => m.text === 'hello'), 'the message arrives')
  await assert.rejects(gus.publish(id, { type: 'message.pin', target: sent.id, on: true }), /not allowed/)
  await assert.rejects(gus.publish(id, { type: 'poll.create', channel: channelOf(gus, id), question: 'x', options: ['a', 'b'], detail: '', capability: null, approval: false }), /not allowed/)
  await assert.rejects(gus.publish(id, { type: 'harness.add', harness: 'x'.repeat(43), config: config('G') }), /not allowed|valid|expected/i)
  await mod.publish(id, { type: 'message.pin', target: sent.id, on: true })
  await until(() => gus.space(id).state.pins.includes(sent.id), 'pinned for everybody')
  await assert.rejects(mod.setRole(id, gus.me.id, 'member'), /not allowed/)
  await assert.rejects(mod.removeMember(id, gus.me.id), /not allowed/)
  await mod.publish(id, { type: 'message.delete', target: sent.id })
  await until(() => gus.space(id).state.index.get(sent.id)?.deleted, 'deleted for everybody')
  assert.deepEqual(gus.space(id).state.pins, [], 'a deleted message is not pinned any more')
  await ann.setRole(id, mod.me.id, 'admin')
  await until(() => mod.space(id).state.members[mod.me.id].role === 'admin', 'promoted')
  await assert.rejects(mod.setRole(id, gus.me.id, 'admin'), /not allowed/)
  await mod.setRole(id, gus.me.id, 'moderator')
})

test('direct chat: request, accept, reply, and safety numbers match', async () => {
  const [ann, bob] = [await w.user('Ann'), await w.user('Bob')]
  const id = await ann.openLink(bob.contactLink)
  await say(ann, id, 'hi')
  await until(() => bob.spaces.get(id)?.state.messages.length === 1, 'request arrives')
  assert.equal(bob.space(id).state.members[bob.me.id], undefined)
  await assert.rejects(say(bob, id, 'too early'), /not allowed/)
  await bob.join(id)
  await say(bob, id, 'hello')
  assert.equal(await bob.openLink(ann.me.id), id, 'the same chat is reused')
  assert.equal(c.safetyNumber(ann.me.id, bob.me.id), c.safetyNumber(bob.me.id, ann.me.id))
})

test('restart reads the cache, catches up, and survives a cut file', async () => {
  const dir = tmp()
  const [ann, bob] = [await w.user('Ann', dir), await w.user('Bob')]
  const id = await team(ann, bob)
  await say(ann, id, 'one')
  ann.stop()
  await say(bob, id, 'two')
  const { appendFileSync } = await import('node:fs')
  appendFileSync(join(dir, 'spaces', id + '.jsonl'), '{"seq":')
  const again = await w.user('Ann', dir)
  await until(() => again.space(id).state.messages.length === 2, 'caught up')
  assert.deepEqual(again.space(id).state.messages.map((m) => m.text), ['one', 'two'])
})

test('the same seed on another machine finds everything', async () => {
  const ann = await w.user('Ann')
  const id = await team(ann)
  await say(ann, id, 'saved')
  const { Vault } = await import('../src/main/vault.ts')
  const { plain } = await import('./helpers.ts')
  const dir = tmp()
  new Vault(dir, plain).create({ seed: ann.data.seed, name: 'Ann', avatar: null, relay: ann.data.relay })
  const second = await w.user('Ann', dir)
  await until(() => second.spaces.get(id)?.state.messages[0]?.text === 'saved', 'history')
})

test('decisions: first vote, quorum, majority, veto, and who may vote', async () => {
  const [ann, bob, cat] = [await w.user('Ann'), await w.user('Bob'), await w.user('Cat')]
  const id = await team(ann, bob, cat)
  const s = ann.space(id).state, ch = channelOf(ann, id)
  const poll = (): Promise<string> => ann.publish(id, { type: 'poll.create', channel: ch, question: 'Which?', options: ['A', 'B'], detail: '', capability: null, approval: false })
  const vote = (e: typeof ann, p: string, option: number): Promise<string> => e.publish(id, { type: 'poll.vote', poll: p, option })
  const get = (p: string): NonNullable<(typeof s.messages)[0]['poll']> => s.index.get(p)!.poll!
  const rule = (polls: typeof OWNER_APPROVES, approvals = OWNER_APPROVES): Promise<string> => ann.publish(id, { type: 'space.update', settings: { ...s.settings, polls, approvals } })

  let p = await poll()
  await until(() => bob.space(id).state.index.has(p), 'poll seen')
  await vote(bob, p, 1)
  await until(() => get(p).status === 'decided', 'first vote decides')
  assert.equal(get(p).result, 1)
  await assert.rejects(vote(cat, p, 0), /not allowed/)

  await rule({ mode: 'quorum', quorum: 2, voters: 'member' })
  p = await poll()
  await vote(ann, p, 0)
  await until(() => cat.space(id).state.index.has(p), 'poll seen')
  await vote(bob, p, 1)
  assert.equal(bob.space(id).state.index.get(p)!.poll!.status, 'open')
  await vote(cat, p, 1)
  await until(() => get(p).result === 1, 'two votes for B')

  await rule({ mode: 'majority', quorum: 1, voters: 'admin' }, { mode: 'quorum', quorum: 2, voters: 'member' })
  p = await poll()
  await until(() => bob.space(id).state.index.has(p), 'poll seen')
  await assert.rejects(vote(bob, p, 0), /not allowed/)

  // Approvals: owner only by default, even though the team asks for two votes.
  const h = ann.createHarness('claude', 'claude-code', null)
  await ann.attach(id, h.id, config('claude'))
  const request = (): Promise<string> => ann.publish(id, { type: 'poll.create', channel: ch, question: 'rm -rf', options: ['x', 'y'], detail: '', capability: 'destructive', approval: true }, h.id)
  p = await request()
  await until(() => bob.space(id).state.index.has(p), 'request seen')
  await assert.rejects(vote(bob, p, 0), /not allowed/)
  await vote(ann, p, 2)
  assert.equal(get(p).result, 2)
  await ann.attach(id, h.id, config('claude', { teamApprovals: true }))
  p = await request()
  await vote(ann, p, 0)
  assert.equal(get(p).status, 'open')
  await until(() => bob.space(id).state.index.has(p), 'request seen')
  await vote(bob, p, 2)
  await until(() => get(p).result === 2, 'one deny is a veto')
  await assert.rejects(ann.publish(id, { type: 'poll.create', channel: ch, question: 'x', options: ['a', 'b'], detail: '', capability: null, approval: true }), /not allowed/)
})

test('everybody starts with one team of their own, and gets a new one after deleting it', async () => {
  const dir = tmp(), ann = await w.user('Ann Lee', dir)
  const own = (): string[] => [...ann.spaces.values()].filter((s) => s.state.kind === 'team' && s.state.owner === ann.me.id).map((s) => s.id)
  await until(() => own().length === 1, 'the first team')
  const [first] = own()
  assert.equal(ann.space(first).state.name, "Ann's Hangar")
  ann.stop()
  const again = await w.user('Ann Lee', dir)
  await until(() => again.spaces.get(first)?.state.owner === again.me.id, 'the same team after a restart')
  await new Promise((r) => setTimeout(r, 200))
  assert.equal([...again.spaces.values()].filter((s) => s.state.owner === again.me.id).length, 1)
  await again.leave(first)
  await until(() => [...again.spaces.values()].some((s) => s.id !== first && s.state.owner === again.me.id), 'a new team')
})

test('only admins change the picture of a team, and it can be removed', async () => {
  const [ann, bob] = [await w.user('Ann'), await w.user('Bob')]
  const id = await team(ann, bob), avatar = 'data:image/png;base64,AAAA'
  await ann.publish(id, { type: 'space.update', avatar })
  await until(() => bob.space(id).state.avatar === avatar, 'bob sees it')
  await bob.publish(id, { type: 'space.update', avatar: null }).catch(() => {})
  await say(bob, id, 'done')
  await until(() => ann.space(id).state.messages.some((m) => m.text === 'done'), 'ann reads')
  assert.equal(ann.space(id).state.avatar, avatar)
  await ann.publish(id, { type: 'space.update', avatar: null })
  await until(() => bob.space(id).state.avatar === null, 'removed')
})
test('a space is made from a plan, and older ones get a room for agents', async () => {
  const w = await world()
  try {
    const dir = tmp(), a = await w.user('Ann', dir)
    const id = await a.createSpace('Shop', { name: 'Shop', avatar: null, channels: [{ name: 'design', topic: 'Looks' }, { name: 'code', topic: '' }], backstage: { name: 'kitchen', topic: 'x' }, settings: { ...DEFAULT_SETTINGS, polls: { mode: 'majority', quorum: 2, voters: 'member' } } })
    const s = a.space(id).state
    assert.deepEqual(Object.values(s.channels).map((c) => [c.name, c.agents]), [['design', false], ['code', false], ['kitchen', true]])
    assert.equal(s.settings.polls.mode, 'majority')
    // Before 0.1.4 a space had no such room: this is one of those.
    const old = await a.createSpace('Old')
    const back = Object.values(a.space(old).state.channels).find((c) => c.agents)!
    back.agents = false
    a.relay.emit('ready', (await a.relay.request<{ spaces: never[] }>('list', {}).catch(() => ({ spaces: [...a.spaces.values()].map((x) => ({ space: x.id, epoch: 1, head: x.seq, sealed: null })) as never[] }))).spaces)
    await until(() => Object.values(a.space(old).state.channels).filter((c) => c.agents).length === 1, 'a room for agents')
  } finally { await w.close() }
})
