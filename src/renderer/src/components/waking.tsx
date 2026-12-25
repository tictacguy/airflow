// Opening an agent takes a while, and people should see what is going on. Every line here is something that really happened.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import type { WakeStep } from '../../../shared/ipc.ts'
import { kindLabel } from '../../../shared/harnesses.ts'
import { t } from '../../../shared/i18n.ts'
import { call, celebrate, changed, moodOf, openChannel, show, spacesOf, useStore } from '../store.ts'
import { Puff } from './art.tsx'
import { wake } from './harness.tsx'
import { Button, CopyLine, Dialog, Logo } from './ui.tsx'

const FAR: Record<WakeStep, number> = { line: 8, window: 40, boot: 56, hello: 80, in: 100, closed: 56, quiet: 80 }
/** Said while nothing new happens. They are jokes, and they look like it. */
const QUIPS = ['Five more minutes, it says', 'Looking for its slippers', 'Coffee is on', 'Stretching a bit', 'It hit snooze once. Classic', 'Combing its pixels']

export function Waking({ id }: { id: string }): ReactNode {
  const { me, waking } = useStore()
  const h = me!.harnesses.find((x) => x.id === id), w = waking[id]
  const [tick, setTick] = useState(0), [line, setLine] = useState<string | null>(null)
  const last = w?.steps.at(-1), step = last?.step, over = step === 'in' || step === 'closed' || step === 'quiet'
  useEffect(() => { if (over) return; const i = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(i) }, [over])
  useEffect(() => { if (step === 'in') celebrate(); if (step === 'closed' || step === 'quiet') void call<string | null>('startLine', id).then(setLine, () => {}) }, [step])
  if (!h || !w) return null
  const label = kindLabel(h.kind) === 'Harness' ? h.name : kindLabel(h.kind), name = h.name
  const say: Record<WakeStep, string> = {
    line: t('The line between us went dead while Airflow was closed. Pulling a new one'), window: t('Opening its window behind this one'), boot: t('{name} is getting out of bed', { name }),
    hello: t('Knock knock. It found our door'), in: t('{name} is in, and it\'s all ears', { name }), closed: t('It opened and closed again'), quiet: t('Two minutes, and still not a word')
  }
  const began = w.steps[0]?.at ?? Date.now(), since = last ? Math.floor((Date.now() - last.at) / 1000) : 0
  const bad = step === 'closed' || step === 'quiet'
  return (
    <div className={`waking at-${step ?? 'start'}`} aria-live="polite">
      <div className="dawn" aria-hidden><i className="sun" /><i className="hill" /><span className="stars"><i /><i /><i /><i /></span>
        <svg viewBox="0 0 112 80" width="120"><Puff mood={step === 'in' ? 'happy' : bad ? 'wow' : step === 'hello' || step === 'boot' ? 'wink' : 'sleepy'} className={step === 'in' ? 'hop' : 'bob'} /></svg>
        {!over && step !== 'hello' && <svg className="zs" viewBox="0 0 60 50" width="54"><g className="zzz" fill="currentColor" fontSize="17" fontWeight="700"><text x="4" y="44">z</text><text x="20" y="30">z</text><text x="38" y="14">z</text></g></svg>}
        <span className="sleeper"><Logo kind={h.kind} size={58} /></span></div>
      <div className="way" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={step ? FAR[step] : 2} aria-label={t('Waking up {name}', { name })}><b style={{ width: `${step ? FAR[step] : 2}%` }} /></div>
      <ul className="checklist">{w.steps.map((x, i) => {
        const now = i === w.steps.length - 1, state = x.step === 'in' ? 'done' : x.step === 'closed' || x.step === 'quiet' ? 'bad' : now ? 'busy' : 'done'
        return <li key={x.step + x.at} className={state}><i>{state === 'done' ? <Check size={13} strokeWidth={3} /> : state === 'bad' ? <X size={13} strokeWidth={3} /> : <span className="loading" />}</i><span>{say[x.step]}{x.step === 'line' && now && <small>{t('{name} looks for new lines once a minute, so this can take that long', { name: label })}</small>}</span><time>{Math.max(0, Math.round((x.at - began) / 1000))}s</time></li>
      })}</ul>
      {w.pasted && !over && <p className="alert">{t('Its hello message is copied. Paste it in its window and hit Enter.')}</p>}
      {!over && <p className="quip" key={Math.floor(tick / 6)}>{since > 4 ? t(QUIPS[Math.floor(tick / 6) % QUIPS.length]) : ''}</p>}
      {bad && <div className="alert"><p>{step === 'closed' ? t('Start it yourself once with this line: the terminal usually says what is bothering it.') : t('Look at its window. If it asks to trust the folder or to allow Airflow, say yes. I keep listening in the meantime.')}</p>{line && <CopyLine text={line} />}</div>}
    </div>
  )
}
/** The same thing in a window of its own. Closing it does not stop anything. */
export function WakeWindow({ id }: { id: string }): ReactNode {
  const { me, waking, view } = useStore()
  const h = me!.harnesses.find((x) => x.id === id), step = waking[id]?.steps.at(-1)?.step, close = (): void => show({ waker: null })
  useEffect(() => { if (!h) close() }, [!!h])
  if (!h) return null
  const bad = step === 'closed' || step === 'quiet', home = spacesOf().find((s) => s.harnesses[id]?.active)
  return (
    <Dialog title={step === 'in' ? t('Good morning, {name}!', { name: h.name }) : bad ? t('{name} overslept', { name: h.name }) : t('Waking up {name}', { name: h.name })} onClose={close} foot={<>
      <span className="grow" />{bad && moodOf(id).state === 'offline' && <Button run={() => { delete waking[id]; changed(); return wake(id, h.kind) }}>{t('Try again')}</Button>}
      {step === 'in' && home && view.at !== 'space' ? <><button className="button" onClick={close}>{t('Done')}</button><button className="button primary" onClick={() => { close(); openChannel(home.id, null) }}>{t('Take me to the chat')}</button></> : <button className={`button ${step === 'in' ? 'primary' : ''}`} onClick={close}>{step === 'in' ? t('Let\'s go') : t('Go on without me')}</button>}</>}>
      <Waking id={id} /></Dialog>
  )
}
