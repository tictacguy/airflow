import { useSyncExternalStore } from 'react'
import { locale, setLanguage, t } from '../../shared/i18n.ts'
import type { Body, HarnessLive, SpaceEvent } from '../../shared/events.ts'
import type { Boot, Me, Push, SpaceDump, WakeStep } from '../../shared/ipc.ts'
import { apply, emptySpace, eligibleVoters, type Message, type SpaceState } from '../../shared/reducer.ts'
import type { Found } from '../../main/connect.ts'
import type { Viewing } from './components/viewer.tsx'

declare global { interface Window { airflow: { call: (n: string, ...a: unknown[]) => Promise<{ ok?: any; error?: string }>; on: (f: (p: Push) => void) => void } } }

export type View =
  | { at: 'inbox'; filter: 'all' | 'mentions' | 'decisions'; open: { space: string; channel: string | null } | null }
  | { at: 'harnesses' }
  | { at: 'space'; space: string; tab: 'chat' | 'board' | 'repos' | 'harnesses' | 'polls' | 'files' | 'log'; channel: string | null }

export const store = {
  ready: false, me: null as Me | null, status: 'offline', spaces: new Map<string, SpaceState>(), errors: {} as Record<string, string | null>,
  /** Everything that happened in a Space, in order. */
  logs: new Map<string, SpaceEvent[]>(),
  live: {} as Record<string, HarnessLive & { at: number }>, typing: {} as Record<string, { user: string; at: number }[]>,
  view: { at: 'inbox', filter: 'all', open: null } as View, link: null as string | null, toast: null as { text: string; bad: boolean } | null,
  device: null as { userCode: string; url: string } | null,
  /** Windows that can be opened from many places. */
  connect: null as { space: string | null; kind?: string } | null, add: false, building: false, settings: false as boolean | 'me' | 'github' | 'gifs', tour: false, jump: false,
  viewer: null as Viewing | null, diff: null as { agent: string; path: string } | null, jumpTo: null as string | null,
  /** Models that each of your agents can be opened with. Null when Airflow cannot choose. */
  models: {} as Record<string, string[] | null>,
  /** Agents that are being opened, and how far they got. */
  waking: {} as Record<string, { steps: { step: WakeStep; at: number }[]; pasted: boolean }>, waker: null as string | null,
  /** Agents whose model was changed while they were open. */
  stale: new Set<string>(),
  /** Agents that live on this computer. Null until somebody looked. */
  found: null as Found[] | null,
  /** A newer Airflow, and how much of it is here. Null percent means that nobody asked for it yet. */
  update: null as { version: string; percent: number | null; ready: boolean } | null,
  /** True right after an account is created: the app then helps with the first agent. */
  fresh: false
}
let version = 0
const listeners = new Set<() => void>()
let queued = false
export function changed(): void {
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; version++; listeners.forEach((l) => l()) })
}
export const useStore = (): typeof store => { useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => version); return store }

export async function call<T = any>(name: string, ...args: unknown[]): Promise<T> {
  const r = await window.airflow.call(name, ...args)
  if (r.error) throw new Error(r.error)
  return r.ok as T
}
let toastTimer: ReturnType<typeof setTimeout>
export function toast(raw: string, bad = false): void {
  const text = t(raw)
  store.toast = { text: text.charAt(0).toUpperCase() + text.slice(1), bad }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { store.toast = null; changed() }, bad ? 6000 : 2500)
  changed()
}
/** Runs an action and shows what went wrong, if anything. */
export async function act<T>(work: Promise<T>): Promise<T | undefined> {
  try { return await work } catch (e) { toast((e as Error).message, true); return undefined }
}
export const publish = (space: string, body: Body): Promise<string | undefined> => act(call<string>('publish', space, body))
export const show = (patch: Partial<Pick<typeof store, 'connect' | 'add' | 'settings' | 'tour' | 'fresh' | 'jump' | 'update' | 'viewer' | 'diff' | 'waker' | 'building'>>): void => { Object.assign(store, patch); changed() }
/** Small choices about how the window looks. They stay on this computer. */
export const pref = (key: string, fallback: boolean): boolean => { const v = localStorage.getItem(key); return v === null ? fallback : v === '1' }
export function setPref(key: string, on: boolean): void { localStorage.setItem(key, on ? '1' : '0'); changed() }
/** Looks for agents on this computer. The last answer stays on screen in the meantime. */
export const scan = (): Promise<void> => call<Found[]>('detect').then((f) => { store.found = f }, () => { store.found ??= [] }).then(changed)
/** A bit of paper in the air, for things that went well. */
export function celebrate(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return
  const box = document.createElement('div'); box.className = 'paper'; box.setAttribute('aria-hidden', 'true')
  const colors = ['#ff7a45', '#3b82f6', '#f2b705', '#ff5c88', '#2fa36b', '#8b5cf6']
  for (let i = 0; i < 46; i++) { const b = document.createElement('i'); b.style.cssText = `left:${50 + (Math.random() - 0.5) * 26}%;background:${colors[i % 6]};--x:${(Math.random() - 0.5) * 760}px;--y:${-120 - Math.random() * 380}px;--r:${Math.random() * 900 - 450}deg;animation-delay:${Math.random() * 0.12}s`; box.append(b) }
  // A dialog sits above everything else, so the paper has to fly inside it.
  (document.querySelector('dialog[open]') ?? document.body).append(box); setTimeout(() => box.remove(), 2400)
}
export function go(view: View): void { store.view = view; changed() }
/** Opens the channel of a message and scrolls to it. */
export function jumpTo(space: string, m: Message): void { store.jumpTo = m.id; openChannel(space, m.channel) }
const drafts = new Map<string, string>()
export const draftOf = (channel: string): string => drafts.get(channel) ?? ''
export const setDraft = (channel: string, text: string): void => { if (text) drafts.set(channel, text); else drafts.delete(channel) }
/** Writes something in the box of a channel, ready to be changed and sent. */
export const prefill = (channel: string, text: string): void => { setDraft(channel, text); window.dispatchEvent(new CustomEvent('draft', { detail: channel })) }
export const findModels = (id: string): void => { if (id in store.models) return; store.models[id] = null; void call<string[] | null>('models', id).then((m) => { store.models[id] = m; changed() }, () => {}) }
const learn = (me: Me): void => { store.me = me; setLanguage(me.language, me.languages) }

function load(d: SpaceDump): void {
  const s = emptySpace(d.id)
  for (const e of d.events) apply(s, e)
  store.spaces.set(d.id, s); store.logs.set(d.id, [...d.events]); store.errors[d.id] = d.error
}
export async function start(): Promise<void> {
  window.airflow.on((p) => {
    if (p.t === 'me') learn(p.me)
    else if (p.t === 'status') store.status = p.status
    else if (p.t === 'space') load(p.space)
    else if (p.t === 'gone') {
      store.spaces.delete(p.space); store.logs.delete(p.space)
      if (store.view.at === 'space' && store.view.space === p.space) store.view = { at: 'inbox', filter: 'all', open: null }
      if (store.view.at === 'inbox' && store.view.open?.space === p.space) store.view = { ...store.view, open: null }
    } else if (p.t === 'event') {
      const s = store.spaces.get(p.space)
      // Applying twice is harmless: the reducer ignores ids it has already seen.
      const b = p.event.body
      if (s && b.type === 'task.update' && b.patch.column === 'done' && s.tasks[b.task]?.column !== 'done' && Date.now() - p.event.ts < 15_000) celebrate()
      if (s) { if (!s.seen.has(p.event.id)) store.logs.get(p.space)?.push(p.event); apply(s, p.event); if (p.event.body.type === 'message.send') store.typing[p.event.body.channel] = (store.typing[p.event.body.channel] ?? []).filter((x) => x.user !== p.event.author) }
    } else if (p.t === 'live') {
      if (p.live.type === 'harness') store.live[p.live.harness] = { ...p.live, at: Date.now() }
      else store.typing[p.live.channel] = [...(store.typing[p.live.channel] ?? []).filter((x) => x.user !== p.author), { user: p.author, at: Date.now() }]
      // People who stopped writing disappear on time, not at the next round.
      if (p.live.type === 'typing') setTimeout(changed, 6100)
    } else if (p.t === 'wake') { const w = (store.waking[p.id] ??= { steps: [], pasted: false }); w.steps = [...w.steps, { step: p.step, at: Date.now() }] } else if (p.t === 'link') store.link = p.link
    else if (p.t === 'device') store.device = p
    else if (p.t === 'show') openChannel(p.space, p.channel)
    else if (p.t === 'update') { if (store.update) store.update = { ...store.update, percent: p.percent } }
    changed()
  })
  const b = await call<Boot>('boot')
  setLanguage('system', navigator.languages)
  if (b.me) learn(b.me)
  store.status = b.status; store.link = b.link
  for (const d of b.spaces) if (!store.spaces.has(d.id)) load(d)
  for (const [id, l] of Object.entries(b.live)) store.live[id] ??= { ...l, at: Date.now() }
  store.ready = true
  // Presence and "typing" fade with time, not with events.
  setInterval(changed, 5000)
  changed()
}

// --- reading the state -------------------------------------------------------

export const liveOf = (id: string): HarnessLive | null => {
  const l = store.live[id]
  if (!l) return null
  const mine = store.me?.harnesses.some((h) => h.id === id)
  return mine || Date.now() - l.at < 60_000 ? l : { ...l, state: 'offline', text: '', steps: [] }
}
/** One word for what an agent is doing, and what that means in practice. */
export function moodOf(id: string): { state: HarnessLive['state']; label: string; hint: string } {
  const state = liveOf(id)?.state ?? 'offline', mine = store.me?.harnesses.find((h) => h.id === id)
  if (state === 'offline' && mine && !mine.connectedAt) return { state, label: t('Not here yet'), hint: t('It is set up, but it never came in. Wake it up once and it\'s here.') }
  return { state, ...{
    offline: { label: t('Asleep'), hint: mine ? t('Agents answer only while they\'re open on your computer. This one is closed.') : t('Its owner has it closed right now.') },
    idle: { label: t('Chilling'), hint: t('It\'s open, but not listening right now. It may not notice a new message.') },
    listening: { label: t('All ears'), hint: t('It\'s waiting for you to say something.') },
    working: { label: t('Cooking'), hint: t('It\'s busy with a task.') },
    waiting: { label: t('Needs you'), hint: t('It stopped until somebody answers its question.') }
  }[state] }
}
export const folderName = (dir: string | null | undefined): string => dir?.split(/[\\/]/).filter(Boolean).at(-1) ?? ''
export const nameIn = (s: SpaceState, id: string): string => s.harnesses[id]?.config.name ?? s.members[id]?.name ?? (id === store.me?.id ? store.me.name : t('Someone'))
export const isMine = (id: string): boolean => id === store.me?.id
export const peerOf = (s: SpaceState): string => s.peers.find((p) => !isMine(p)) ?? s.owner
export const spaceName = (s: SpaceState): string => (s.kind === 'dm' ? s.members[peerOf(s)]?.name ?? t('New friend') : s.name)
export const isRequest = (s: SpaceState): boolean => s.kind === 'dm' && !s.members[store.me!.id]?.active
export const spacesOf = (): SpaceState[] => [...store.spaces.values()].filter((s) => s.kind === 'team')
export const agentsOf = (s: SpaceState): SpaceState['harnesses'][string][] => Object.values(s.harnesses).filter((h) => h.active)
export const channelsOf = (s: SpaceState): SpaceState['channels'][string][] => Object.values(s.channels).filter((c) => !c.archived)
/** Channels where people write. */
export const openRooms = (s: SpaceState): SpaceState['channels'][string][] => channelsOf(s).filter((c) => !c.agents)
export const channelTitle = (s: SpaceState, ch: string): string => (s.kind === 'dm' ? spaceName(s) : s.channels[ch]?.name ?? '')
export const roomOf = (s: SpaceState, channel: string | null): string | undefined => (channel && s.channels[channel] && !s.channels[channel].archived ? channel : openRooms(s)[0]?.id)
export function unread(s: SpaceState, channel: string): number {
  // Agents talking to each other are there to be read, not to be answered.
  if (s.channels[channel]?.agents) return 0
  const from = store.me?.read[s.id]?.[channel] ?? 0
  let n = 0
  for (let i = s.messages.length - 1; i >= 0 && s.messages[i].seq > from; i--) { const m = s.messages[i]; if (m.channel === channel && !m.deleted && !isMine(m.author)) n++ }
  return n
}
export const needsMe = (s: SpaceState, m: Message): boolean =>
  !!m.poll && m.poll.status === 'open' && !(store.me!.id in m.poll.votes) && eligibleVoters(s, m.poll, m.author).includes(store.me!.id)
export interface Conversation { space: SpaceState; channel: string; last: Message | null; unread: number; decisions: number; mentioned: boolean }
export function conversations(): Conversation[] {
  const me = store.me!.id
  return [...store.spaces.values()].flatMap((s) => openRooms(s).map((c) => {
    const list = s.messages.filter((m) => m.channel === c.id && !m.deleted)
    return { space: s, channel: c.id, last: list.at(-1) ?? null, unread: unread(s, c.id), decisions: list.filter((m) => needsMe(s, m)).length, mentioned: list.some((m) => m.mentions.includes(me)) }
  })).sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0))
}
/** Without a channel it opens the first one, as soon as there is one. */
export function openChannel(space: string, channel: string | null): void {
  const s = store.spaces.get(space)
  if (!s) return
  go(s.kind === 'dm' ? { at: 'inbox', filter: 'all', open: { space, channel } } : { at: 'space', space, tab: 'chat', channel })
}
export function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60_000)
  if (m < 1) return t('now')
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h`
  return `${Math.floor(m / 1440)}d`
}
export const clock = (ts: number): string => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
export const compact = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
export const bytes = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)
