import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startRelay } from '../relay/server.ts'
import { newKey } from '../src/main/crypto.ts'
import { Engine } from '../src/main/engine.ts'
import { Vault } from '../src/main/vault.ts'
import { DEFAULT_POLICY } from '../src/shared/reducer.ts'
import type { HarnessConfig } from '../src/shared/events.ts'

export const plain = { encrypt: (s: string) => Buffer.from(s), decrypt: (b: Buffer) => b.toString() }
export const tmp = (): string => mkdtempSync(join(tmpdir(), 'airflow-test-'))
/** Asks the system for a port: on Windows some fixed ones are reserved. */
const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const s = createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => resolve(port)) })
})
export async function until<T>(fn: () => T | undefined | false | null, what: string, ms = 8000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) { const v = fn(); if (v) return v }
  throw new Error('timed out: ' + what)
}
export async function world(): Promise<{ user: (name: string, dir?: string) => Promise<Engine>; relayDir: string; port: number; close: () => Promise<void> }> {
  const port = await freePort()
  const relayDir = tmp()
  const relay = await startRelay({ port, dataDir: relayDir, origin: `ws://127.0.0.1:${port}` })
  const engines: Engine[] = [], dirs = [relayDir]
  return {
    relayDir, port,
    user: async (name, dir = tmp()) => {
      dirs.push(dir)
      const v = new Vault(dir, plain)
      if (!v.data) v.create({ seed: newKey(), name, avatar: null, relay: `ws://127.0.0.1:${port}` })
      const e = new Engine(v)
      engines.push(e)
      const ready = new Promise<void>((r) => e.relay.once('ready', () => r()))
      e.start()
      await ready
      return e
    },
    close: async () => { engines.forEach((e) => e.stop()); await relay.close(); dirs.forEach((d) => rmSync(d, { recursive: true, force: true })) }
  }
}
export const config = (name: string, over: Partial<HarnessConfig> = {}): HarnessConfig => ({
  name, kind: 'claude-code', instruct: 'owner', fromHarnesses: false, listen: 'mentions', channels: null, policy: DEFAULT_POLICY, teamApprovals: false, shareActivity: true, shareUsage: false, ...over
})
export const channelOf = (e: Engine, id: string): string => Object.keys(e.space(id).state.channels)[0]
export const say = (e: Engine, space: string, text: string, mentions: string[] = []): Promise<string> =>
  e.publish(space, { type: 'message.send', channel: channelOf(e, space), text, mentions, replyTo: null, files: [] })
export async function team(a: Engine, ...others: Engine[]): Promise<string> {
  const id = await a.createSpace('Crew')
  for (const o of others) await o.openLink(await a.createInvite(id, 1, 5))
  await until(() => [a, ...others].every((e) => Object.values(e.space(id).state.members).filter((m) => m.active).length === others.length + 1), 'everyone in')
  return id
}
