import { useEffect, useState, type ReactNode } from 'react'
import { ChevronLeft, FolderOpen, GitBranch, Plug, Plus, Settings2 } from 'lucide-react'
import { CAPABILITIES, type Capability, type HarnessConfig, type HarnessLive, type Verdict } from '../../../shared/events.ts'
import { DEFAULT_POLICY, inChannel, type Harness, type SpaceState } from '../../../shared/reducer.ts'
import { enforces, HARNESS_KINDS, kindLabel, type SetupStep } from '../../../shared/harnesses.ts'
import { act, call, channelsOf, compact, isMine, liveOf, nameIn, store, toast, useStore } from '../store.ts'
import { Button, Choice, CopyButton, Dialog, Dot, Empty, Field, Logo, STATE_LABEL, Switch } from './ui.tsx'

const CAPABILITY_TEXT: Record<Capability, [string, string]> = {
  edit: ['Edit files', 'Create and change files'], shell: ['Run commands', 'Any command in the terminal'], network: ['Use the network', 'Downloads, installs, web pages'],
  git: ['Change git history', 'Commit, merge, switch branch'], push: ['Publish to GitHub', 'Push, pull requests, releases'],
  destructive: ['Destructive actions', 'Delete, reset, force push, sudo'], deploy: ['Deploy', 'Publish packages, reach servers']
}
export function PolicyEditor({ value, floor, onChange, disabled }: { value: Record<Capability, Verdict>; floor?: Record<Capability, Verdict>; onChange: (v: Record<Capability, Verdict>) => void; disabled?: boolean }): ReactNode {
  return (
    <div className="policy">{CAPABILITIES.map((k) => {
      const required = floor && floor[k] !== 'allow' && ['allow', 'ask', 'deny'].indexOf(floor[k]) > ['allow', 'ask', 'deny'].indexOf(value[k]) ? floor[k] : null
      return <div key={k}><span>{CAPABILITY_TEXT[k][0]}<small>{required ? `This team requires "${required === 'ask' ? 'Ask' : 'Never'}"` : CAPABILITY_TEXT[k][1]}</small></span>
        <Choice label={CAPABILITY_TEXT[k][0]} disabled={disabled} value={value[k]} options={[['allow', 'Allow'], ['ask', 'Ask'], ['deny', 'Never']]} onChange={(v) => onChange({ ...value, [k]: v })} /></div>
    })}</div>
  )
}

export function Meter({ label, used, resetsAt }: { label: string; used: number; resetsAt?: number | null }): ReactNode {
  const left = Math.max(0, Math.round(100 - used))
  const hours = resetsAt ? (resetsAt - Date.now()) / 3_600_000 : 0
  return <div className={`meter ${left < 10 ? 'low' : left < 30 ? 'mid' : ''}`} title={resetsAt ? `Resets ${new Date(resetsAt).toLocaleString()}` : undefined}><span>{label}</span><i role="meter" aria-label={label} aria-valuenow={left} aria-valuemin={0} aria-valuemax={100}><b style={{ width: `${left}%` }} /></i><em>{left}% left{hours > 0 && `, ${hours < 1 ? `${Math.ceil(hours * 60)}m` : hours < 48 ? `${Math.round(hours)}h` : `${Math.round(hours / 24)}d`}`}</em></div>
}
export function HarnessCard({ s, h, full, onEdit }: { s: SpaceState | null; h: { id: string; name: string; kind: string; owner: string }; full?: boolean; onEdit?: () => void }): ReactNode {
  const l: HarnessLive | null = liveOf(h.id)
  const [diff, setDiff] = useState<{ path: string; text: string } | null>(null)
  const mine = isMine(h.owner)
  const state = l?.state ?? 'offline'
  const add = l?.files.reduce((n, f) => n + f.add, 0) ?? 0, del = l?.files.reduce((n, f) => n + f.del, 0) ?? 0
  const files = l?.files.slice(0, full ? 40 : 5) ?? []
  const tasks = s ? Object.values(s.tasks).filter((t) => t.assignee === h.id && t.column === 'doing') : []
  return (
    <section className={`hcard ${state}`}>
      <header><Logo kind={h.kind} size={30} /><div><b>{h.name}</b><small>{kindLabel(h.kind)}{s && !mine && `, ${nameIn(s, h.owner)}`}</small></div><span className="state"><Dot state={state} />{STATE_LABEL[state]}</span>
        {onEdit && <button className="icon" aria-label={`Settings for ${h.name}`} title="Settings" onClick={onEdit}><Settings2 size={15} /></button>}</header>
      {l?.text && state !== 'offline' && <p className="now">{l.text}</p>}
      {tasks.map((t) => <div className="mini-task" key={t.id}><span>{t.title}</span><em>{t.progress}%</em><i><b style={{ width: `${t.progress}%` }} /></i></div>)}
      {l?.branch && <div className="tree"><GitBranch size={13} /><span>{l.branch}</span>{l.files.length > 0 ? <em>{l.files.length} files <b className="add">+{add}</b> <b className="del">-{del}</b></em> : <em>no changes</em>}</div>}
      {files.length > 0 && <ul className="changes">{files.map((f) => <li key={f.path}><button disabled={!mine} aria-label={`Show changes in ${f.path}`} title={f.path} onClick={() => void act(call<string>('diff', h.id, f.path)).then((text) => { if (text !== undefined) setDiff({ path: f.path, text }) })}><i className={'st ' + (f.status === '??' || f.status.includes('A') ? 'a' : f.status.includes('D') ? 'd' : 'm')}>{f.status === '??' ? 'A' : f.status[0]}</i><span>{f.path}</span><em><b className="add">+{f.add}</b> <b className="del">-{f.del}</b></em></button></li>)}{l!.files.length > files.length && <li className="rest">and {l!.files.length - files.length} more</li>}</ul>}
      {l?.usage && <div className="usage">{l.usage.limits.map((x) => <Meter key={x.label} {...x} label={x.label} />)}{l.usage.context !== null && <Meter label="context" used={l.usage.context} />}<small>{[l.usage.model, l.usage.tokens > 0 && `${compact(l.usage.tokens)} tokens this session`].filter(Boolean).join(', ')}</small></div>}
      {diff && <Dialog title={diff.path} wide onClose={() => setDiff(null)}><pre className="diff">{diff.text.split('\n').slice(0, 3000).map((x, i) => <span key={i} className={/^(\+\+\+|---|diff|index|new file)/.test(x) ? 'meta' : x[0] === '+' ? 'add' : x[0] === '-' ? 'del' : x[0] === '@' ? 'hunk' : ''}>{x + '\n'}</span>)}</pre></Dialog>}
    </section>
  )
}
const asCard = (h: Harness): { id: string; name: string; kind: string; owner: string } => ({ id: h.id, name: h.config.name, kind: h.config.kind, owner: h.owner })

export function LivePanel({ s, channel }: { s: SpaceState; channel: string }): ReactNode {
  const list = Object.values(s.harnesses).filter((h) => h.active && inChannel(h, channel))
  const [connect, setConnect] = useState(false), [edit, setEdit] = useState<string | null>(null)
  return (
    <aside className="panel"><header className="top drag"><h2>Live</h2></header><div className="panel-body">
      {list.map((h) => <HarnessCard key={h.id} s={s} h={asCard(h)} onEdit={isMine(h.owner) ? () => setEdit(h.id) : undefined} />)}
      {!list.length && <Empty title="No harness here yet"><p>Connect one and it can read this channel, answer, and show its work here.</p></Empty>}
      <button className="button" onClick={() => setConnect(true)}><Plug size={14} />Connect a harness</button></div>
      {connect && <Connect s={s} onClose={() => setConnect(false)} />}{edit && <Attach s={s} id={edit} onClose={() => setEdit(null)} />}</aside>
  )
}
export function SpaceHarnesses({ s }: { s: SpaceState }): ReactNode {
  const [connect, setConnect] = useState(false), [edit, setEdit] = useState<string | null>(null)
  const list = Object.values(s.harnesses).filter((h) => h.active)
  return (
    <div className="page"><header className="top drag"><h1>Harnesses</h1><span className="grow" /><button className="button primary" onClick={() => setConnect(true)}><Plus size={14} />Connect</button></header>
      <div className="grid">{list.map((h) => <HarnessCard key={h.id} s={s} h={asCard(h)} full onEdit={isMine(h.owner) ? () => setEdit(h.id) : undefined} />)}</div>
      {!list.length && <Empty title="Nobody has connected a harness"><p>Each person decides which of their harnesses the team can use, and who may give it instructions.</p></Empty>}
      {connect && <Connect s={s} onClose={() => setConnect(false)} />}{edit && <Attach s={s} id={edit} onClose={() => setEdit(null)} />}</div>
  )
}
export function MyHarnesses(): ReactNode {
  const { me, spaces } = useStore()
  const [connect, setConnect] = useState(false), [open, setOpen] = useState<string | null>(null)
  const h = me!.harnesses.find((x) => x.id === open)
  return (
    <div className="page"><header className="top drag"><h1>Your harnesses</h1><span className="grow" /><button className="button primary" onClick={() => setConnect(true)}><Plus size={14} />Connect</button></header>
      {me!.hostError && <p className="alert">Harnesses cannot reach Airflow: {me!.hostError} Change the port in Settings.</p>}
      <div className="grid">{me!.harnesses.map((x) => <HarnessCard key={x.id} s={null} h={{ ...x, owner: me!.id }} full onEdit={() => setOpen(x.id)} />)}</div>
      {!me!.harnesses.length && <Empty title="Connect your first harness"><p>Claude Code, Codex, OpenCode, Hermes or anything else that speaks MCP. It keeps running where it runs now, Airflow gives it a place in the chat.</p></Empty>}
      {connect && <Connect s={null} onClose={() => setConnect(false)} />}
      {h && <Dialog title={h.name} onClose={() => setOpen(null)} foot={<Button kind="danger" run={() => call('deleteHarness', h.id).then(() => setOpen(null))}>Disconnect for good</Button>}>
        <p className="muted">{h.dir ?? 'No project folder'}</p>
        <h3>Where it can work</h3>
        {[...spaces.values()].filter((s) => s.kind === 'team').map((s) => <SpaceRow key={s.id} s={s} id={h.id} />)}
        <h3>Setup</h3><Setup id={h.id} kind={h.kind} /></Dialog>}</div>
  )
}
function SpaceRow({ s, id }: { s: SpaceState; id: string }): ReactNode {
  const [edit, setEdit] = useState(false)
  const on = s.harnesses[id]?.active
  return <div className="srow"><span>{s.name}<small>{on ? 'Connected' : 'Not in this team'}</small></span><button className="button" onClick={() => setEdit(true)}>{on ? 'Permissions' : 'Add'}</button>{edit && <Attach s={s} id={id} onClose={() => setEdit(false)} />}</div>
}

function Setup({ id, kind }: { id: string; kind: string }): ReactNode {
  const [steps, setSteps] = useState<SetupStep[]>([]), [strict, setStrict] = useState(false)
  useEffect(() => { void act(call<SetupStep[]>('setup', id, strict)).then((r) => { if (r) setSteps(r) }) }, [id, strict])
  return (
    <>
      <ol className="steps">{steps.map((x) => <li key={x.title}><div><b>{x.title}</b>{x.optional && <span className="tag">optional</span>}<CopyButton text={x.text} /></div>{x.note && <small>{x.note}</small>}<pre>{x.text}</pre></li>)}</ol>
      {enforces(kind) && <Switch on={strict} onChange={setStrict} label="Stop it when Airflow is closed" hint="Its tools are blocked until Airflow can check permissions again." />}
      <p className="muted">These lines contain a private token. Anyone who has it on this computer can speak as this harness.</p>
    </>
  )
}
const configFrom = (s: SpaceState, name: string, kind: string): HarnessConfig => {
  let free = name
  for (let n = 2; Object.values(s.harnesses).some((h) => h.active && h.config.name.toLowerCase() === free.toLowerCase()); n++) free = `${name}-${n}`
  return { name: free, kind, instruct: 'owner', fromHarnesses: false, listen: 'mentions', channels: null, policy: DEFAULT_POLICY, teamApprovals: false, shareActivity: true, shareUsage: false }
}
function ConfigForm({ s, value: c, onChange }: { s: SpaceState; value: HarnessConfig; onChange: (c: HarnessConfig) => void }): ReactNode {
  const rooms = channelsOf(s)
  const team = s.settings.approvals
  return (
    <>
      <Field label="Name in this team" hint={`People will call it with @${c.name}`}><input value={c.name} maxLength={32} onChange={(e) => onChange({ ...c, name: e.target.value.replace(/\s/g, '-') })} /></Field>
      <h3>Who can give it instructions</h3>
      <Choice label="Who can give it instructions" value={c.instruct} options={[['owner', 'Only me'], ['admins', 'Admins'], ['members', 'Everyone']]} onChange={(instruct) => onChange({ ...c, instruct })} />
      {c.instruct !== 'owner' && <p className="alert">It runs on your computer. Whoever can instruct it can use your files and accounts within the permissions below.</p>}
      <Switch on={c.fromHarnesses} onChange={(fromHarnesses) => onChange({ ...c, fromHarnesses })} label="Other harnesses can call it" hint="Useful for hand-offs. Two harnesses can also keep each other busy." />
      <Switch on={c.listen === 'all'} onChange={(v) => onChange({ ...c, listen: v ? 'all' : 'mentions' })} label="Answer without being mentioned" hint="It receives every message from the people above, unless it is for another harness." />
      <h3>Channels</h3>
      <Switch on={c.channels === null} onChange={(v) => onChange({ ...c, channels: v ? null : rooms.map((r) => r.id) })} label="All channels" />
      {c.channels && <div className="checks">{rooms.map((r) => <label key={r.id}><input type="checkbox" checked={c.channels!.includes(r.id)} onChange={(e) => onChange({ ...c, channels: e.target.checked ? [...c.channels!, r.id] : c.channels!.filter((x) => x !== r.id) })} />#{r.name}</label>)}</div>}
      <h3>What it can do</h3>
      <PolicyEditor value={c.policy} floor={s.settings.harness.policy} onChange={(policy) => onChange({ ...c, policy })} />
      <p className="muted">{enforces(c.kind) ? 'Claude Code checks with Airflow before every tool call, so these are enforced once the hooks are installed.' : `${kindLabel(c.kind)} is told about these rules and asked to follow them. Airflow cannot block it: keep its own permission prompts on.`}</p>
      <Switch on={c.teamApprovals} onChange={(teamApprovals) => onChange({ ...c, teamApprovals })} label="The team can approve for me" hint={team.voters === 'harness-owner' ? 'This team leaves approvals to the owner of each harness, so nothing changes.' : 'Otherwise only you can approve what it does.'} />
      <h3>What the team sees</h3>
      <Switch on={c.shareActivity} onChange={(shareActivity) => onChange({ ...c, shareActivity })} label="Current activity" hint="Status line, branch, names of changed files. Never their content." />
      <Switch on={c.shareUsage} onChange={(shareUsage) => onChange({ ...c, shareUsage })} label="Usage and limits" />
    </>
  )
}
export function Attach({ s, id, onClose }: { s: SpaceState; id: string; onClose: () => void }): ReactNode {
  const local = store.me!.harnesses.find((h) => h.id === id)!
  const there = s.harnesses[id]?.active ? s.harnesses[id] : null
  const [c, setC] = useState(there?.config ?? configFrom(s, local.name, local.kind))
  return <Dialog title={there ? `${c.name} in ${s.name}` : `Add ${local.name} to ${s.name}`} onClose={onClose} foot={<>{there && <Button kind="danger" run={() => call('publish', s.id, { type: 'harness.remove', harness: id }).then(onClose)}>Remove from team</Button>}<span className="grow" /><Button kind="primary" run={() => call('attach', s.id, id, c).then(onClose)}>{there ? 'Save' : 'Add'}</Button></>}><ConfigForm s={s} value={c} onChange={setC} /></Dialog>
}

/** Pick a harness, decide what it may do, then connect it. Permissions come before the first message. */
export function Connect({ s: given, onClose }: { s: SpaceState | null; onClose: () => void }): ReactNode {
  const { me, spaces } = useStore()
  const teams = [...spaces.values()].filter((x) => x.kind === 'team')
  const [s, setS] = useState(given ?? teams[0] ?? null)
  const [kind, setKind] = useState<string | null>(null), [search, setSearch] = useState('')
  const [dir, setDir] = useState<string | null>(null), [c, setC] = useState<HarnessConfig | null>(null), [id, setId] = useState<string | null>(null)
  const existing = me!.harnesses.filter((h) => s && !s.harnesses[h.id]?.active)
  const [attach, setAttach] = useState<string | null>(null)
  if (!s) return <Dialog title="Connect a harness" onClose={onClose}><p>Create a team first: a harness needs a chat to work in.</p></Dialog>
  if (attach) return <Attach s={s} id={attach} onClose={onClose} />
  if (id) {
    const on = !!me!.harnesses.find((h) => h.id === id)?.connectedAt
    return <Dialog title={`Connect ${c!.name}`} onClose={onClose} foot={<><span className="wait"><Dot state={on ? 'done' : 'pending'} />{on ? `${c!.name} is connected` : 'Waiting for the first call…'}</span><span className="grow" /><button className={`button ${on ? 'primary' : ''}`} onClick={onClose}>{on ? 'Done' : 'Finish later'}</button></>}><Setup id={id} kind={kind!} /></Dialog>
  }
  if (kind && c) return (
    <Dialog title={`Set up ${kindLabel(kind)}`} onClose={onClose} foot={<><button className="ghost" onClick={() => setKind(null)}><ChevronLeft size={14} />Back</button><span className="grow" /><Button kind="primary" run={async () => {
      const made = await call<string>('createHarness', c.name, kind, dir)
      try { await call('attach', s.id, made, c) } catch (e) { await call('deleteHarness', made); throw e }
      setId(made)
    }}>Continue</Button></>}>
      {!given && teams.length > 1 && <Field label="Team"><select value={s.id} onChange={(e) => { const t = spaces.get(e.target.value)!; setS(t); setC(configFrom(t, c.name, kind)) }}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
      <Field label="Project folder" hint="Airflow reads git there to show live changes. It never writes in it."><button type="button" className="button folder" onClick={() => void act(call<string | null>('pickFolder')).then((d) => { if (d) setDir(d) })}><FolderOpen size={14} />{dir ?? 'Choose a folder'}</button></Field>
      <ConfigForm s={s} value={c} onChange={setC} />
    </Dialog>
  )
  const found = HARNESS_KINDS.filter((k) => k.label.toLowerCase().includes(search.toLowerCase()))
  const tile = (k: (typeof found)[0]): ReactNode => <button key={k.kind} onClick={() => { setKind(k.kind); setC(configFrom(s, k.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^claude-code$/, 'claude'), k.kind)) }}><Logo kind={k.kind} size={34} /><span>{k.label}</span></button>
  return (
    <Dialog title="Connect a harness" wide onClose={onClose}>
      {existing.length > 0 && !search && <><h3>Already on this computer</h3><div className="tiles">{existing.map((h) => <button key={h.id} onClick={() => setAttach(h.id)}><Logo kind={h.kind} size={34} /><span>{h.name}</span></button>)}</div></>}
      <input autoFocus className="search" placeholder="Search" aria-label="Search harnesses" value={search} onChange={(e) => setSearch(e.target.value)} />
      <h3>Coding agents</h3><div className="tiles">{found.filter((k) => k.group === 'coding').map(tile)}</div>
      <h3>Apps and frameworks</h3><div className="tiles">{found.filter((k) => k.group === 'other').map(tile)}</div>
      {!found.length && <p className="muted">Not listed? <button className="link" onClick={() => { setKind('custom'); setC(configFrom(s, search.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 24) || 'agent', 'custom')); toast('Any MCP client works') }}>Connect it anyway</button></p>}
    </Dialog>
  )
}
