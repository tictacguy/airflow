// The only file with secrets: identity seed, space keys, harness tokens.
// It is encrypted with a key held by the OS (Keychain on macOS, DPAPI on Windows).
import type { Language } from '../shared/i18n.ts'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Protect { encrypt: (s: string) => Buffer; decrypt: (b: Buffer) => string }
export interface LocalHarness { id: string; seed: string; token: string; name: string; kind: string; dir: string | null; cursors: Record<string, number>; connectedAt: number | null; /** Its configuration was edited by Airflow, which will also clean it up. */ auto?: boolean; strict?: boolean; /** Model to open it with. */ model?: string | null; repo?: string | null }
export interface SpaceKeys { keys: string[]; read: Record<string, number> }
export interface VaultData {
  seed: string; name: string; avatar: string | null; relay: string; port: number; theme: 'system' | 'light' | 'dark'; notifications: boolean
  githubToken: string | null; giphyKey?: string | null; language?: Language; version?: string; spaces: Record<string, SpaceKeys>; harnesses: LocalHarness[]
}
export const DEFAULT_RELAY = 'wss://airflow-net.it'

export class Vault {
  data: VaultData | null = null
  readonly dir: string
  private file: string
  private protect: Protect
  constructor(dir: string, protect: Protect) {
    this.dir = dir
    this.protect = protect
    this.file = join(dir, 'vault.bin')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    // A vault that cannot be decrypted must stop the app: starting empty would overwrite the identity.
    if (existsSync(this.file)) this.data = JSON.parse(protect.decrypt(readFileSync(this.file))) as VaultData
  }
  create(d: Pick<VaultData, 'seed' | 'name' | 'avatar' | 'relay'>): void {
    this.data = { port: 47800, theme: 'system', notifications: true, githubToken: null, spaces: {}, harnesses: [], ...d }
    this.save()
  }
  save(): void {
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, this.protect.encrypt(JSON.stringify(this.data)), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}
