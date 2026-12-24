// All cryptography, on top of node:crypto. See docs/security.md for the design.
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign as edSign, verify as edVerify, type KeyObject } from 'node:crypto'
import { eventSchema, type SpaceEvent } from '../shared/events.ts'

export const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64url')
export const unb64 = (s: string): Buffer => Buffer.from(s, 'base64url')
export const newId = (): string => b64(randomBytes(16))
export const newKey = (): string => b64(randomBytes(32))
export const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('base64url')
const derive = (secret: Uint8Array, info: string, salt: Uint8Array = Buffer.alloc(0)): Buffer => Buffer.from(hkdfSync('sha256', secret, salt, info, 32))

const PKCS8 = { ed25519: Buffer.from('302e020100300506032b657004220420', 'hex'), x25519: Buffer.from('302e020100300506032b656e04220420', 'hex') }
const SPKI = { ed25519: Buffer.from('302a300506032b6570032100', 'hex'), x25519: Buffer.from('302a300506032b656e032100', 'hex') }
const privateKey = (kind: 'ed25519' | 'x25519', raw: Uint8Array): KeyObject =>
  createPrivateKey({ key: Buffer.concat([PKCS8[kind], raw]), format: 'der', type: 'pkcs8' })
const publicKey = (kind: 'ed25519' | 'x25519', raw: string): KeyObject =>
  createPublicKey({ key: Buffer.concat([SPKI[kind], unb64(raw)]), format: 'der', type: 'spki' })
const rawPublic = (k: KeyObject): string => ((k.type === 'private' ? createPublicKey(k) : k).export({ format: 'jwk' }) as { x: string }).x

export interface Identity { id: string; boxKey: string; sign: (text: string) => string; open: (sealed: string, context: string) => string }

/** An identity is one 32-byte seed. Its id is the Ed25519 public key. */
export function identity(seed: string): Identity {
  const signing = privateKey('ed25519', derive(unb64(seed), 'airflow/sign'))
  const box = privateKey('x25519', derive(unb64(seed), 'airflow/box'))
  const boxKey = rawPublic(box)
  return {
    id: rawPublic(signing),
    boxKey,
    sign: (text) => b64(edSign(null, Buffer.from(text), signing)),
    open: (sealed, context) => {
      const [eph, ct] = sealed.split('.')
      const shared = diffieHellman({ privateKey: box, publicKey: publicKey('x25519', eph) })
      return decrypt(derive(shared, 'airflow/seal', Buffer.concat([unb64(eph), unb64(boxKey)])), ct, context).toString()
    }
  }
}
export function verify(id: string, text: string, sig: string): boolean {
  try { return edVerify(null, Buffer.from(text), publicKey('ed25519', id), unb64(sig)) } catch { return false }
}

export function encrypt(key: Uint8Array, plain: Uint8Array | string, context: string): string { return b64(encryptBytes(key, plain, context)) }
export function encryptBytes(key: Uint8Array, plain: Uint8Array | string, context: string): Buffer {
  const nonce = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, nonce)
  c.setAAD(Buffer.from(context))
  return Buffer.concat([nonce, c.update(plain as Buffer), c.final(), c.getAuthTag()])
}
export function decrypt(key: Uint8Array, data: string | Uint8Array, context: string): Buffer {
  const raw = typeof data === 'string' ? unb64(data) : Buffer.from(data)
  if (raw.length < 28) throw new Error('ciphertext too short')
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
  d.setAAD(Buffer.from(context))
  d.setAuthTag(raw.subarray(-16))
  return Buffer.concat([d.update(raw.subarray(12, -16)), d.final()])
}

/** Encrypts to one person's box key with a throwaway key pair. */
export function seal(boxKey: string, text: string, context: string): string {
  const eph = generateKeyPairSync('x25519')
  const ephPub = rawPublic(eph.publicKey)
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: publicKey('x25519', boxKey) })
  return ephPub + '.' + encrypt(derive(shared, 'airflow/seal', Buffer.concat([unb64(ephPub), unb64(boxKey)])), text, context)
}

// A box key travels with its owner's signature so that the relay cannot swap it.
const boxProof = (id: string, boxKey: string): string => `airflow/box-key/v1|${id}|${boxKey}`
export const signBoxKey = (me: Identity): string => me.sign(boxProof(me.id, me.boxKey))
export const checkBoxKey = (id: string, boxKey: string, sig: string): boolean => verify(id, boxProof(id, boxKey), sig)

const eventContext = (space: string, epoch: number, kind: string): string => `airflow/${kind}/v1|${space}|${epoch}`
type Kind = 'event' | 'live'

/** Sign, then encrypt. The signature covers the space and the key epoch as well as the content. */
export function sealEvent(key: string, author: Identity, space: string, epoch: number, content: unknown, kind: Kind = 'event'): string {
  const text = JSON.stringify(content)
  const ctx = eventContext(space, epoch, kind)
  return encrypt(unb64(key), JSON.stringify({ a: author.id, s: author.sign(`${ctx}|${text}`), b: text }), ctx)
}
export function openSigned(key: string, space: string, epoch: number, data: string, kind: Kind): { author: string; content: unknown } {
  const ctx = eventContext(space, epoch, kind)
  const { a, s, b } = JSON.parse(decrypt(unb64(key), data, ctx).toString()) as { a: string; s: string; b: string }
  if (!verify(a, `${ctx}|${b}`, s)) throw new Error('bad signature')
  return { author: a, content: JSON.parse(b) }
}
export function openEvent(key: string, space: string, epoch: number, seq: number, data: string): SpaceEvent {
  const { author, content } = openSigned(key, space, epoch, data, 'event')
  return { ...eventSchema.parse(content), author, seq, epoch }
}

/** An invite secret yields a key for the relay to check and a key it never sees. */
export function inviteKeys(secret: string): { proof: string; key: Buffer } {
  return { proof: b64(derive(unb64(secret), 'airflow/invite-proof')), key: derive(unb64(secret), 'airflow/invite-key') }
}
export const keyHash = (key: string): string => sha256('airflow/key-hash|' + key)

/** Same number on both screens means nobody replaced a key in between. */
export function safetyNumber(a: string, b: string): string {
  const h = createHash('sha256').update('airflow/safety|' + [a, b].sort().join('|')).digest()
  return Array.from({ length: 6 }, (_, i) => String(h.readUInt32BE(i * 4) % 100000).padStart(5, '0')).join(' ')
}
