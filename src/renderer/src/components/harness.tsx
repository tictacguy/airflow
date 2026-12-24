import { lazy, Suspense, useState, type ReactNode } from 'react'
import { ChevronRight, FolderOpen, GitBranch, PanelRightClose, Plug, Plus, Settings2, Sun } from 'lucide-react'
import type { HarnessLive } from '../../../shared/events.ts'
import { inChannel, type Harness, type SpaceState } from '../../../shared/reducer.ts'
import { enforces, HELLO, kindLabel } from '../../../shared/harnesses.ts'
import { act, agentsOf, call, compact, folderName, isMine, liveOf, moodOf, nameIn, setPref, show, store, teamsOf, toast, useStore } from '../store.ts'
import { Crew, Scene } from './art.tsx'
import { Button, CodeBox, Dialog, Dot, Empty, Logo, Switch } from './ui.tsx'

const Attach = lazy(() => import('./connect.tsx').then((m) => ({ default: m.Attach })))
const Guide = lazy(() => import('./connect.tsx').then((m) => ({ default: m.Guide })))
const SoundCheck = lazy(() => import('./connect.tsx').then((m) => ({ default: m.SoundCheck })))

/** Opens the agent in its own terminal. Those that Airflow cannot open get their first message copied instead. */
export async function wake(id: string, kind: string): Promise<void> {
  const label = kindLabel(kind) === 'Harness' ? 'your agent' : kindLabel(kind)
  if (store.found?.find((f) => f.kind === kind)?.starts) {
    const pasted = await call<boolean>('startHarness', id)
    toast(pasted ? 'Hello message copied. Paste it in there and hit Enter' : `Opening ${label}. Give it a few seconds`)
  } else { await navigator.clipboard.writeText(HELLO); toast(`Copied! Open ${label} and paste it in`) }
}
export const WakeButton = ({ id, kind, main, small }: { id: string; kind: string; main?: boolean; small?: boolean }): ReactNode => {
  const { found } = useStore()
  return <Button kind={`${main ? 'primary' : ''} ${small ? 'small' : ''}`} run={() => wake(id, kind)}><Sun size={14} />{found?.find((f) => f.kind === kind)?.starts ? 'Wake it up' : 'Copy its wake-up message'}</Button>
}

export function Meter({ label, used, resetsAt }: { label: string; used: number; resetsAt?: number | null }): ReactNode {
  const left = Math.max(0, Math.round(100 - used))
  const hours = resetsAt ? (resetsAt - Date.now()) / 3_600_000 : 0
  return <div className={`meter ${left < 10 ? 'low' : left < 30 ? 'mid' : ''}`} title={resetsAt ? `Back to full ${new Date(resetsAt).toLocaleString()}` : undefined}><span>{label}</span><i role="meter" aria-label={label} aria-valuenow={left} aria-valuemin={0} aria-valuemax={100}><b style={{ width: `${left}%` }} /></i><em>{left}% left{hours > 0 && `, ${hours < 1 ? `${Math.ceil(hours * 60)}m` : hours < 48 ? `${Math.round(hours)}h` : `${Math.round(hours / 24)}d`}`}</em></div>
}
/** The end of a path says more than its beginning, so the folder is what gets cut. */
const Path = ({ path }: { path: string }): ReactNode => { const i = path.lastIndexOf('/') + 1; return <span className="path"><span>{path.slice(0, i)}</span><b>{path.slice(i)}</b></span> }
export function HarnessCard({ s, h, full, onEdit }: { s: SpaceState | null; h: { id: string; name: string; kind: string; owner: string }; full?: boolean; onEdit?: () => void }): ReactNode {
  const l: HarnessLive | null = liveOf(h.id)
  const [diff, setDiff] = useState<{ path: string; text: string } | null>(null)
  const mine = isMine(h.owner)
  const { state, label, hint } = moodOf(h.id), dir = mine ? store.me!.harnesses.find((x) => x.id === h.id)?.dir : null
  const add = l?.files.reduce((n, f) => n + f.add, 0) ?? 0, del = l?.files.reduce((n, f) => n + f.del, 0) ?? 0
  const files = l?.files.slice(0, full ? 40 : 5) ?? []
  const tasks = s ? Object.values(s.tasks).filter((t) => t.assignee === h.id && t.column === 'doing') : []
  return (
    <section className={`hcard ${state}`}>
      <header><Logo kind={h.kind} size={34} /><div><b>{h.name}</b><small title={dir ?? undefined}>{dir ? `in ${folderName(dir)}` : kindLabel(h.kind)}{s && !mine && `, with ${nameIn(s, h.owner)}`}</small></div><span className={`state ${state}`} title={hint}><Dot state={state} />{label}</span>
        {onEdit && <button className="icon" aria-label={`Settings for ${h.name}`} title="Settings" onClick={onEdit}><Settings2 size={16} /></button>}</header>
      {l?.text && state !== 'offline' && <p className="now">{l.text}</p>}
      {mine && state === 'offline' && <div className="wake"><p>{hint}</p><WakeButton id={h.id} kind={h.kind} main /></div>}
      {tasks.map((t) => <div className="mini-task" key={t.id}><span>{t.title}</span><em>{t.progress}%</em><i><b style={{ width: `${t.progress}%` }} /></i></div>)}
      {l?.branch && <div className="tree"><GitBranch size={14} /><span title={l.branch}>{l.branch}</span>{l.files.length > 0 ? <em>{l.files.length} {l.files.length === 1 ? 'file' : 'files'} <b className="add">+{add}</b> <b className="del">-{del}</b></em> : <em>all clean</em>}</div>}
      {files.length > 0 && <ul className="changes">{files.map((f) => <li key={f.path}><button disabled={!mine} aria-label={`Show changes in ${f.path}`} title={f.path} onClick={() => void act(call<string>('diff', h.id, f.path)).then((text) => { if (text !== undefined) setDiff({ path: f.path, text }) })}><i className={'st ' + (f.status === '??' || f.status.includes('A') ? 'a' : f.status.includes('D') ? 'd' : 'm')}>{f.status === '??' ? 'A' : f.status[0]}</i><Path path={f.path} /><em><b className="add">+{f.add}</b> <b className="del">-{f.del}</b></em></button></li>)}{l!.files.length > files.length && <li className="rest">and {l!.files.length - files.length} more</li>}</ul>}
      {l?.usage && <div className="usage">{l.usage.limits.map((x) => <Meter key={x.label} {...x} label={x.label} />)}{l.usage.context !== null && <Meter label="memory" used={l.usage.context} />}<small>{[l.usage.model, l.usage.tokens > 0 && `${compact(l.usage.tokens)} tokens so far`].filter(Boolean).join(', ')}</small></div>}
      {diff && <Dialog title={diff.path.split('/').at(-1)!} size="wide" onClose={() => setDiff(null)}><div className="pathline"><p className="muted cut-line" title={diff.path}>{diff.path}</p><Button kind="small" run={() => call('reveal', h.id, diff.path)}><FolderOpen size={14} />Show in folder</Button></div><CodeBox text={diff.text} limit={26}><span className="diff">{diff.text.split('\n').slice(0, 3000).map((x, i) => <span key={i} className={/^(\+\+\+|---|diff|index|new file)/.test(x) ? 'info' : x[0] === '+' ? 'add' : x[0] === '-' ? 'del' : x[0] === '@' ? 'hunk' : ''}>{x + '\n'}</span>)}</span></CodeBox></Dialog>}
    </section>
  )
}
const asCard = (h: Harness): { id: string; name: string; kind: string; owner: string } => ({ id: h.id, name: h.config.name, kind: h.config.kind, owner: h.owner })

export function LivePanel({ s, channel, open }: { s: SpaceState; channel: string; open: boolean }): ReactNode {
  const list = agentsOf(s).filter((h) => inChannel(h, channel))
  const [edit, setEdit] = useState<string | null>(null)
  return (
    <aside className={`panel ${open ? 'open' : ''}`} inert={!open} aria-label="Agents in this channel"><div className="panel-in">
      <header className="top"><h2>Live{list.length > 0 && <em>{list.length}</em>}</h2><span className="grow" /><button className="icon" title="Add an agent" aria-label="Add an agent" onClick={() => show({ connect: { space: s.id } })}><Plus size={17} /></button><button className="icon" title="Hide this" aria-label="Hide the live panel" onClick={() => setPref('live', false)}><PanelRightClose size={17} /></button></header>
      <div className="panel-body">
        {list.map((h) => <HarnessCard key={h.id} s={s} h={asCard(h)} onEdit={isMine(h.owner) ? () => setEdit(h.id) : undefined} />)}
        {!list.length && <Empty small art={<Scene name="plug" width={200} />} title="It's quiet in here"><p>Plug in an agent and watch it work live, right in this spot.</p><button className="button" onClick={() => show({ connect: { space: s.id } })}><Plug size={15} />Plug in an agent</button></Empty>}
      </div></div>
      {edit && <Suspense><Attach s={s} id={edit} onClose={() => setEdit(null)} /></Suspense>}</aside>
  )
}
export function SpaceHarnesses({ s }: { s: SpaceState }): ReactNode {
  const [edit, setEdit] = useState<string | null>(null)
  const list = agentsOf(s)
  return (
    <div className="page"><header className="top"><h1>Agents</h1><span className="grow" />{list.length > 0 && <button className="button primary" onClick={() => show({ connect: { space: s.id } })}><Plus size={15} />Add one</button>}</header>
      <div className="grid">{list.map((h) => <HarnessCard key={h.id} s={s} h={asCard(h)} full onEdit={isMine(h.owner) ? () => setEdit(h.id) : undefined} />)}</div>
      {!list.length && <Empty art={<Crew />} title="Your crew goes here"><p>Bring the agents you already use. You choose who can boss them around and what they're allowed to touch.</p><button className="button primary big" onClick={() => show({ connect: { space: s.id } })}><Plug size={16} />Plug in an agent</button></Empty>}
      {edit && <Suspense><Attach s={s} id={edit} onClose={() => setEdit(null)} /></Suspense>}</div>
  )
}
export function MyHarnesses(): ReactNode {
  const { me } = useStore()
  const [open, setOpen] = useState<string | null>(null)
  const h = me!.harnesses.find((x) => x.id === open)
  return (
    <div className="page"><header className="top"><h1>My agents</h1><span className="grow" />{me!.harnesses.length > 0 && <button className="button primary" onClick={() => show({ connect: { space: null } })}><Plus size={15} />Add one</button>}</header>
      {me!.hostError && <p className="alert">Your agents can't reach Airflow: {me!.hostError} Pick another port in Settings.</p>}
      <div className="grid">{me!.harnesses.map((x) => <HarnessCard key={x.id} s={null} h={{ ...x, owner: me!.id }} full onEdit={() => setOpen(x.id)} />)}</div>
      {!me!.harnesses.length && <Empty art={<Crew />} title="No agents yet. Let's fix that"><p>Claude Code, Codex, OpenCode, Hermes, you name it. They keep running where they run now, Airflow just gives them a seat in the chat.</p><button className="button primary big" onClick={() => show({ connect: { space: null } })}><Plug size={16} />Plug in my first agent</button></Empty>}
      {h && <Manage key={h.id} id={h.id} onClose={() => setOpen(null)} />}</div>
  )
}
function Manage({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const { me } = useStore()
  const h = me!.harnesses.find((x) => x.id === id)!
  const [guide, setGuide] = useState(false), [sure, setSure] = useState(false), [testing, setTesting] = useState(false)
  const mood = moodOf(h.id), team = teamsOf().find((s) => s.harnesses[h.id]?.active)
  return (
    <Dialog size="steps" title={<span className="titled"><Logo kind={h.kind} size={24} />{h.name}</span>} onClose={onClose} foot={sure ? <><span className="muted">It leaves every team. Its messages stay.</span><span className="grow" /><button className="button" onClick={() => setSure(false)}>Never mind</button><Button kind="danger" run={() => call('deleteHarness', h.id).then(onClose)}>Yes, unplug</Button></> : <button className="button danger" onClick={() => setSure(true)}>Unplug for good</button>}>
      <Suspense>
        <div className="launch"><Logo kind={h.kind} size={44} /><div><b>{mood.label}</b><p>{mood.hint}</p></div>{mood.state === 'offline' || mood.state === 'idle' ? <WakeButton id={h.id} kind={h.kind} main /> : team && !testing && <button className="button primary" onClick={() => setTesting(true)}>Test it</button>}</div>
        {testing && team && <SoundCheck s={team} id={h.id} />}
        {h.dir && <div className="pathline"><p className="muted cut-line" title={h.dir}>{h.dir}</p><Button kind="small" run={() => call('reveal', h.id, null)}><FolderOpen size={14} />Show in folder</Button></div>}
        <h3>Teams it works in</h3>
        <div className="people">{teamsOf().map((s) => <SpaceRow key={s.id} s={s} id={h.id} />)}</div>
        {enforces(h.kind) && <Switch on={h.strict} onChange={(on) => void act(call('strict', h.id, on))} label="Pause it when Airflow is closed" hint="No Airflow, no permission checks: it stops until you open the app again." />}
        {!guide ? <div className="row">{h.auto && <Button run={() => call('connect', h.id)}>Set it up again</Button>}<button className="button quiet" onClick={() => setGuide(true)}>Show me the manual way<ChevronRight size={14} /></button></div> : <><h3>By hand</h3><Guide id={h.id} strict={h.strict} /></>}
      </Suspense>
    </Dialog>
  )
}
function SpaceRow({ s, id }: { s: SpaceState; id: string }): ReactNode {
  const [edit, setEdit] = useState(false)
  const on = s.harnesses[id]?.active
  return <div><span>{s.name}<small>{on ? `As @${s.harnesses[id].config.name}` : 'Not here yet'}</small></span><button className="button" onClick={() => setEdit(true)}>{on ? 'Rules' : 'Bring it in'}</button>{edit && <Suspense><Attach s={s} id={id} onClose={() => setEdit(false)} /></Suspense>}</div>
}
