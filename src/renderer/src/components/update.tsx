import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDownToLine, X } from 'lucide-react'
import { act, call, show, store, useStore } from '../store.ts'
import { Puff } from './art.tsx'

const EVERY = 4 * 3_600_000
const look = (): void => { if (!store.update) void call<string | null>('checkUpdate').then((version) => { if (version) show({ update: { version, percent: null, ready: false } }) }, () => {}) }

/** Shows up above your name only when there really is something newer. */
export function UpdateCard(): ReactNode {
  const { update: u, me } = useStore()
  const [hidden, setHidden] = useState('')
  useEffect(() => { look(); const t = setInterval(look, EVERY); return () => clearInterval(t) }, [])
  if (!u || hidden === u.version) return null
  const get = async (): Promise<void> => {
    show({ update: { ...u, percent: 0 } })
    const ok = await act(call('getUpdate').then(() => true))
    show({ update: { version: u.version, percent: null, ready: !!ok } })
  }
  const busy = u.percent !== null
  return (
    <section className="update" aria-label="Update available">
      <svg viewBox="0 0 112 80" width="74" aria-hidden><Puff mood={busy ? 'wow' : 'happy'} className={busy ? 'hop' : 'bob'} /></svg>
      {!busy && <button className="icon small" aria-label="Not now" title="Not now" onClick={() => setHidden(u.version)}><X size={14} /></button>}
      <b>{u.ready ? 'Almost there!' : busy ? 'Grabbing it…' : 'Fresh Airflow just landed'}</b>
      <p>{u.ready ? (me!.platform === 'darwin' ? 'Close Airflow, drag the new one into Applications and open it again.' : 'The installer takes it from here.') : busy ? `${u.percent}% of version ${u.version}` : <>Version {u.version} is ready. <a href="https://github.com/tictacguy/airflow/releases/latest" target="_blank" rel="noreferrer">What's new?</a></>}</p>
      {busy ? <i className="bar" role="progressbar" aria-valuenow={u.percent!} aria-valuemin={0} aria-valuemax={100} aria-label="Download"><b style={{ width: `${u.percent}%` }} /></i>
        : u.ready ? <button className="button primary" onClick={() => void call('quit')}>Close Airflow</button>
          : <button className="button primary" onClick={() => void get()}><ArrowDownToLine size={15} />Update now</button>}
    </section>
  )
}
