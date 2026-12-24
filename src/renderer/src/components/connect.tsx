// Plugging an agent in: pick it, say what it may do, and let the app do the wiring.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronLeft, ExternalLink, FolderOpen, Leaf, Lock, Play, RotateCw, Search, ShieldCheck, X, Zap } from 'lucide-react'
import { CAPABILITIES, type Capability, type HarnessConfig, type Policy, type Verdict } from '../../../shared/events.ts'
import { DEFAULT_POLICY, type SpaceState } from '../../../shared/reducer.ts'
import { enforces, HARNESS_KINDS, HELLO, kindLabel, type SetupStep } from '../../../shared/harnesses.ts'
import type { Found } from '../../../main/connect.ts'
import { act, agentsOf, call, channelsOf, openChannel, store, teamsOf, toast, useStore } from '../store.ts'
import { Scene } from './art.tsx'
import { Button, Choice, CodeBox, CopyLine, Dialog, Dot, Empty, Field, Logo, Switch } from './ui.tsx'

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
      return <div key={k}><span>{CAPABILITY_TEXT[k][0]}<small>{required ? `House rule here: ${required === 'ask' ? 'ask first' : 'nope'}` : CAPABILITY_TEXT[k][1]}</small></span>
        <Choice label={CAPABILITY_TEXT[k][0]} disabled={disabled} value={value[k]} options={[['allow', 'Go for it'], ['ask', 'Ask first'], ['deny', 'Nope']]} onChange={(v) => onChange({ ...value, [k]: v })} /></div>
    })}</div>
  )
}
const configFrom = (s: SpaceState, name: string, kind: string): HarnessConfig => {
  let free = name
  for (let n = 2; agentsOf(s).some((h) => h.config.name.toLowerCase() === free.toLowerCase()); n++) free = `${name}-${n}`
  return { name: free, kind, instruct: 'owner', fromHarnesses: false, listen: 'mentions', channels: null, policy: DEFAULT_POLICY, teamApprovals: false, shareActivity: true, shareUsage: false }
}
type FormProps = { s: SpaceState; value: HarnessConfig; onChange: (c: HarnessConfig) => void }
/** The choices everybody has to make. */
function Basics({ s, value: c, onChange }: FormProps): ReactNode {
  return (
    <>
      <Field label="What do we call it?" hint={`Type @${c.name} in the chat and it shows up`}><input value={c.name} maxLength={32} onChange={(e) => onChange({ ...c, name: e.target.value.replace(/\s/g, '-') })} /></Field>
      <div className="ask"><h3>Who can boss it around?</h3><Choice label="Who can boss it around?" value={c.instruct} options={[['owner', 'Just me'], ['admins', 'Admins'], ['members', 'Everybody']]} onChange={(instruct) => onChange({ ...c, instruct })} /></div>
      {c.instruct !== 'owner' && <p className="alert">Heads up: it runs on your computer. Anyone who can boss it around can use your files and accounts, within the limits below.</p>}
      <h3>How much freedom does it get?</h3>
      <div className="vibes" role="radiogroup" aria-label="How much freedom does it get?">{VIBES.map(([k, title, text, icon, policy]) => <button type="button" key={k} role="radio" aria-checked={CAPABILITIES.every((x) => c.policy[x] === policy[x])} onClick={() => onChange({ ...c, policy })}>{icon}<b>{title}</b><small>{text}</small></button>)}</div>
      <p className="muted">{enforces(c.kind) ? 'Claude Code checks with Airflow before every move, so these limits actually hold.' : `${kindLabel(c.kind) === 'Harness' ? 'This agent' : kindLabel(c.kind)} gets told about these limits, but Airflow can't physically stop it. Keep its own permission prompts on.`}{Object.values(s.settings.harness.policy).some((v) => v !== 'allow') && ' The stricter rule between yours and the team\'s wins.'}</p>
    </>
  )
}
function Details({ s, value: c, onChange }: FormProps): ReactNode {
  const rooms = channelsOf(s)
  return (
    <>
      <h3>One by one</h3>
      <PolicyEditor value={c.policy} floor={s.settings.harness.policy} onChange={(policy) => onChange({ ...c, policy })} />
      <h3>Manners</h3>
      <Switch on={c.fromHarnesses} onChange={(fromHarnesses) => onChange({ ...c, fromHarnesses })} label="Other agents can call it" hint="Great for hand-offs. Two agents can also keep each other busy forever, so keep an eye on them." />
      <Switch on={c.listen === 'all'} onChange={(v) => onChange({ ...c, listen: v ? 'all' : 'mentions' })} label="Jump in without being called" hint="It hears every message from the people above, unless it's for another agent." />
      <Switch on={c.teamApprovals} onChange={(teamApprovals) => onChange({ ...c, teamApprovals })} label="The team can say yes for me" hint={s.settings.approvals.voters === 'harness-owner' ? 'This team lets each owner decide, so nothing changes for now.' : 'If this is off, only you can approve what it does.'} />
      <h3>Where it hangs out</h3>
      <Switch on={c.channels === null} onChange={(v) => onChange({ ...c, channels: v ? null : rooms.map((r) => r.id) })} label="All channels" />
      {c.channels && <div className="checks">{rooms.map((r) => <label key={r.id}><input type="checkbox" checked={c.channels!.includes(r.id)} onChange={(e) => onChange({ ...c, channels: e.target.checked ? [...c.channels!, r.id] : c.channels!.filter((x) => x !== r.id) })} />#{r.name}</label>)}</div>}
      <h3>What the others see</h3>
      <Switch on={c.shareActivity} onChange={(shareActivity) => onChange({ ...c, shareActivity })} label="What it's up to" hint="Status, branch and names of the files it changed. Never what's inside them." />
      <Switch on={c.shareUsage} onChange={(shareUsage) => onChange({ ...c, shareUsage })} label="Its usage and limits" />
    </>
  )
}
const Fold = ({ label, children }: { label: string; children: ReactNode }): ReactNode => {
  const [open, setOpen] = useState(false)
  return <><button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={15} />{label}</button>{open && children}</>
}

/** Puts an agent that is already plugged in to work in a team, or changes its rules there. */
export function Attach({ s, id, onClose }: { s: SpaceState; id: string; onClose: () => void }): ReactNode {
  const local = store.me!.harnesses.find((h) => h.id === id)!
  const there = s.harnesses[id]?.active ? s.harnesses[id] : null
  const [c, setC] = useState(there?.config ?? configFrom(s, local.name, local.kind))
  return (
    <Dialog size="steps" title={<span className="titled"><Logo kind={local.kind} size={24} />{there ? `${c.name} in ${s.name}` : `Bring ${local.name} to ${s.name}`}</span>} onClose={onClose} foot={<>{there && <Button kind="danger" run={() => call('publish', s.id, { type: 'harness.remove', harness: id }).then(onClose)}>Kick it out of this team</Button>}<span className="grow" /><Button kind="primary" run={() => call('attach', s.id, id, c).then(onClose)}>{there ? 'Save' : 'Bring it in'}</Button></>}>
      <Basics s={s} value={c} onChange={setC} /><Details s={s} value={c} onChange={setC} />
    </Dialog>
  )
}

/** The same thing by hand, one card per step. */
export function Guide({ id, strict }: { id: string; strict?: boolean }): ReactNode {
  const [steps, setSteps] = useState<SetupStep[]>([])
  useEffect(() => { void act(call<SetupStep[]>('guide', id)).then((r) => { if (r) setSteps(r) }) }, [id, strict])
  return (
    <><ol className="steps">{steps.map((x, i) => <li key={i}><i>{i + 1}</i><div><b>{x.title}</b>{x.note && <p>{x.note}</p>}{x.text && (x.text.includes('\n') ? <CodeBox text={x.text} limit={9} /> : <CopyLine text={x.text} />)}{x.link && <a className="link" href={x.link} target="_blank" rel="noreferrer">Show me where it is<ExternalLink size={12} /></a>}</div></li>)}</ol>
      <p className="muted">There's a private key in there. Whoever has it on this computer can talk as this agent, so don't share it.</p></>
  )
}
export function StartButton({ id, kind, main }: { id: string; kind: string; main?: boolean }): ReactNode {
  return <Button kind={main ? 'primary' : ''} run={async () => { if (await call<boolean>('startHarness', id)) toast('Hello message copied. Paste it in there and hit Enter') }}><Play size={14} />Start {kindLabel(kind)}</Button>
}

type Line = { text: string; state: 'busy' | 'done' | 'bad' }
/** The wiring itself, shown while it happens. */
function Wiring({ id, kind, name, found, retry }: { id: string; kind: string; name: string; found: Found | undefined; retry: boolean }): ReactNode {
  const { me } = useStore()
  const local = me!.harnesses.find((h) => h.id === id)
  const online = !!local?.connectedAt
  const [lines, setLines] = useState<Line[]>([{ text: `Giving ${name} its own key`, state: 'done' }])
  const [manual, setManual] = useState(!found?.auto), [ready, setReady] = useState(false)
  const label = kindLabel(kind) === 'Harness' ? name : kindLabel(kind)
  const run = async (): Promise<void> => {
    setManual(false); setReady(false)
    setLines((l) => [...l.filter((x) => x.state === 'done'), { text: `Setting up ${label}`, state: 'busy' }])
    try {
      const done = await call<string[]>('connect', id)
      // One line at a time, so that people can read what was changed on their computer.
      for (let i = 0; i < done.length; i++) { await new Promise((r) => setTimeout(r, 380)); setLines((l) => [...l.filter((x) => x.state !== 'busy'), { text: done[i], state: 'done' }, ...(i < done.length - 1 ? [{ text: 'Almost there', state: 'busy' as const }] : [])]) }
      setReady(true)
    } catch (e) { setLines((l) => [...l.filter((x) => x.state !== 'busy'), { text: (e as Error).message, state: 'bad' }]); setManual(true) }
  }
  const began = useRef(false)
  useEffect(() => { if (found?.auto && !began.current) { began.current = true; void run() } }, [])
  if (online) return <Empty art={<Scene name="party" width={270} />} title={`${name} is in the house!`}><p>Go say hi. Type <b>@{name}</b> in the chat and give it something to do.</p></Empty>
  return (
    <div className="wiring">
      {found?.auto && !manual && <Scene name="plug" width={210} />}
      {found?.auto ? <ul className="checklist">{lines.map((l, i) => <li key={l.text + i} className={l.state}><i>{l.state === 'done' ? <Check size={13} strokeWidth={3} /> : l.state === 'bad' ? <X size={13} strokeWidth={3} /> : <span className="loading" />}</i><span>{l.text}</span></li>)}</ul>
        : <p className="lead">{label} keeps its settings to itself, so this one needs two minutes of your time. Copy, paste, done.</p>}
      {ready && <div className="launch"><Logo kind={kind} size={44} /><div><b>All wired up!</b><p>{found?.starts ? `Now wake it up. It opens in a terminal and joins the chat on its own.` : `Open ${label} (restart it if it's already open) and send it this message.`}</p></div>{found?.starts && <StartButton id={id} kind={kind} main />}</div>}
      {ready && !found?.starts && <CopyLine text={HELLO} />}
      {manual && found?.auto && <p className="lead">No worries, you can do it by hand. {retry && <button className="link" onClick={() => void run()}><RotateCw size={12} />Or let me try again</button>}</p>}
      {manual && <Guide id={id} />}
      {ready && enforces(kind) && <Switch on={!!local?.strict} onChange={(on) => void act(call('strict', id, on))} label="Pause it when Airflow is closed" hint="No Airflow, no permission checks: it stops until you open the app again." />}
    </div>
  )
}

export function Connect({ s: given, kind: first, onClose }: { s: SpaceState | null; kind?: string; onClose: () => void }): ReactNode {
  const { me, spaces, status } = useStore()
  const teams = teamsOf()
  const [picked, setPicked] = useState(given?.id ?? null)
  const s = spaces.get(picked ?? '') ?? teams.find((t) => t.owner === me!.id) ?? teams[0] ?? null
  const [found, setFound] = useState<Found[] | null>(null)
  const [kind, setKind] = useState<string | null>(null), [search, setSearch] = useState('')
  const [dir, setDir] = useState<string | null>(null), [c, setC] = useState<HarnessConfig | null>(null), [id, setId] = useState<string | null>(null), [attach, setAttach] = useState<string | null>(null)
  useEffect(() => { void act(call<Found[]>('detect')).then((r) => setFound(r ?? [])) }, [])
  const choose = (k: string, name?: string): void => {
    if (!s) return
    // Most agents have one place for their settings, so the same one is reused in every team.
    const here = k !== 'claude-code' && k !== 'custom' && me!.harnesses.find((h) => h.kind === k)
    if (here) { if (s.harnesses[here.id]?.active) toast(`${here.name} is already in ${s.name}`); else setAttach(here.id); return }
    setKind(k); setC(configFrom(s, name ?? (kindLabel(k).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^claude-code$/, 'claude')), k))
  }
  useEffect(() => { if (first && s && !kind && !id) choose(first) }, [first, !!s])
  if (attach && s) return <Attach s={s} id={attach} onClose={onClose} />
  const mine = found?.find((f) => f.kind === kind), needsFolder = kind === 'claude-code'
  const step = id ? 2 : kind ? 1 : 0
  const title = <span className="titled">{kind && <Logo kind={kind} size={24} />}{id ? `Plugging in ${c!.name}` : kind ? `Meet ${c!.name || 'your agent'}` : 'Plug in an agent'}<span className="stepper" aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map((n) => <i key={n} className={n <= step ? 'on' : ''} />)}</span></span>
  if (!s) return <Dialog size="steps" title={title} onClose={onClose}><Empty art={<Scene name={status === 'online' ? 'sky' : 'oops'} />} title={status === 'online' ? 'Getting your Hangar ready' : 'We need the internet for this bit'}><p>{status === 'online' ? 'One second, your place is almost done.' : 'Your Hangar gets created as soon as you\'re back online.'}</p></Empty></Dialog>
  if (id) {
    const on = !!me!.harnesses.find((h) => h.id === id)?.connectedAt
    return <Dialog size="steps" title={title} onClose={onClose} foot={<><span className="wait"><Dot state={on ? 'done' : 'pending'} />{on ? 'Connected' : `Waiting for ${c!.name} to say hi`}</span><span className="grow" /><button className={`button ${on ? 'primary' : ''}`} onClick={() => { onClose(); if (on) openChannel(s.id, null) }}>{on ? 'Take me to the chat' : 'I\'ll finish later'}</button></>}><Wiring id={id} kind={kind!} name={c!.name} found={mine} retry /></Dialog>
  }
  if (kind && c) return (
    <Dialog size="steps" title={title} onClose={onClose} foot={<><button className="button quiet" onClick={() => setKind(null)}><ChevronLeft size={15} />Back</button><span className="grow" />{needsFolder && !dir && <span className="muted">Pick a folder first</span>}<Button kind="primary" disabled={!c.name.trim() || (needsFolder && !dir)} run={async () => {
      const made = await call<string>('createHarness', c.name, kind, dir)
      try { await call('attach', s.id, made, c) } catch (e) { await call('deleteHarness', made); throw e }
      setId(made)
    }}>{mine?.auto ? <><Zap size={14} />Plug it in</> : 'Next'}</Button></>}>
      {!given && teams.length > 1 && <Field label="Which team?"><select value={s.id} onChange={(e) => { setPicked(e.target.value); setC(configFrom(spaces.get(e.target.value)!, c.name, kind)) }}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
      <Field label="Which project does it work on?" hint={needsFolder ? 'Claude Code gets connected in this folder only. Your other projects stay as they are.' : 'Optional. Airflow peeks at git in there to show live changes, and never writes in it.'}><button type="button" className={`folder ${dir ? 'set' : ''}`} title={dir ?? undefined} onClick={() => void act(call<string | null>('pickFolder')).then((d) => { if (d) setDir(d) })}><FolderOpen size={17} /><span>{dir ?? 'Choose a folder'}</span>{dir && <em>Change</em>}</button></Field>
      <Basics s={s} value={c} onChange={setC} />
      <Fold label="I want to fine-tune everything"><Details s={s} value={c} onChange={setC} /></Fold>
    </Dialog>
  )
  const shown = HARNESS_KINDS.filter((k) => k.label.toLowerCase().includes(search.trim().toLowerCase()))
  const isFound = (k: string): boolean => !!found?.some((f) => f.kind === k)
  const spotted = shown.filter((k) => isFound(k.kind)), rest = shown.filter((k) => !isFound(k.kind))
  const tile = (k: (typeof shown)[0]): ReactNode => <button key={k.kind} onClick={() => choose(k.kind)}><Logo kind={k.kind} size={40} /><span>{k.label}</span></button>
  const others = me!.harnesses.filter((h) => !s.harnesses[h.id]?.active && h.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <Dialog size="steps" title={title} onClose={onClose}>
      <label className="searchbox big"><Search size={16} /><input autoFocus placeholder="Which agent do you use?" aria-label="Search agents" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      {others.length > 0 && <><h3>Already with you, not in {s.name} yet</h3><div className="spotted">{others.map((h) => <button key={h.id} onClick={() => setAttach(h.id)}><Logo kind={h.kind} size={40} /><span><b>{h.name}</b><small>Bring it here too</small></span></button>)}</div></>}
      {found === null ? <p className="muted">Looking around your computer…</p> : spotted.length > 0 && <><h3>Spotted on this computer</h3><div className="spotted">{spotted.map((k) => <button key={k.kind} onClick={() => choose(k.kind)}><Logo kind={k.kind} size={40} /><span><b>{k.label}</b>{found.find((f) => f.kind === k.kind)!.auto ? <small className="auto"><Zap size={11} />Sets itself up</small> : <small>Two minutes, we'll guide you</small>}</span></button>)}</div></>}
      {rest.some((k) => k.group === 'coding') && <><h3>Coding agents</h3><div className="tiles">{rest.filter((k) => k.group === 'coding').map(tile)}</div></>}
      {rest.some((k) => k.group === 'other') && <><h3>Apps and frameworks</h3><div className="tiles">{rest.filter((k) => k.group === 'other').map(tile)}</div></>}
      {!shown.length ? <Empty small art={<Scene name="search" width={170} />} title={`Never met "${search}"`}><p>If it speaks MCP or can call a web address, it's welcome anyway.</p><button className="button primary" onClick={() => choose('custom', search.trim().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 24) || 'agent')}>Plug it in</button></Empty>
        : <p className="muted center">Yours isn't here? <button className="link" onClick={() => choose('custom', 'my-agent')}>Plug in anything that speaks MCP</button></p>}
    </Dialog>
  )
}
