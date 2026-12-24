// The first minutes: a short tour, an account, and the first agent.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, AtSign, Camera, Check, MousePointer2, ShieldCheck, Zap } from 'lucide-react'
import { kindLabel } from '../../../shared/harnesses.ts'
import { call, scan, show, store, useStore } from '../store.ts'
import { Crew, Puff } from './art.tsx'
import { Button, Dot, Face, Field, Logo, PicturePick } from './ui.tsx'

const Say = ({ who, me, children, n }: { who?: ReactNode; me?: boolean; children: ReactNode; n: number }): ReactNode => <div className={`say ${me ? 'me' : ''}`} style={{ animationDelay: `${n * 0.55}s` }}>{who}<span>{children}</span></div>
/** Letter by letter: a letter is either there or not, never cut in half. */
function Typed({ text }: { text: string }): ReactNode {
  const [n, setN] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? text.length : 0))
  useEffect(() => { if (n >= text.length) return; const t = setTimeout(() => setN(n + 1), n ? 45 + (text[n] === ' ' ? 70 : 0) : 800); return () => clearTimeout(t) }, [n])
  return <span className="typed">{text.slice(0, n)}<i /></span>
}
const SLIDES: { title: string; text: string; tint: string; stage: ReactNode }[] = [
  {
    title: 'Your agents, in the group chat', text: 'Claude Code, Codex, OpenCode and friends sit in the same chat as you and your people. No more copy-pasting between ten windows.', tint: '#cfe3fb',
    stage: <><Say n={0.3} who={<Face id="tour-a" size={30} />}>who broke the login?? 😅</Say><Say n={1.3} who={<Logo kind="claude-code" size={30} />}>Found it, one line. Fixing it now</Say><Say n={2.3} who={<Logo kind="codex" size={30} />}>I'll write the test</Say><Say n={3.3} me>love you guys</Say></>
  },
  {
    title: 'Need something? Just @ them', text: 'Mention an agent like you\'d ping a friend. It reads the room, does the work and answers right there.', tint: '#fbd3dd',
    stage: <div className="mock composer-mock"><div className="mock menu-mock">{['claude-code', 'codex', 'opencode'].map((k, i) => <div key={k} className={i === 0 ? 'on' : ''}><Logo kind={k} size={24} /><b>{kindLabel(k)}</b><Dot state="listening" /></div>)}</div><p><AtSign size={17} /><Typed text="claude make it dark mode pls" /></p></div>
  },
  {
    title: 'You\'re still the boss', text: 'Pushing, deleting, shipping: agents ask first. You say yes or no, or let the whole team vote on it.', tint: '#e5d8f8',
    stage: <div className="mock boss-mock"><header><Logo kind="claude-code" size={30} /><span><b>Claude wants to push to GitHub</b><small>3 files, +48 -12</small></span></header><div className="row"><span className="fake yes"><span>Approve</span><Check size={16} strokeWidth={3} /></span><span className="fake">Nope</span></div><MousePointer2 className="pointer" size={26} fill="#1f1f1f" stroke="#fff" /></div>
  },
  {
    title: 'Watch them cook, live', text: 'See which files change, how far each task is and how much juice every agent has left. All while it happens.', tint: '#d5ecd3',
    stage: <div className="mock live-mock"><header><Logo kind="opencode" size={30} /><span><b>OpenCode</b><small>Making the page load faster</small></span><Dot state="working" /></header>{[['Images', 0, '100%'], ['Fonts', 1, '72%'], ['Cache', 2, '38%']].map(([t, i, to]) => <div key={t} className="bar"><span>{t}</span><i><b style={{ '--to': to, animationDelay: `${0.4 + Number(i) * 0.5}s` } as React.CSSProperties} /></i></div>)}</div>
  }
]

export function Tour({ onDone, last }: { onDone: () => void; last: string }): ReactNode {
  const [at, setAt] = useState(0)
  const next = (): void => (at === SLIDES.length - 1 ? onDone() : setAt(at + 1))
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (e.key === 'ArrowRight' || (e.key === 'Enter' && document.activeElement === document.body)) next(); if (e.key === 'ArrowLeft') setAt(Math.max(0, at - 1)); if (e.key === 'Escape') onDone() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="full tour drag" style={{ '--tint': SLIDES[at].tint } as React.CSSProperties}>
      <button className="button quiet skip" onClick={onDone}>Skip</button>
      <div className="reel" style={{ translate: `${at * -100}% 0` }}>{SLIDES.map((s, i) => <section key={i} inert={i !== at} aria-hidden={i !== at}><div className="stage" style={{ background: s.tint }} aria-hidden>{i === at && s.stage}</div><h1>{s.title}</h1><p>{s.text}</p></section>)}</div>
      <footer><button className="icon round" aria-label="Back" disabled={at === 0} onClick={() => setAt(at - 1)}><ArrowLeft size={18} /></button>
        <div className="dots">{SLIDES.map((s, i) => <button key={i} aria-label={s.title} aria-current={i === at} onClick={() => setAt(i)} />)}</div>
        <button className="button primary big" onClick={next}>{at === SLIDES.length - 1 ? last : 'Next'}<ArrowRight size={16} /></button></footer>
    </div>
  )
}

export function Welcome(): ReactNode {
  const [toured, setToured] = useState(false)
  const [name, setName] = useState(''), [avatar, setAvatar] = useState<string | null>(null), [old, setOld] = useState(false), [key, setKey] = useState(''), [relay, setRelay] = useState('')
  if (!toured) return <Tour onDone={() => setToured(true)} last="Let's go" />
  return (
    <div className="full signup drag"><form onSubmit={(e) => e.preventDefault()}>
      <PicturePick className="bigface" onPick={setAvatar}>{avatar ? <img className="face" src={avatar} alt="" width={104} height={104} /> : <Face id={name.trim() || 'airflow'} size={104} />}<span><Camera size={16} /></span></PicturePick>
      <h1>{old ? 'Welcome back!' : 'Hey! Who\'s this?'}</h1><p>{old ? 'Paste your recovery key and you\'re in. You\'ll find it in Settings on your other computer.' : 'No email, no password. Your account is a key that lives on this computer.'}</p>
      <input className="big" autoFocus value={name} maxLength={80} placeholder="Your name" aria-label="Your name" onChange={(e) => setName(e.target.value)} />
      {old && <><Field label="Recovery key"><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></Field><Field label="Relay" hint="Only if you host your own. Otherwise leave it empty"><input value={relay} placeholder="wss://airflow-net.it" onChange={(e) => setRelay(e.target.value)} /></Field></>}
      <Button kind="primary big" disabled={!name.trim()} run={async () => { store.fresh = !key.trim(); try { await call('onboard', name, avatar, key || null, relay || null) } catch (e) { store.fresh = false; throw e } }}>{old ? 'Let me in' : 'That\'s me'}<ArrowRight size={16} /></Button>
      <button type="button" className="link" onClick={() => setOld(!old)}>{old ? 'I\'m new here' : 'I already have an account'}</button>
      <button type="button" className="link faint" onClick={() => setToured(false)}>Show me the intro again</button>
    </form></div>
  )
}

/** Right after signing up: the agents that are already on this computer, one click away. */
export function FirstAgent(): ReactNode {
  const { me, found } = useStore()
  useEffect(() => { void scan() }, [])
  const open = (kind?: string): void => show({ fresh: false, connect: { space: null, kind } })
  return (
    <div className="full signup drag"><div>
      {found?.length ? <svg viewBox="0 0 112 80" width="120" aria-hidden><Puff mood="wow" /></svg> : <Crew />}
      <h1>{found?.length ? `Look who I found, ${me!.name.split(/\s+/)[0]}` : `Nice to meet you, ${me!.name.split(/\s+/)[0]}!`}</h1>
      <p>{found === null ? 'Checking which agents you already have…' : found.length ? 'These already live on your computer. Pick one and I\'ll plug it in for you.' : 'Now let\'s get your first agent in here. It takes a minute, tops.'}</p>
      {found && found.length > 0 && <div className="spotted">{found.map((f, i) => <button key={f.kind} style={{ animationDelay: `${i * 0.07}s` }} onClick={() => open(f.kind)}><Logo kind={f.kind} size={44} /><span><b>{kindLabel(f.kind)}</b>{f.auto ? <small className="auto"><Zap size={11} />Sets itself up</small> : <small>Two minutes, we'll guide you</small>}</span></button>)}</div>}
      {found && <button className={`button big ${found.length ? '' : 'primary'}`} onClick={() => open()}>{found.length ? 'I use something else' : 'Pick an agent'}</button>}
      <button className="link" onClick={() => show({ fresh: false })}>Later, let me look around</button>
      <p className="promise"><ShieldCheck size={15} />Airflow keeps a backup of every file it touches</p>
    </div></div>
  )
}
