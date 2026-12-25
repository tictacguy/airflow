import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Maximize2, Minimize2, X } from 'lucide-react'
import type { SpaceState } from '../../../shared/reducer.ts'
import type { HarnessLive } from '../../../shared/events.ts'
import { t } from '../../../shared/i18n.ts'
import { act, call, isMine, store, toast } from '../store.ts'

const logos = import.meta.glob<string>('../assets/harness/*.webp', { eager: true, query: '?url', import: 'default' })
export const Logo = ({ kind, size = 28 }: { kind: string; size?: number }): ReactNode => {
  const src = logos[`../assets/harness/${kind}.webp`]
  return <span className="logo" style={{ width: size, height: size, borderRadius: size * 0.28, fontSize: size * 0.42 }}>{src ? <img src={src} alt="" width={size} height={size} decoding="async" draggable={false} /> : <b>{kind.slice(0, 1).toUpperCase()}</b>}</span>
}

export const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', member: 'Member', guest: 'Guest' }
const TINTS = ['#f6c9c9', '#c9dcf6', '#f8dfae', '#cfe8cf', '#dccff3', '#f7cfe3', '#c8e9ea', '#f5d3b8']
/** A small drawn face, always the same for the same key. */
export function Face({ id, avatar, size = 28 }: { id: string; avatar?: string | null; size?: number }): ReactNode {
  const box = { width: size, height: size, borderRadius: size * 0.28 }
  if (avatar) return <img className="face" src={avatar} alt="" style={box} decoding="async" draggable={false} />
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const pick = (n: number, shift: number): number => (h >>> shift) % n
  const hair = [
    'M10 17c-1-9 5-12 10-12s11 3 10 12c-2-4-4-5-6-5-4 1-9 1-14 5Z', 'M9 20C7 8 14 4 21 5s11 6 10 15l-2-6c-5 1-11 0-15-3l-3 3Z',
    'M9 26C6 10 13 4 20 4s14 6 11 22l-3-1V15c-6 0-12-1-15-4l-1 14Z', 'M10 16c0-7 4-10 10-10s10 3 10 10H10Zm-3 0h26v2H7Z', 'M12 13c1-5 4-7 8-7s7 2 8 7c-5-2-11-2-16 0Z'
  ][pick(5, 3)]
  return (
    <svg className="face" viewBox="0 0 40 40" style={{ ...box, background: TINTS[pick(TINTS.length, 0)] }} aria-hidden>
      <path d="M6 41c0-8 6-11 14-11s14 3 14 11Z" fill={['#1f1f1f', '#3b5bdb', '#e8590c', '#f2b705', '#2b8a3e'][pick(5, 12)]} />
      <path d="M17 26h6v6c-2 2-4 2-6 0Z" fill="#fff" stroke="#1f1f1f" strokeWidth="1.3" />
      <ellipse cx="20" cy="19" rx="8.6" ry="10" fill="#fff" stroke="#1f1f1f" strokeWidth="1.3" />
      <path d={hair} fill="#1f1f1f" />
      {pick(3, 7) === 0
        ? <g fill="none" stroke="#1f1f1f" strokeWidth="1.3"><circle cx="16.3" cy="19.5" r="2.8" /><circle cx="23.7" cy="19.5" r="2.8" /><path d="M19.1 19.5h1.8" /></g>
        : <g fill="#1f1f1f"><circle cx="16.6" cy="19.5" r="1.1" /><circle cx="23.4" cy="19.5" r="1.1" /></g>}
      <path d={['M17 24.4q3 2 6 0', 'M17.5 24.8h5', 'M17 24q3 3 6 0Z'][pick(3, 9)]} fill="none" stroke="#1f1f1f" strokeWidth="1.3" strokeLinecap="round" />
      {pick(4, 15) === 0 && <path d="M12.5 22c1 9 14 9 15 0-2 3-13 3-15 0Z" fill="#1f1f1f" />}
    </svg>
  )
}
export function Avatar({ s, id, size = 28 }: { s: SpaceState | null; id: string; size?: number }): ReactNode {
  const h = s?.harnesses[id]
  if (h) return <Logo kind={h.config.kind} size={size} />
  return <Face id={id} avatar={isMine(id) ? store.me!.avatar : s?.members[id]?.avatar} size={size} />
}
export function TeamMark({ name, id, avatar, size = 30 }: { name: string; id: string; avatar?: string | null; size?: number }): ReactNode {
  const box = { width: size, height: size, borderRadius: size * 0.28 }
  if (avatar) return <img className="face" src={avatar} alt="" style={box} decoding="async" draggable={false} />
  let n = 0
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0
  const color = ['#c2410c', '#1c6fc4', '#2b7a3b', '#b3224f', '#6741d9', '#0b7285', '#8a6700'][n % 7]
  return <span className="mark" style={{ ...box, background: color, fontSize: size * 0.42 }}>{[...name.trim()].slice(0, 1).join('').toUpperCase()}</span>
}
export const AppMark = ({ size = 28 }: { size?: number }): ReactNode => (
  <svg className="appmark" viewBox="0 0 115 80" width={size} height={(size * 80) / 115} aria-hidden><path fill="var(--accent)" d="M30 72C15 72 6 63 6 51c0-11 8-19 19-20C28 17 40 8 55 8c16 0 28 10 31 24 13 0 23 8 23 20s-10 20-24 20Z" /><g fill="#fff"><circle cx="43" cy="42" r="4.500" /><circle cx="70" cy="42" r="4.500" /><path stroke="#fff" strokeWidth="2.500" strokeLinejoin="round" d="M49 50q7.500 10 15 0Z" /></g></svg>
)
export const GitHubMark = ({ size = 16 }: { size?: number }): ReactNode => <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden><path fill="currentColor" d="M8 0a8 8 0 0 0-2.500 15.600c.4.1.5-.2.5-.4v-1.500c-2.200.5-2.700-.9-2.700-.9-.4-.9-.9-1.200-.9-1.200-.7-.5.1-.5.1-.5.8.1 1.200.8 1.200.8.7 1.200 1.900.9 2.300.7.1-.5.3-.9.5-1.100-1.800-.2-3.600-.9-3.600-4 0-.9.3-1.600.8-2.100-.1-.2-.4-1 .1-2.100 0 0 .7-.2 2.200.8a7.700 7.700 0 0 1 4 0c1.500-1 2.200-.8 2.200-.8.4 1.100.2 1.900.1 2.100.5.6.8 1.300.8 2.100 0 3.100-1.900 3.700-3.700 3.900.3.300.6.800.6 1.500v2.200c0 .2.100.5.6.4A8 8 0 0 0 8 0Z" /></svg>

export const Dot = ({ state }: { state: HarnessLive['state'] | 'pending' | 'done' }): ReactNode => (
  <svg className={`dot ${state}`} viewBox="0 0 14 14" width="14" height="14" role="img" aria-label={state}>
    {state === 'offline' ? <circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.6 1.9" />
      : state === 'done' ? <><circle cx="7" cy="7" r="6" fill="currentColor" /><path d="m4.4 7.2 1.8 1.8 3.4-3.7" fill="none" stroke="#fff" strokeWidth="1.4" /></>
        : state === 'waiting' || state === 'pending' ? <><circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M7 1.8a5.2 5.2 0 0 1 0 10.4Z" fill="currentColor" /></>
          : state === 'working' ? <><circle cx="7" cy="7" r="3.2" fill="currentColor" /><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.6 1.9" /></>
            : <circle cx="7" cy="7" r="4" fill="currentColor" />}
  </svg>
)

/** `size` fixes the height too, so that a window with tabs or steps stays still while its content changes. */
export function Dialog({ title, onClose, children, size = '', nav, foot }: { title: ReactNode; onClose: () => void; children: ReactNode; size?: '' | 'wide' | 'steps' | 'tabs' | 'view' | 'space'; nav?: ReactNode; foot?: ReactNode }): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={size} aria-label={typeof title === 'string' ? title : undefined} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      {nav && <nav className="tabnav">{nav}</nav>}
      <div className="sheet">
        <header><h2>{title}</h2><button className="icon" aria-label={t('Close')} title={t('Close')} onClick={onClose}><X size={17} /></button></header>
        <div className="body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </dialog>
  )
}
export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: readonly (readonly [T, string, ReactNode])[]; onChange: (v: T) => void }): ReactNode {
  return <div role="tablist" aria-orientation="vertical">{tabs.map(([k, label, icon]) => <button key={k} role="tab" aria-selected={k === value} onClick={() => onChange(k)}>{icon}<span>{t(label)}</span></button>)}</div>
}
export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }): ReactNode => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)
export function Choice<T extends string>({ value, options, onChange, disabled, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean; label: string }): ReactNode {
  return <div className="choice" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button type="button" role="radio" aria-checked={v === value} disabled={disabled} key={v} className={v === value ? 'on ' + v : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
}
export const Switch = ({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }): ReactNode => (
  <label className="switch"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>
)
export function CopyButton({ text, label = t('Copy') }: { text: string; label?: string }): ReactNode {
  const [done, setDone] = useState(false)
  return <button type="button" className="ghost" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>{done ? <Check size={14} /> : <Copy size={14} />}{done ? t('Copied') : label}</button>
}
/** Small button with a pending state, for actions that go through the relay. */
export function Button({ run, children, kind = '', disabled }: { run: () => Promise<unknown>; children: ReactNode; kind?: string; disabled?: boolean }): ReactNode {
  const [busy, setBusy] = useState(false)
  return <button type="button" className={`button ${kind}`} disabled={busy || disabled} onClick={() => { setBusy(true); void act(run()).finally(() => setBusy(false)) }}>{children}</button>
}
/** Code stays on its line and ends with an ellipsis. When something is hidden there is always a way to see all of it. */
export function CodeBox({ text, copy = true, children, limit = 12, open: whole }: { text: string; copy?: boolean; children?: ReactNode; limit?: number; /** Shown in full from the start. */ open?: boolean }): ReactNode {
  const ref = useRef<HTMLPreElement>(null)
  const [open, setOpen] = useState(!!whole), [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current!
    const look = (): void => { if (!open) setCut(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) }
    look()
    const o = new ResizeObserver(look); o.observe(el)
    return () => o.disconnect()
  }, [text, open])
  return (
    <div className={`codebox ${open ? 'open' : ''}`}><pre ref={ref} tabIndex={open ? 0 : undefined} style={open ? undefined : { maxHeight: `${limit * 1.55 + 1.6}em` }}>{children ?? text}</pre>
      {(cut || open || copy) && <div className="codebar">{!whole && (cut || open) && <button type="button" className="ghost" onClick={() => setOpen(!open)}>{open ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{open ? t('Fold it') : t('Show it all')}</button>}{copy && <CopyButton text={text} />}</div>}</div>
  )
}
export const CopyLine = ({ text }: { text: string }): ReactNode => <div className="copyline"><code title={text}>{text}</code><CopyButton text={text} /></div>
export const Empty = ({ title, art, children, small }: { title: string; art?: ReactNode; children?: ReactNode; small?: boolean }): ReactNode => <div className={`empty ${small ? 'small' : ''}`}>{art}<h3>{title}</h3>{children}</div>
export const PicturePick = ({ children, onPick, className = 'button' }: { children: ReactNode; onPick: (a: string) => void; className?: string }): ReactNode => (
  <label className={className}>{children}<input type="file" accept="image/*" className="hide" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pickAvatar(f).then((a) => { if (a) onPick(a) }) }} /></label>
)
export async function pickAvatar(file: File): Promise<string | null> {
  try {
    const img = await createImageBitmap(file)
    const c = document.createElement('canvas'); c.width = c.height = 128
    const side = Math.min(img.width, img.height)
    c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128)
    // A picture travels inside an event, which has a size limit.
    for (const q of [0.88, 0.7, 0.5]) { const u = c.toDataURL('image/jpeg', q); if (u.length < 23_000) return u }
    return null
  } catch { toast('Hmm, I can\'t open that picture. Try another one', true); return null }
}
export { call }
