import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, X } from 'lucide-react'
import type { SpaceState } from '../../../shared/reducer.ts'
import type { HarnessLive } from '../../../shared/events.ts'
import { act, call, isMine, store, toast } from '../store.ts'

const logos = import.meta.glob<string>('../assets/harness/*.svg', { eager: true, query: '?url', import: 'default' })
export const Logo = ({ kind, size = 28 }: { kind: string; size?: number }): ReactNode => {
  const src = logos[`../assets/harness/${kind}.svg`]
  return <span className="logo" style={{ width: size, height: size, borderRadius: size * 0.28 }}>{src ? <img src={src} alt="" /> : <b>{kind.slice(0, 1).toUpperCase()}</b>}</span>
}

const TINTS = ['#f6c9c9', '#c9dcf6', '#f8dfae', '#cfe8cf', '#dccff3', '#f7cfe3', '#c8e9ea', '#f5d3b8']
/** A small drawn face, always the same for the same key. */
export function Face({ id, avatar, size = 28 }: { id: string; avatar?: string | null; size?: number }): ReactNode {
  const box = { width: size, height: size, borderRadius: size * 0.28 }
  if (avatar) return <img className="face" src={avatar} alt="" style={box} />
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
export function TeamMark({ name, id, size = 30 }: { name: string; id: string; size?: number }): ReactNode {
  let n = 0
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0
  const color = ['#e8590c', '#1c7ed6', '#2b8a3e', '#c2255c', '#6741d9', '#0b7285', '#b08900'][n % 7]
  return <span className="mark" style={{ width: size, height: size, borderRadius: size * 0.28, background: color, fontSize: size * 0.42 }}>{[...name.trim()].slice(0, 1).join('').toUpperCase()}</span>
}
export const AppMark = ({ size = 28 }: { size?: number }): ReactNode => (
  <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden><path fill="currentColor" d="M9 4h14a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7h-8l-6.4 4.6A1 1 0 0 1 7 28.8V25a7 7 0 0 1-5-7v-7a7 7 0 0 1 7-7Z" /><path className="cut" fill="none" strokeWidth="2.6" strokeLinecap="round" d="M8 11.4h10.2a2.2 2.2 0 1 0-2-3M8 16h14.4M8 20.4h7.6" /></svg>
)

export const STATE_LABEL: Record<HarnessLive['state'], string> = { offline: 'Offline', idle: 'Idle', listening: 'Listening', working: 'Working', waiting: 'Waiting' }
export const Dot = ({ state }: { state: HarnessLive['state'] | 'pending' | 'done' }): ReactNode => (
  <svg className={`dot ${state}`} viewBox="0 0 14 14" width="14" height="14" role="img" aria-label={state}>
    {state === 'offline' ? <circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.6 1.9" />
      : state === 'done' ? <><circle cx="7" cy="7" r="6" fill="currentColor" /><path d="m4.4 7.2 1.8 1.8 3.4-3.7" fill="none" stroke="#fff" strokeWidth="1.4" /></>
        : state === 'waiting' || state === 'pending' ? <><circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M7 1.8a5.2 5.2 0 0 1 0 10.4Z" fill="currentColor" /></>
          : state === 'working' ? <><circle cx="7" cy="7" r="3.2" fill="currentColor" /><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.6 1.9" /></>
            : <circle cx="7" cy="7" r="4" fill="currentColor" />}
  </svg>
)

export function Dialog({ title, onClose, children, wide, foot }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="sheet">
        <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><X size={16} /></button></header>
        <div className="body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </dialog>
  )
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
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }): ReactNode {
  const [done, setDone] = useState(false)
  return <button type="button" className="ghost" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>{done ? <Check size={14} /> : <Copy size={14} />}{done ? 'Copied' : label}</button>
}
/** Small button with a pending state, for actions that go through the relay. */
export function Button({ run, children, kind = '', disabled }: { run: () => Promise<unknown>; children: ReactNode; kind?: string; disabled?: boolean }): ReactNode {
  const [busy, setBusy] = useState(false)
  return <button type="button" className={`button ${kind}`} disabled={busy || disabled} onClick={() => { setBusy(true); void act(run()).finally(() => setBusy(false)) }}>{children}</button>
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }): ReactNode => <div className="empty"><h3>{title}</h3>{children}</div>
export async function pickAvatar(file: File): Promise<string | null> {
  try {
    const img = await createImageBitmap(file)
    const c = document.createElement('canvas'); c.width = c.height = 96
    const side = Math.min(img.width, img.height)
    c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96)
    return c.toDataURL('image/jpeg', 0.85)
  } catch { toast('That image cannot be read', true); return null }
}
export { call }
