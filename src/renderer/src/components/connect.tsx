// Plugging an agent in: pick it, say what it may do, and let the app do the wiring.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, Check, ChevronDown, ChevronLeft, ExternalLink, FolderOpen, FolderPlus, Leaf, Lock, RotateCw, Search, ShieldCheck, X, Zap } from 'lucide-react'
import { CAPABILITIES, type Capability, type HarnessConfig, type Policy, type Verdict } from '../../../shared/events.ts'
import { DEFAULT_POLICY, inChannel, type SpaceState } from '../../../shared/reducer.ts'
import { enforces, HARNESS_KINDS, kindLabel, type SetupStep } from '../../../shared/harnesses.ts'
import type { Found } from '../../../main/connect.ts'
import { t } from '../../../shared/i18n.ts'
import { act, agentsOf, call, celebrate, channelsOf, folderName, moodOf, openChannel, openRooms, publish, scan, store, spacesOf, useStore } from '../store.ts'
import { Scene } from './art.tsx'
import { WakeButton } from './harness.tsx'
import { Waking } from './waking.tsx'
import { Button, Choice, CodeBox, CopyLine, Dialog, Dot, Empty, Face, Field, Logo, Switch } from './ui.tsx'

const CAPABILITY_TEXT: Record<Capability, [string, string]> = {
  edit: ['Touch files', 'Create and change them'], shell: ['Run commands', 'Anything in the terminal'], network: ['Go online', 'Downloads, installs, web pages'],
  git: ['Mess with git history', 'Commit, merge, switch branch'], push: ['Push to GitHub', 'Push, pull requests, releases'],
  destructive: ['Do scary stuff', 'Delete, reset, force push, sudo'], deploy: ['Ship it', 'Publish packages, reach servers']
}
const ORDER: Verdict[] = ['allow', 'ask', 'deny']
const all = (v: Verdict): Policy => Object.fromEntries(CAPABILITIES.map((k) => [k, v])) as Policy
const VIBES = [
  ['chill', 'Chill', 'Does its thing, asks before pushing, deleting or shipping', <Leaf size={18} />, DEFAULT_POLICY],
  ['careful', 'Careful', 'Checks with you before anything that leaves a mark', <ShieldCheck size={18} />, all('ask')],
  ['locked', 'Look, don\'t touch', 'Can read and chat. Everything else is off', <Lock size={18} />, all('deny')]
] as const

export function PolicyEditor({ value, floor, onChange, disabled }: { value: Policy; floor?: Policy; onChange: (v: Policy) => void; disabled?: boolean }): ReactNode {
  return (
    <div className="policy">{CAPABILITIES.map((k) => {
      const required = floor && ORDER.indexOf(floor[k]) > ORDER.indexOf(value[k]) ? floor[k] : null
      return <div key={k}><span>{t(CAPABILITY_TEXT[k][0])}<small>{required ? required === 'ask' ? t('House rule here: ask first') : t('House rule here: nope') : t(CAPABILITY_TEXT[k][1])}</small></span>
        <Choice label={t(CAPABILITY_TEXT[k][0])} disabled={disabled} value={value[k]} options={[['allow', t('Go for it')], ['ask', t('Ask first')], ['deny', t('Nope')]]} onChange={(v) => onChange({ ...value, [k]: v })} /></div>
    })}</div>
  )
}
export const configFrom = (s: SpaceState, name: string, kind: string): HarnessConfig => {
  let free = name
  for (let n = 2; agentsOf(s).some((h) => h.config.name.toLowerCase() === free.toLowerCase()); n++) free = `${name}-${n}`
  return { name: free, kind, instruct: 'owner', fromHarnesses: false, listen: 'mentions', channels: null, policy: DEFAULT_POLICY, teamApprovals: false, shareActivity: true, shareUsage: false }
}
const nickname = (k: string): string => kindLabel(k).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^claude-code$/, 'claude')
type FormProps = { s: SpaceState; value: HarnessConfig; onChange: (c: HarnessConfig) => void }
/** The choices everybody has to make. */
function Basics({ s, value: c, onChange }: FormProps): ReactNode {
  return (
    <>
      <Field label={t('What do we call it?')} hint={t('Type @{name} in the chat and it shows up', { name: c.name })}><input value={c.name} maxLength={32} onChange={(e) => onChange({ ...c, name: e.target.value.replace(/\s/g, '-') })} /></Field>
      <div className="ask"><h3>{t('Who can boss it around?')}</h3><Choice label={t('Who can boss it around?')} value={c.instruct} options={[['owner', t('Just me')], ['admins', t('Admins')], ['moderators', t('Moderators')], ['members', t('Everybody')]]} onChange={(instruct) => onChange({ ...c, instruct })} /></div>
      {c.instruct !== 'owner' && <p className="alert">{t('Heads up: it runs on your computer. Anyone who can boss it around can use your files and accounts, within the limits below.')}</p>}
      <h3>{t('How much freedom does it get?')}</h3>
      <div className="vibes" role="radiogroup" aria-label={t('How much freedom does it get?')}>{VIBES.map(([k, title, text, icon, policy]) => <button type="button" key={k} role="radio" aria-checked={CAPABILITIES.every((x) => c.policy[x] === policy[x])} onClick={() => onChange({ ...c, policy })}>{icon}<b>{t(title)}</b><small>{t(text)}</small></button>)}</div>
      <p className="muted">{enforces(c.kind) ? t('Claude Code checks with Airflow before every move, so these limits actually hold.') : t('{name} gets told about these limits, but Airflow can\'t physically stop it. Keep its own permission prompts on.', { name: kindLabel(c.kind) === 'Harness' ? c.name : kindLabel(c.kind) })}{Object.values(s.settings.harness.policy).some((v) => v !== 'allow') && t(' The stricter rule between yours and the Space\'s wins.')}</p>
    </>
  )
}
function Details({ s, value: c, onChange }: FormProps): ReactNode {
  const rooms = channelsOf(s)
  return (
    <>
      <h3>{t('One by one')}</h3>
      <PolicyEditor value={c.policy} floor={s.settings.harness.policy} onChange={(policy) => onChange({ ...c, policy })} />
      <h3>{t('Manners')}</h3>
      <Switch on={c.fromHarnesses} onChange={(fromHarnesses) => onChange({ ...c, fromHarnesses })} label={t('Other agents can call it')} hint={t('They can hand it work anywhere. Off, other agents reach it only in the agents-only channels, as a colleague and not as a boss.')} />
      <Switch on={c.listen === 'all'} onChange={(v) => onChange({ ...c, listen: v ? 'all' : 'mentions' })} label={t('Jump in without being called')} hint={t('It reads every message from the people who can boss it around and answers when it has something to say. Off, it waits for its @name.')} />
      <Switch on={c.teamApprovals} onChange={(teamApprovals) => onChange({ ...c, teamApprovals })} label={t('The others can say yes for me')} hint={s.settings.approvals.voters === 'harness-owner' ? t('When it asks permission, others can approve it too. In this Space each owner decides for their own agents, so nothing changes for now.') : t('When it asks permission, the Space votes and you don\'t have to be there. Off, only you can approve.')} />
      <h3>{t('Where it hangs out')}</h3>
      <Switch on={c.channels === null} onChange={(v) => onChange({ ...c, channels: v ? null : rooms.map((r) => r.id) })} label={t('All channels')} hint={c.channels ? t('It only sees the channels you tick here.') : t('It can read and write in every channel, new ones included.')} />
      {c.channels && <div className="checks">{rooms.map((r) => <label key={r.id}><input type="checkbox" checked={c.channels!.includes(r.id)} onChange={(e) => onChange({ ...c, channels: e.target.checked ? [...c.channels!, r.id] : c.channels!.filter((x) => x !== r.id) })} />{r.agents ? <Bot size={14} /> : '#'}{r.name}</label>)}</div>}
      <h3>{t('What the others see')}</h3>
      <Switch on={c.shareActivity} onChange={(shareActivity) => onChange({ ...c, shareActivity })} label={t('What it\'s up to')} hint={t('Status, branch and names of the files it changed. Never what\'s inside them.')} />
      <Switch on={c.shareUsage} onChange={(shareUsage) => onChange({ ...c, shareUsage })} label={t('Its usage and limits')} hint={t('How much of your plan is left, the model and the tokens it used. Handy if you share the work.')} />
    </>
  )
}
const Fold = ({ label, children }: { label: string; children: ReactNode }): ReactNode => {
  const [open, setOpen] = useState(false)
  return <><button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={15} />{label}</button>{open && children}</>
}

/** Puts an agent that is already plugged in to work in a Space, or changes its rules there. */
export function Attach({ s, id, onClose }: { s: SpaceState; id: string; onClose: () => void }): ReactNode {
  const local = store.me!.harnesses.find((h) => h.id === id)!
  const there = s.harnesses[id]?.active ? s.harnesses[id] : null
  const [c, setC] = useState(there?.config ?? configFrom(s, local.name, local.kind))
  return (
    <Dialog size="steps" title={<span className="titled"><Logo kind={local.kind} size={24} />{there ? t('{name} in {space}', { name: c.name, space: s.name }) : t('Bring {name} to {space}', { name: local.name, space: s.name })}</span>} onClose={onClose} foot={<>{there && <Button kind="danger" run={() => call('publish', s.id, { type: 'harness.remove', harness: id }).then(onClose)}>{t('Kick it out of this Space')}</Button>}<span className="grow" /><Button kind="primary" run={() => call('attach', s.id, id, c).then(onClose)}>{there ? t('Save') : t('Bring it in')}</Button></>}>
      <Basics s={s} value={c} onChange={setC} /><Details s={s} value={c} onChange={setC} />
    </Dialog>
  )
}

/** The same thing by hand, one card per step. */
export function Guide({ id, strict }: { id: string; strict?: boolean }): ReactNode {
  const [steps, setSteps] = useState<SetupStep[]>([])
  useEffect(() => { void act(call<SetupStep[]>('guide', id)).then((r) => { if (r) setSteps(r) }) }, [id, strict])
  return (
    <><ol className="steps">{steps.map((x, i) => <li key={i}><i>{i + 1}</i><div><b>{t(x.title)}</b>{x.note && <p>{t(x.note)}</p>}{x.text && (x.text.includes('\n') ? <CodeBox text={x.text} limit={9} /> : <CopyLine text={x.text} />)}{x.link && <a className="link" href={x.link} target="_blank" rel="noreferrer">{t('Show me where it is')}<ExternalLink size={12} /></a>}</div></li>)}</ol>
      <p className="muted">{t('There\'s a private key in there. Whoever has it on this computer can talk as this agent, so don\'t share it.')}</p></>
  )
}
const LINES = [
  'sound check! Reply in one line with the silliest thing you can think of. No tools, no work, just vibes 🦆', 'quick test! In one line, what would you be if you were a pizza topping? No tools, no work 🍕',
  'knock knock! Answer in one line, as if you were a very sleepy pirate. No tools, no work 🏴‍☠️', 'are you there? Say hi in one line, but make it dramatic. No tools, no work 🎭'
]
/** Sends one silly message and waits for a real answer: the only proof that both sides hear each other. Both messages are then removed. */
export function SoundCheck({ s, id, onPass }: { s: SpaceState; id: string; onPass?: () => void }): ReactNode {
  const { me } = useStore()
  const h = s.harnesses[id], name = h.config.name
  const [line] = useState(() => t(LINES[Math.floor(Math.random() * LINES.length)]))
  const [sent, setSent] = useState<string | null>(null), [answer, setAnswer] = useState<string | null>(null), [late, setLate] = useState(false)
  const began = useRef(false), trash = useRef<string[]>([])
  const clean = (): void => { for (const m of trash.current.splice(0)) if (!store.spaces.get(s.id)?.index.get(m)?.deleted) void call('publish', s.id, { type: 'message.delete', target: m }).catch(() => {}) }
  const ask = async (): Promise<void> => {
    setLate(false)
    const room = openRooms(s).find((c) => inChannel(h, c.id))
    const m = room && await publish(s.id, { type: 'message.send', channel: room.id, text: `@${name} ${line}`, replyTo: null, mentions: [id], files: [] })
    if (m) { trash.current.push(m); setSent(m) } else setLate(true)
  }
  useEffect(() => { if (!began.current) { began.current = true; void ask() } }, [])
  useEffect(() => { if (!sent || answer !== null || late) return; const i = setTimeout(() => { clean(); setLate(true) }, 120_000); return () => clearTimeout(i) }, [sent, answer, late])
  useEffect(() => () => clean(), [])
  const from = sent ? s.index.get(sent)?.seq ?? Infinity : Infinity
  const reply = answer === null ? s.messages.findLast((m) => m.author === id && m.seq > from && !m.deleted && !m.poll) : undefined
  useEffect(() => { if (reply) { setAnswer(reply.text || t('Sent a file')); trash.current.push(reply.id); clean(); celebrate(); onPass?.() } }, [reply?.id])
  return (
    <div className="soundcheck" aria-live="polite">
      <div className="say me"><span>{line}</span><Face id={me!.id} avatar={me!.avatar} size={30} /></div>
      <div className="say"><Logo kind={h.config.kind} size={30} />{answer !== null ? <span>{answer.slice(0, 400)}</span> : late ? <span className="quiet">…</span> : <span className="thinking" aria-label={t('{name} is thinking', { name })}><i /><i /><i /></span>}</div>
      {answer !== null ? <p className="verdict"><Check size={15} strokeWidth={3} />{t('You two can hear each other. I took this chat out of the channel, so it stays tidy.')}</p>
        : late ? <div className="alert"><b>{t('No answer in two minutes')}</b><p>{moodOf(id).state === 'offline' ? t('{name} went to sleep. Wake it up, then try again.', { name }) : t('{name} is connected but it isn\'t listening. Look at its window: it may be waiting for a yes, or out of juice. Sending it the hello message again usually helps.', { name })}</p><div className="row"><button className="button" onClick={() => void ask()}><RotateCw size={14} />{t('Try again')}</button><WakeButton id={id} kind={h.config.kind} /></div></div>
          : <p className="muted center">{t('Real message, real answer. It can take a few seconds.')}</p>}
    </div>
  )
}

type Line = { text: string; state: 'busy' | 'done' | 'bad' }
/** The wiring itself, shown while it happens: set up, wake up, test. */
function Wiring({ s, id, kind, name, found, passed, onPass }: { s: SpaceState; id: string; kind: string; name: string; found: Found | undefined; passed: boolean; onPass: () => void }): ReactNode {
  const { me, waking } = useStore()
  const local = me!.harnesses.find((h) => h.id === id)
  const [lines, setLines] = useState<Line[]>([{ text: t('Giving {name} its own key', { name }), state: 'done' }])
  const [line, setLine] = useState<string | null>(null)
  const [manual, setManual] = useState(!found?.auto), [ready, setReady] = useState(false), [slow, setSlow] = useState(false), [met, setMet] = useState(false)
  const label = kindLabel(kind) === 'Harness' ? name : kindLabel(kind)
  const awake = !!local?.connectedAt && moodOf(id).state !== 'offline'
  // Once it came in, the test stays on screen even if the agent leaves again.
  useEffect(() => { if (awake) setMet(true) }, [awake])
  const run = async (): Promise<void> => {
    setManual(false); setReady(false)
    setLines((l) => [...l.filter((x) => x.state === 'done'), { text: t('Setting up {name}', { name: label }), state: 'busy' }])
    try {
      const done = await call<string[]>('connect', id)
      // One line at a time, so that people can read what was changed on their computer.
      for (let i = 0; i < done.length; i++) { await new Promise((r) => setTimeout(r, 380)); setLines((l) => [...l.filter((x) => x.state !== 'busy'), { text: t(done[i]), state: 'done' }, ...(i < done.length - 1 ? [{ text: t('Almost there'), state: 'busy' as const }] : [])]) }
      setReady(true)
      setLine(await call<string | null>('startLine', id).catch(() => null))
    } catch (e) { setLines((l) => [...l.filter((x) => x.state !== 'busy'), { text: t((e as Error).message), state: 'bad' }]); setManual(true) }
  }
  const began = useRef(false)
  useEffect(() => { if (found?.auto && !began.current) { began.current = true; void run() } }, [])
  useEffect(() => { if (!ready || met) return; const i = setTimeout(() => setSlow(true), 60_000); return () => clearTimeout(i) }, [ready, met])
  if (met) return <div className="wiring"><h3 className="big center">{passed ? t('Loud and clear!') : t('{name} is here. Let\'s see if you two get along', { name })}</h3><SoundCheck s={s} id={id} onPass={onPass} /></div>
  return (
    <div className="wiring">
      {found?.auto && !manual && !waking[id] && <Scene name="plug" width={190} />}
      {found?.auto ? <ul className="checklist">{[...lines, ...(ready && !waking[id] ? [{ text: t('Waiting for {name} to show up', { name }), state: 'busy' as const }] : [])].map((l, i) => <li key={l.text + i} className={l.state}><i>{l.state === 'done' ? <Check size={13} strokeWidth={3} /> : l.state === 'bad' ? <X size={13} strokeWidth={3} /> : <span className="loading" />}</i><span>{l.text}</span></li>)}</ul>
        : <p className="lead">{t('{name} keeps its settings to itself, so this one needs two minutes of your time. Copy, paste, done. I\'ll test it as soon as it shows up.', { name: label })}</p>}
      {ready && !found?.starts && <div className="launch"><Logo kind={kind} size={44} /><div><b>{t('Your turn')}</b><p>{t('Open {name} (restart it if it\'s already open) and send it this message.', { name: label })}</p></div><WakeButton id={id} kind={kind} main /></div>}
      {ready && waking[id] && <Waking id={id} />}
      {ready && found?.starts && !slow && !waking[id] && <div className="launch tall"><header><Logo kind={kind} size={44} /><div><b>{t('All set. Now open {name}', { name: label })}</b><p>{t('I won\'t open windows on my own. Want me to? It starts behind this one, so you stay here.')}</p></div><WakeButton id={id} kind={kind} main inline /></header>{line && <><p className="muted">{t('Or paste this in the terminal you like best:')}</p><CopyLine text={line} /></>}</div>}
      {ready && found?.starts && slow && !waking[id] && <div className="launch"><Logo kind={kind} size={44} /><div><b>{t('Taking a while?')}</b><p>{t('Look at its terminal. If it asks to trust the folder or to allow Airflow, say yes. No terminal in sight? Open it again.')}</p></div><WakeButton id={id} kind={kind} inline /></div>}
      {manual && found?.auto && <p className="lead">{t('No worries, you can do it by hand.')}{' '}<button className="link" onClick={() => void run()}><RotateCw size={12} />{t('Or let me try again')}</button></p>}
      {manual && <Guide id={id} />}
    </div>
  )
}

export function Connect({ s: given, kind: first, onClose }: { s: SpaceState | null; kind?: string; onClose: () => void }): ReactNode {
  const { me, spaces, status, found } = useStore()
  const teams = spacesOf()
  const [picked, setPicked] = useState(given?.id ?? null)
  const s = spaces.get(picked ?? '') ?? teams.find((x) => x.owner === me!.id) ?? teams[0] ?? null
  const [kind, setKind] = useState<string | null>(null), [search, setSearch] = useState('')
  const [dir, setDir] = useState<string | null>(null), [c, setC] = useState<HarnessConfig | null>(null), [id, setId] = useState<string | null>(null), [attach, setAttach] = useState<string | null>(null)
  const [family, setFamily] = useState<string | null>(null), [passed, setPassed] = useState(false)
  useEffect(() => { void scan() }, [])
  const own = (k: string) => me!.harnesses.filter((h) => h.kind === k)
  const start = (k: string, name?: string): void => { setFamily(null); setDir(null); setKind(k); setC(configFrom(s!, name ?? nickname(k), k)) }
  const choose = (k: string, name?: string): void => {
    if (!s) return
    if (k !== 'custom' && own(k).length) setFamily(k); else start(k, name)
  }
  useEffect(() => { if (first && s && found && !kind && !id && !family) choose(first) }, [first, !!s, !!found])
  if (attach && s) return <Attach s={s} id={attach} onClose={onClose} />
  const mine = found?.find((f) => f.kind === kind), needsFolder = mine?.folder === 'must' || kind === 'claude-code'
  const step = id ? 2 : kind ? 1 : 0, label = kind || family ? kindLabel((kind ?? family)!) : ''
  const title = <span className="titled">{(kind ?? family) && <Logo kind={(kind ?? family)!} size={24} />}{family ? t('Your {name} crew', { name: label }) : id ? passed ? t('{name} is in the house!', { name: c!.name }) : t('Plugging in {name}', { name: c!.name }) : kind ? t('Meet {name}', { name: c!.name || t('your agent') }) : t('Plug in an agent')}<span className="stepper" aria-label={t('Step {n} of 3', { n: step + 1 })}>{[0, 1, 2].map((n) => <i key={n} className={n <= step ? 'on' : ''} />)}</span></span>
  if (!s) return <Dialog size="steps" title={title} onClose={onClose}><Empty art={<Scene name={status === 'online' ? 'sky' : 'oops'} />} title={status === 'online' ? t('Getting your Hangar ready') : t('We need the internet for this bit')}><p>{status === 'online' ? t('One second, your place is almost done.') : t('Your Hangar gets created as soon as you\'re back online.')}</p></Empty></Dialog>
  if (id) {
    const here = !!me!.harnesses.find((h) => h.id === id)?.connectedAt
    return <Dialog size="steps" title={title} onClose={onClose} foot={<><span className="wait"><Dot state={passed ? 'done' : 'pending'} />{passed ? t('Connected and tested') : here ? t('Testing the line') : t('Waiting for {name} to show up', { name: c!.name })}</span><span className="grow" /><button className={`button ${passed ? 'primary' : ''}`} onClick={() => { onClose(); if (passed) openChannel(s.id, null) }}>{passed ? t('Take me to the chat') : t('I\'ll finish later')}</button></>}><Wiring s={s} id={id} kind={kind!} name={c!.name} found={mine} passed={passed} onPass={() => setPassed(true)} /></Dialog>
  }
  if (family) {
    const single = found?.find((f) => f.kind === family)?.folder === 'no'
    return (
      <Dialog size="steps" title={title} onClose={onClose} foot={<button className="button quiet" onClick={() => { setFamily(null); if (first) onClose() }}><ChevronLeft size={15} />{t('Back')}</button>}>
        <p className="lead">{single ? t('{name} keeps one set of settings for the whole computer, so there can be only one of it. You can bring the same one to every Space.', { name: label }) : t('Each one works in its own folder, with its own name and rules. They can all sit in the same chat.')}</p>
        <div className="people">{own(family).map((h) => { const on = s.harnesses[h.id]?.active; return <div key={h.id}><Logo kind={h.kind} size={34} /><span>{h.name}<small title={h.dir ?? undefined}>{h.dir ? t('Works in {folder}', { folder: folderName(h.dir) }) : t('No folder of its own')}</small></span>{on ? <span className="muted here">{t('Already in {space}', { space: s.name })}</span> : <button className="button" onClick={() => setAttach(h.id)}>{t('Bring it to {space}', { space: s.name })}</button>}</div> })}</div>
        {!single && <button className="nudge tall" onClick={() => start(family)}><FolderPlus size={18} />{t('Add another one for a different folder')}</button>}
      </Dialog>
    )
  }
  if (kind && c) return (
    <Dialog size="steps" title={title} onClose={onClose} foot={<><button className="button quiet" onClick={() => setKind(null)}><ChevronLeft size={15} />{t('Back')}</button><span className="grow" />{needsFolder && !dir && <span className="muted">{t('Pick a folder first')}</span>}<Button kind="primary" disabled={!c.name.trim() || (needsFolder && !dir)} run={async () => {
      const made = await call<string>('createHarness', c.name, kind, dir)
      try { await call('attach', s.id, made, c) } catch (e) { await call('deleteHarness', made); throw e }
      setId(made)
    }}>{mine?.auto ? <><Zap size={14} />{mine.starts ? t('Plug it in and test it') : t('Plug it in')}</> : t('Next')}</Button></>}>
      {!given && teams.length > 1 && <Field label={t('Which Space?')}><select value={s.id} onChange={(e) => { setPicked(e.target.value); setC(configFrom(spaces.get(e.target.value)!, c.name, kind)) }}>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      <Field label={t('Which project does it work on?')} hint={needsFolder ? t('It gets connected in this folder only. For another project, just add another one.') : mine?.folder === 'can' ? t('Pick one and this {name} belongs to that project, so you can have one per folder. Skip it and it\'s the same {name} everywhere.', { name: label }) : t('Optional. Airflow peeks at git in there to show live changes, and never writes in it.')}><button type="button" className={`folder ${dir ? 'set' : ''}`} title={dir ?? undefined} onClick={() => void act(call<string | null>('pickFolder')).then((d) => { if (!d) return; setDir(d); if (c.name === configFrom(s, nickname(kind), kind).name && own(kind).length) setC(configFrom(s, `${nickname(kind)}-${folderName(d).replace(/[^\p{L}\p{N}]+/gu, '-')}`.slice(0, 28), kind)) })}><FolderOpen size={17} /><span>{dir ?? t('Choose a folder')}</span>{dir && <em>{t('Change')}</em>}</button></Field>
      <Basics s={s} value={c} onChange={setC} />
      <Fold label={t('I want to fine-tune everything')}><Details s={s} value={c} onChange={setC} /></Fold>
    </Dialog>
  )
  const shown = HARNESS_KINDS.filter((k) => k.label.toLowerCase().includes(search.trim().toLowerCase()))
  const isFound = (k: string): boolean => !!found?.some((f) => f.kind === k)
  const spotted = shown.filter((k) => isFound(k.kind)), rest = shown.filter((k) => !isFound(k.kind))
  const tile = (k: (typeof shown)[0]): ReactNode => <button key={k.kind} onClick={() => choose(k.kind)}><Logo kind={k.kind} size={40} /><span>{k.label}</span></button>
  const others = me!.harnesses.filter((h) => !s.harnesses[h.id]?.active && h.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <Dialog size="steps" title={title} onClose={onClose}>
      <label className="searchbox big"><Search size={16} /><input autoFocus placeholder={t('Which agent do you use?')} aria-label={t('Search agents')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      {others.length > 0 && <><h3>{t('Already with you, not in {space} yet', { space: s.name })}</h3><div className="spotted">{others.map((h) => <button key={h.id} onClick={() => setAttach(h.id)}><Logo kind={h.kind} size={40} /><span><b>{h.name}</b><small>{t('Bring it here too')}</small></span></button>)}</div></>}
      {found === null ? <p className="muted">{t('Looking around your computer…')}</p> : spotted.length > 0 && <><h3>{t('Spotted on this computer')}</h3><div className="spotted">{spotted.map((k) => <button key={k.kind} onClick={() => choose(k.kind)}><Logo kind={k.kind} size={40} /><span><b>{k.label}</b>{found.find((f) => f.kind === k.kind)!.auto ? <small className="auto"><Zap size={11} />{t('Sets itself up')}</small> : <small>{t('Two minutes, we\'ll guide you')}</small>}</span></button>)}</div></>}
      {rest.some((k) => k.group === 'coding') && <><h3>{t('Coding agents')}</h3><div className="tiles">{rest.filter((k) => k.group === 'coding').map(tile)}</div></>}
      {rest.some((k) => k.group === 'other') && <><h3>{t('Apps and frameworks')}</h3><div className="tiles">{rest.filter((k) => k.group === 'other').map(tile)}</div></>}
      {!shown.length ? <Empty small art={<Scene name="search" width={170} />} title={t('Never met "{q}"', { q: search })}><p>{t('If it speaks MCP or can call a web address, it\'s welcome anyway.')}</p><button className="button primary" onClick={() => choose('custom', search.trim().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 24) || 'agent')}>{t('Plug it in')}</button></Empty>
        : <p className="muted center">{t('Yours isn\'t here?')}{' '}<button className="link" onClick={() => choose('custom', 'my-agent')}>{t('Plug in anything that speaks MCP')}</button></p>}
    </Dialog>
  )
}
