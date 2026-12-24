// What an agent is doing right now, and what it did before each answer.
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Square } from 'lucide-react'
import type { Change, Step, Work } from '../../../shared/events.ts'
import type { Harness, SpaceState } from '../../../shared/reducer.ts'
import { enforces } from '../../../shared/harnesses.ts'
import { plural, t } from '../../../shared/i18n.ts'
import { act, call, isMine, liveOf, nameIn, show, store } from '../store.ts'
import { Avatar } from './ui.tsx'
import { Sheet, sortOf, viewLocal } from './viewer.tsx'

const VERBS: [string, string][] = [['Running ', 'Running {what}'], ['Editing ', 'Editing {what}'], ['Writing ', 'Writing {what}'], ['Reading ', 'Reading {what}'], ['Searching for ', 'Looking for {what}'], ['Searching ', 'Searching the web for {what}'], ['Delegating: ', 'Handing over: {what}'], ['Using ', 'Using {what}']]
/** Labels travel in English, so that everybody reads them in their own language. */
export const say = (s: Step): string => { const v = s.kind === 'note' && !s.label.startsWith('Using ') ? undefined : VERBS.find(([x]) => s.label.startsWith(x)); return v ? t(v[1], { what: s.label.slice(v[0].length) }) : s.label }
export const took = (ms: number): string => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` }

const page = <path className="ink" d="M9 5h10l6 6v16H9Z" />
const DRAWINGS: Record<Step['kind'] | 'think', ReactNode> = {
  run: <><rect className="ink" x="5" y="7" width="24" height="20" rx="4" /><path className="ink thin" d="m10 14 4 3-4 3" /><path className="ink thin caret" d="M17 21h6" /></>,
  create: <>{page}<path className="ink thin write" d="M13 14h8M13 18h8M13 22h5" /></>,
  edit: <>{page}<path className="ink thin" d="M13 15h6M13 19h4" /><path className="ink thin pen" d="m18 24 8-8 3 3-8 8-4 1Z" /></>,
  read: <>{page}<path className="ink thin" d="M13 14h8M13 18h8M13 22h5" /><path className="ink thin glow" d="M7 9h20" /></>,
  search: <><path className="ink thin" d="M6 9h10M6 14h6M6 19h8M6 24h12" /><g className="look"><circle className="ink" cx="20" cy="15" r="5.5" /><path className="ink" d="m24 19 5 5" /></g></>,
  web: <><circle className="ink" cx="17" cy="17" r="11" /><path className="ink thin turn" d="M17 6c-7 6-7 16 0 22M17 6c7 6 7 16 0 22" /><path className="ink thin" d="M6 17h22" /></>,
  delegate: <><circle className="ink" cx="10" cy="17" r="4" /><circle className="ink" cx="25" cy="9" r="3.5" /><circle className="ink" cx="25" cy="25" r="3.5" /><path className="ink thin flow" d="m14 15 8-4M14 19l8 4" /></>,
  note: <><path className="ink" d="M6 9h22v14H16l-5 5v-5H6Z" /><path className="ink thin write" d="M11 14h12M11 18h8" /></>,
  think: <><path className="ink" d="M8 17h18l-1.500 9.500h-15Z" /><path className="ink" d="M5 17h24" /><path className="ink thin steam" d="M12 12q-2-3 0-6M17 12q2-3 0-6M22 12q-2-3 0-6" /></>
}
const Doing = ({ kind }: { kind: Step['kind'] | 'think' }): ReactNode => <svg className="doing" viewBox="0 0 34 34" width="40" height="40" aria-hidden>{DRAWINGS[kind]}</svg>
function Clock({ since }: { since: number }): ReactNode {
  const [, tick] = useState(0)
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i) }, [])
  return <time>{took(Math.max(0, Date.now() - since))}</time>
}
export const Stop = ({ h }: { h: Harness }): ReactNode => (isMine(h.owner) && enforces(h.config.kind) ? <button className="stop" title={t('Stop this job. It stays in the chat')} onClick={() => void act(call('halt', h.id))}><Square size={10} fill="currentColor" />{t('Stop')}</button> : null)

/** The agent at work, where its answer is going to appear. */
export function AtWork({ s, h }: { s: SpaceState; h: Harness }): ReactNode {
  const l = liveOf(h.id)
  if (!l) return null
  const now = l.steps.at(-1), before = l.steps.slice(-4, -1)
  return (
    <article className="msg bot first at-work" aria-live="polite">
      <div className="who"><Avatar s={s} id={h.id} size={34} /></div>
      <div className="col"><div className="cooking">
        <Doing key={now?.kind ?? 'think'} kind={now?.kind ?? 'think'} />
        <div><header><b className="shimmer">{t('{name} is cooking', { name: h.config.name })}</b><i className="dots" aria-hidden><i /><i /><i /></i><span className="grow" />{l.since && <Clock since={l.since} />}<Stop h={h} /></header>
          <p title={now && say(now)}>{now ? say(now) : l.text || t('Reading what you wrote')}</p>
          {before.length > 0 && <ul>{before.map((x, i) => <li key={i + x.label}>{say(x)}</li>)}</ul>}</div>
      </div></div>
    </article>
  )
}
/** Who is writing, face first. */
export function Typing({ s, who }: { s: SpaceState; who: string[] }): ReactNode {
  return <article className="msg first typing" aria-live="polite"><div className="who-many">{who.slice(0, 3).map((u) => <Avatar key={u} s={s} id={u} size={34} />)}</div><div className="col"><div className="by"><b>{who.map((u) => nameIn(s, u)).join(', ')}</b></div><div className="bubble"><span className="thinking" aria-label={t('{names} is typing', { names: who.map((u) => nameIn(s, u)).join(', ') })}><i /><i /><i /></span></div></div></article>
}

const isNew = (f: Change): boolean => f.status === '??' || f.status.includes('A')
/** A file that an agent touched. Only on its own computer it can be opened. */
export function Touched({ agent, f }: { agent: string; f: Change }): ReactNode {
  const mine = store.me!.harnesses.some((h) => h.id === agent), still = liveOf(agent)?.files.some((x) => x.path === f.path), gone = f.status.includes('D')
  const name = f.path.split('/').at(-1)!
  return (
    <button className="touched" disabled={!mine || gone || (sortOf(name) === 'other' && !still)} title={f.path} onClick={() => (sortOf(name) === 'other' || (sortOf(name) === 'code' && still) || sortOf(name) === 'image' ? show({ diff: { agent, path: f.path } }) : viewLocal(agent, f.path))}>
      <Sheet name={name} size={34} /><span><b>{name}</b><small>{gone ? t('Deleted') : isNew(f) ? t('Created') : t('Edited')}{f.add > 0 && <em className="add"> +{f.add}</em>}{f.del > 0 && <em className="del"> -{f.del}</em>}</small></span></button>
  )
}
/** Under an answer: the files it left behind, and every step on request. */
export function Trace({ agent, w }: { agent: string; w: Work }): ReactNode {
  const [open, setOpen] = useState(false), few = 4
  const count = (...k: Step['kind'][]): number => w.steps.filter((x) => k.includes(x.kind)).length
  const run = count('run'), read = count('read', 'search'), web = count('web'), fresh = w.files.filter(isNew).length, edited = w.files.length - fresh
  const parts = [fresh && plural(fresh, 'made {n} file', 'made {n} files'), edited && plural(edited, 'changed {n} file', 'changed {n} files'), run && plural(run, 'ran {n} command', 'ran {n} commands'), read && plural(read, 'read {n} file', 'read {n} files'), web && plural(web, 'opened {n} page', 'opened {n} pages')].filter((x) => typeof x === 'string').slice(0, 3)
  const text = parts.join(', ') || plural(w.steps.length, '{n} step', '{n} steps')
  return (
    <div className="trace">
      {w.files.length > 0 && <div className="touches">{w.files.slice(0, open ? 50 : few).map((f) => <Touched key={f.path} agent={agent} f={f} />)}{!open && w.files.length > few && <button className="touched more-files" onClick={() => setOpen(true)}>+{w.files.length - few}</button>}</div>}
      {w.steps.length > 0 && <button className="fold small" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={13} />{text.charAt(0).toUpperCase() + text.slice(1)}{w.ms > 1500 && <em>{took(w.ms)}</em>}</button>}
      {open && <ol>{w.steps.map((x, i) => <li key={i}>{say(x)}</li>)}</ol>}
    </div>
  )
}
