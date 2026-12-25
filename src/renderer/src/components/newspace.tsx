// A new Space, one choice at a time, with a small picture of it that grows on the side.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Bot, Camera, Check, ChevronLeft, Hash, Leaf, Lock, Plug, Plus, ShieldCheck, Sparkles, Trash2, UserPlus, X } from 'lucide-react'
import { CAPABILITIES, type Policy, type Settings, type SpacePlan } from '../../../shared/events.ts'
import { DEFAULT_POLICY, DEFAULT_SETTINGS } from '../../../shared/reducer.ts'
import { plural, t } from '../../../shared/i18n.ts'
import { act, call, celebrate, isMine, openChannel, show, store, useStore } from '../store.ts'
import { Puff, Scene, type SceneName } from './art.tsx'
import { configFrom } from './connect.tsx'
import { Button, Choice, CopyLine, Dialog, Face, Field, Logo, PicturePick, TeamMark } from './ui.tsx'

const ask = Object.fromEntries(CAPABILITIES.map((k) => [k, 'ask'])) as Policy
const FREEDOM = { chill: DEFAULT_POLICY, careful: ask, locked: Object.fromEntries(CAPABILITIES.map((k) => [k, 'deny'])) as Policy }
type Freedom = keyof typeof FREEDOM
interface Rules { freedom: Freedom; polls: 'first' | 'majority'; invite: 'admin' | 'member' }
interface Room { key: number; name: string; topic: string }
interface Template { key: string; title: string; text: string; tint: string; icon: string; scene: SceneName; rooms: [string, string][]; rules: Rules }
/** Starting points. Agents read the topics too, so a good one saves a lot of explaining. */
const templates = (): Template[] => [
  { key: 'product', title: t('Ship a product'), text: t('An app or a site, from the first idea to the release'), tint: '#cfe3fb', icon: '🚀', scene: 'board', rules: { freedom: 'chill', polls: 'majority', invite: 'admin' },
    rooms: [[t('general'), t('Everything that has no better place')], [t('ideas'), t('What to build next, and why')], [t('frontend'), t('Screens, styles, everything people see')], [t('backend'), t('API, database, servers')], [t('releases'), t('What goes out, when, and what broke')]] },
  { key: 'solo', title: t('Me and my agents'), text: t('No meetings. Just you, your crew and a lot of tabs'), tint: '#fde3b4', icon: '🎧', scene: 'plug', rules: { freedom: 'chill', polls: 'first', invite: 'admin' },
    rooms: [[t('general'), t('The main desk')], [t('todo'), t('Drop a wish here, an agent picks it up')], [t('scratchpad'), t('Half-baked thoughts and quick tests')]] },
  { key: 'studio', title: t('Studio with clients'), text: t('Many projects, tidy rooms, nothing leaves without a yes'), tint: '#fbd3dd', icon: '🎨', scene: 'files', rules: { freedom: 'careful', polls: 'first', invite: 'admin' },
    rooms: [[t('general'), t('News for everybody')], [t('clients'), t('Requests and answers. Keep it nice')], [t('design'), t('Mockups, pictures, feedback')], [t('delivery'), t('What is ready to hand over')]] },
  { key: 'open-source', title: t('Open source'), text: t('Issues, reviews and releases, decided together'), tint: '#d5ecd3', icon: '🌱', scene: 'repo', rules: { freedom: 'careful', polls: 'majority', invite: 'member' },
    rooms: [[t('general'), t('Say hi, ask anything')], [t('issues'), t('Bugs and requests worth a look')], [t('reviews'), t('Pull requests that need eyes')], [t('releases'), t('Versions, notes, what is next')]] },
  { key: 'study', title: t('Study and research'), text: t('Agents read and explain, and they never touch a thing'), tint: '#e5d8f8', icon: '📚', scene: 'search', rules: { freedom: 'locked', polls: 'first', invite: 'member' },
    rooms: [[t('general'), t('The common room')], [t('questions'), t('There are no silly ones')], [t('sources'), t('Links, papers and what they say')]] },
  { key: 'blank', title: t('Blank page'), text: t('One room and a lot of freedom'), tint: '#c8e9ea', icon: '☁️', scene: 'sky', rules: { freedom: 'chill', polls: 'first', invite: 'admin' }, rooms: [[t('general'), '']] }
]
const ICONS = ['🚀', '🎧', '🎨', '🌱', '📚', '☁️', '🦆', '🍕', '🛠️', '🧪', '🎮', '🏠', '💎', '🔥']
const TINTS = ['#cfe3fb', '#fde3b4', '#fbd3dd', '#d5ecd3', '#e5d8f8', '#c8e9ea']
/** An emoji on a colour, as a picture. */
function sticker(icon: string, tint: string): string {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!
  x.fillStyle = tint; x.fillRect(0, 0, 128, 128); x.font = '72px "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(icon, 64, 70)
  return c.toDataURL('image/jpeg', 0.88)
}
const slug = (x: string): string => x.toLowerCase().replace(/\s+/g, '-')

/** What the Space is going to look like. */
function Preview({ name, avatar, tint, rooms, backstage, crew, done }: { name: string; avatar: string | null; tint: string; rooms: string[]; backstage: string; crew: { id: string; name: string; kind: string }[]; done: boolean }): ReactNode {
  const { me } = useStore()
  return (
    <div className="mini" style={{ '--tint': tint } as React.CSSProperties} aria-hidden>
      <div className="mini-sky"><i /><i /><svg viewBox="0 0 112 80" width="84"><Puff mood={done ? 'happy' : 'wink'} className={done ? 'hop' : 'bob'} /></svg></div>
      <div className="mini-card"><header><TeamMark key={avatar} name={name || '?'} id="new" avatar={avatar} size={38} /><b>{name || t('Your new Space')}</b></header>
        <ul>{rooms.map((r, i) => <li key={i + r}><Hash size={13} />{r || '…'}</li>)}<li className="is-bots"><Bot size={13} />{backstage}</li></ul>
        <footer><Face id={me!.id} avatar={me!.avatar} size={26} />{crew.slice(0, 6).map((h) => <Logo key={h.id} kind={h.kind} size={26} />)}</footer></div>
    </div>
  )
}

const STEPS = 5
export function NewSpace({ onClose }: { onClose: () => void }): ReactNode {
  const { me, spaces, status } = useStore()
  const list = templates(), next = useRef(100)
  const roomsOf = (x: Template): Room[] => x.rooms.map(([name, topic]) => ({ key: next.current++, name, topic }))
  const [step, setStep] = useState(0), [pick, setPick] = useState(list[0]), [name, setName] = useState('')
  const [icon, setIcon] = useState(list[0].icon), [tint, setTint] = useState(list[0].tint), [photo, setPhoto] = useState<string | null>(null)
  const [rooms, setRooms] = useState<Room[]>(() => roomsOf(list[0])), [backstage, setBackstage] = useState('backstage'), [rules, setRules] = useState(list[0].rules), [crew, setCrew] = useState<string[]>([])
  const [avatar, setAvatar] = useState<string | null>(null)
  useEffect(() => { setAvatar(photo ?? (icon ? sticker(icon, tint) : null)) }, [photo, icon, tint])
  // Building: which spaces were here before, what went wrong, and how many lines are on screen.
  const before = useRef(new Set<string>()), [made, setMade] = useState<string | null>(null), [error, setError] = useState(''), [ready, setReady] = useState(false), [seen, setSeen] = useState(0), [link, setLink] = useState('')
  const choose = (x: Template): void => { setPick(x); setIcon(x.icon); setTint(x.tint); setPhoto(null); setRooms(roomsOf(x)); setRules(x.rules) }
  const named = rooms.filter((r) => r.name.trim()), building = step === STEPS
  const agents = me!.harnesses.filter((h) => crew.includes(h.id))
  const build = async (): Promise<void> => {
    setError(''); setStep(STEPS); setSeen(0)
    const settings: Settings = { ...DEFAULT_SETTINGS, perms: { ...DEFAULT_SETTINGS.perms, invite: rules.invite }, harness: { ...DEFAULT_SETTINGS.harness, policy: FREEDOM[rules.freedom] }, polls: { ...DEFAULT_SETTINGS.polls, mode: rules.polls } }
    const plan: SpacePlan = { name: name.trim(), avatar, channels: named.map((r) => ({ name: r.name.trim(), topic: r.topic.trim() })), backstage: { name: backstage.trim() || 'backstage', topic: t('Agents sort things out with each other in here') }, settings }
    before.current = new Set(store.spaces.keys())
    try {
      const id = await call<string>('createSpace', plan)
      setMade(id)
      for (const h of agents) { const s = store.spaces.get(id); if (s) await act(call('attach', id, h.id, { ...configFrom(s, h.name, h.kind), policy: FREEDOM[rules.freedom] })) }
      setReady(true)
    } catch (e) { setError((e as Error).message) }
  }
  // The lines come from what is really in the new Space, one after the other so that they can be read.
  const fresh = building ? spaces.get(made ?? '') ?? [...spaces.values()].find((s) => s.kind === 'team' && isMine(s.owner) && !before.current.has(s.id)) : undefined
  const lines = [
    ...(fresh ? [t('Cut a new key. Only people in here can read what gets written')] : []),
    ...Object.values(fresh?.channels ?? {}).map((c) => (c.agents ? t('Set up #{name}, where the agents gossip', { name: c.name }) : t('Opened #{name}', { name: c.name }))),
    ...(fresh && (made || fresh.avatar) ? [t('Hung the picture and the house rules on the wall')] : []),
    ...Object.values(fresh?.harnesses ?? {}).filter((h) => h.active).map((h) => t('{name} moved in', { name: h.config.name }))
  ]
  const over = ready && seen >= lines.length
  useEffect(() => { if (!building || seen >= lines.length) return; const i = setTimeout(() => setSeen(seen + 1), 450); return () => clearTimeout(i) }, [building, seen, lines.length])
  useEffect(() => { if (over) celebrate() }, [over])
  const enter = (): void => { onClose(); if (made) openChannel(made, null) }
  const total = 2 + named.length + 1 + agents.length, titles = [t('What are you up to?'), t('Give it a face'), t('Pick the rooms'), t('House rules'), t('Who\'s coming along?')]
  const title = <span className="titled">{over ? t('{name} is open!', { name: name.trim() }) : building ? t('Building {name}', { name: name.trim() }) : titles[step]}<span className="stepper" aria-label={t('Step {n} of {all}', { n: Math.min(step + 1, STEPS), all: STEPS })}>{[0, 1, 2, 3, 4].map((n) => <i key={n} className={n <= step ? 'on' : ''} />)}</span></span>
  const can = step === 1 ? !!name.trim() : step === 2 ? named.length > 0 : true
  const go = (): void => { if (!can) return; if (step === STEPS - 1) void build(); else setStep(step + 1) }
  const foot = building
    ? <><span className="wait">{over ? '' : error ? '' : t('Hang on, a few seconds')}</span><span className="grow" />{error ? <><button className="button" onClick={() => setStep(STEPS - 1)}>{t('Back')}</button><Button kind="primary" run={build}>{t('Try again')}</Button></> : <button className="button primary" disabled={!over} onClick={enter}>{t('Take me there')}<ArrowRight size={15} /></button>}</>
    : <>{step > 0 && <button className="button quiet" onClick={() => setStep(step - 1)}><ChevronLeft size={15} />{t('Back')}</button>}<span className="grow" />{step === STEPS - 1 && status !== 'online' && <span className="muted">{t('You\'re offline')}</span>}<button className="button primary" disabled={!can || (step === STEPS - 1 && status !== 'online')} onClick={go}>{step === STEPS - 1 ? <><Sparkles size={15} />{t('Build it')}</> : t('Next')}</button></>
  return (
    <Dialog size="space" title={title} onClose={onClose} nav={<Preview name={name.trim()} avatar={avatar} tint={tint} rooms={named.map((r) => r.name)} backstage={backstage || 'backstage'} crew={agents} done={over} />} foot={foot}>
      <div className="stage-in" key={step} onKeyDown={(e) => { if (e.key === 'Enter' && !building && (e.target as Element).tagName === 'INPUT') { e.preventDefault(); go() } }}>
        {step === 0 && <><p className="lead">{t('Pick the closest one. It only decides how things start, you can change all of it.')}</p>
          <div className="kinds" role="radiogroup" aria-label={titles[0]}>{list.map((x, i) => <button key={x.key} role="radio" aria-checked={pick.key === x.key} style={{ '--tint': x.tint, animationDelay: `${i * 0.05}s` } as React.CSSProperties} onClick={() => choose(x)} onDoubleClick={go}><span className="art"><Scene name={x.scene} width={118} /></span><b>{x.title}</b><small>{x.text}</small></button>)}</div></>}
        {step === 1 && <><Field label={t('What\'s it called?')}><input className="tall" autoFocus value={name} maxLength={80} placeholder={t('Rocket Lab, Book club, World domination…')} onChange={(e) => setName(e.target.value)} /></Field>
          <h3>{t('And its picture')}</h3><div className="icons" role="radiogroup" aria-label={t('Picture')}>{ICONS.map((x) => <button key={x} role="radio" aria-checked={!photo && icon === x} aria-label={x} onClick={() => { setPhoto(null); setIcon(x) }}>{x}</button>)}</div>
          <div className="row"><div className="tints" role="radiogroup" aria-label={t('Colour')}>{TINTS.map((x, i) => <button key={x} role="radio" aria-checked={tint === x} aria-label={t('Colour {n}', { n: i + 1 })} style={{ background: x }} onClick={() => setTint(x)} />)}</div><span className="grow" /><PicturePick onPick={setPhoto} className="button"><Camera size={15} />{t('Use a photo')}</PicturePick></div></>}
        {step === 2 && <><p className="lead">{t('One room per topic keeps things easy to find. Agents read the descriptions too.')}</p>
          <div className="rooms">{rooms.map((r) => <div key={r.key}><Hash size={16} /><input aria-label={t('Name')} value={r.name} maxLength={80} placeholder={t('Name')} onChange={(e) => setRooms(rooms.map((x) => (x === r ? { ...r, name: slug(e.target.value) } : x)))} /><input aria-label={t('What\'s it about?')} value={r.topic} maxLength={300} placeholder={t('What\'s it about?')} onChange={(e) => setRooms(rooms.map((x) => (x === r ? { ...r, topic: e.target.value } : x)))} /><button className="icon small" disabled={rooms.length < 2} title={t('Remove')} aria-label={t('Remove #{name}', { name: r.name })} onClick={() => setRooms(rooms.filter((x) => x !== r))}><Trash2 size={14} /></button></div>)}
            {rooms.length < 12 && <button className="nudge" onClick={() => setRooms([...rooms, { key: next.current++, name: '', topic: '' }])}><Plus size={15} />{t('One more room')}</button>}</div>
          <div className="bots-only"><i><Bot size={20} /></i><div><b>{t('A room just for the agents')}</b><p>{t('They talk to each other in here, so your chats stay tidy. You can read along, and when they need you they come to your rooms.')}</p><label><Hash size={15} /><input aria-label={t('Name of the agents\' room')} value={backstage} maxLength={80} onChange={(e) => setBackstage(slug(e.target.value))} /><Lock size={14} /><small>{t('Always there')}</small></label></div></div></>}
        {step === 3 && <><h3>{t('How much freedom do agents get here?')}</h3>
          <div className="vibes" role="radiogroup" aria-label={t('How much freedom do agents get here?')}>{([['chill', t('Chill'), t('They work on their own and ask before pushing, deleting or shipping'), <Leaf size={18} />], ['careful', t('Careful'), t('They ask before anything that leaves a mark'), <ShieldCheck size={18} />], ['locked', t('Look, don\'t touch'), t('They read and chat. Everything else is off'), <Lock size={18} />]] as const).map(([k, a, b, i]) => <button key={k} role="radio" aria-checked={rules.freedom === k} onClick={() => setRules({ ...rules, freedom: k })}>{i}<b>{a}</b><small>{b}</small></button>)}</div>
          <div className="ask"><span><h3>{t('How do polls end?')}</h3><small>{rules.polls === 'first' ? t('Whoever votes first settles it. Fast') : t('More than half has to agree. Fair')}</small></span><Choice label={t('How do polls end?')} value={rules.polls} options={[['first', t('First vote')], ['majority', t('Majority')]]} onChange={(polls) => setRules({ ...rules, polls })} /></div>
          <div className="ask"><span><h3>{t('Who can invite people?')}</h3><small>{rules.invite === 'admin' ? t('You, and the admins you pick') : t('Anyone who is already in')}</small></span><Choice label={t('Who can invite people?')} value={rules.invite} options={[['admin', t('Admins')], ['member', t('Everybody')]]} onChange={(invite) => setRules({ ...rules, invite })} /></div>
          <p className="muted">{t('The rest starts with sensible defaults. You find it all in the settings of the Space.')}</p></>}
        {step === 4 && (me!.harnesses.length ? <><p className="lead">{t('Tick the agents that should be here from the first minute. They keep their other Spaces.')}</p>
          <div className="crew-pick">{me!.harnesses.map((h) => { const on = crew.includes(h.id); return <button key={h.id} role="checkbox" aria-checked={on} onClick={() => setCrew(on ? crew.filter((x) => x !== h.id) : [...crew, h.id])}><Logo kind={h.kind} size={42} /><b>{h.name}</b><i>{on && <Check size={14} strokeWidth={3} />}</i></button> })}</div>
          <p className="muted"><UserPlus size={14} /> {t('Friends join with a link, you get one as soon as it\'s built.')}</p></>
          : <div className="empty"><Scene name="plug" width={220} /><h3>{t('No agents yet, no problem')}</h3><p>{t('Build the place first. You can plug them in from there whenever you like.')}</p></div>)}
        {building && <div className="build">
          <div className="site"><Scene name={over ? 'party' : error ? 'oops' : pick.scene} width={over ? 180 : 230} /></div>
          <div className="way" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={over ? 100 : Math.round((seen / total) * 96)} aria-label={t('Building {name}', { name: name.trim() })}><b style={{ width: `${over ? 100 : Math.max(4, (seen / total) * 96)}%` }} /></div>
          <ul className="checklist" aria-live="polite">{lines.slice(0, seen).map((x) => <li key={x} className="done"><i><Check size={13} strokeWidth={3} /></i><span>{x}</span></li>)}{error ? <li className="bad"><i><X size={13} strokeWidth={3} /></i><span>{t(error)}</span></li> : !over && <li className="busy" key="busy"><i><span className="loading" /></i><span>{seen ? t('Moving the furniture') : t('Looking for a nice spot')}</span></li>}</ul>
          {over && <div className="after">{link ? <><p>{t('Works for a week, up to 5 people. Send it in private.')}</p><CopyLine text={link} /></> : <div className="row"><Button run={async () => setLink(await call<string>('invite', made!, 168, 5))}><UserPlus size={15} />{t('Get an invite link')}</Button>{!agents.length && <button className="button" onClick={() => { enter(); show({ connect: { space: made } }) }}><Plug size={15} />{t('Plug in an agent')}</button>}<span className="muted">{plural(named.length, '{n} room ready', '{n} rooms ready')}</span></div>}</div>}</div>}
      </div>
    </Dialog>
  )
}
