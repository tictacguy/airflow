import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Bot, Cable, Camera, ExternalLink, Hash, Image, KeyRound, Palette, Play, Settings2, UserRound, Users, Vote } from 'lucide-react'
import { CAPABILITIES, type DecisionRule, type Policy, type Settings } from '../../../shared/events.ts'
import { activeMembers, atLeast, can, votesNeeded, type SpaceState } from '../../../shared/reducer.ts'
import { act, call, channelsOf, isMine, publish, show, store, toast, useStore } from '../store.ts'
import { PolicyEditor } from './connect.tsx'
import { Scene } from './art.tsx'
import { Avatar, Button, Choice, CopyLine, Dialog, Empty, Face, Field, GitHubMark, PicturePick, Switch, Tabs, TeamMark } from './ui.tsx'

function Rule({ title, value, onChange, people, approval, disabled }: { title: string; value: DecisionRule; onChange: (r: DecisionRule) => void; people: number; approval?: boolean; disabled: boolean }): ReactNode {
  const n = votesNeeded(value, people)
  return (
    <div className="rule"><h3>{title}</h3>
      <Choice label={title} disabled={disabled} value={value.mode} options={[['first', 'First vote'], ['quorum', 'A set number'], ['majority', 'Majority']]} onChange={(mode) => onChange({ ...value, mode })} />
      {value.mode === 'quorum' && <Field label="How many votes?"><input type="number" min={1} max={100} disabled={disabled} value={value.quorum} onChange={(e) => onChange({ ...value, quorum: Math.min(100, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>}
      <Field label="Who gets to vote?"><select disabled={disabled} value={value.voters} onChange={(e) => onChange({ ...value, voters: e.target.value as DecisionRule['voters'] })}>{approval && <option value="harness-owner">Whoever owns the agent</option>}<option value="member">Everybody</option><option value="admin">Admins</option><option value="owner">Team owner</option></select></Field>
      <small>{value.voters === 'harness-owner' ? 'Whoever plugged the agent in decides.' : approval ? `With today's team, ${n} ${n === 1 ? 'yes is' : 'yeses are'} enough. A single no stops it.` : `With today's team, ${n} ${n === 1 ? 'vote settles it' : 'votes for the same option settle it'}.`}</small></div>
  )
}
const PERMS: [keyof Settings['perms'], string, string][] = [['createChannels', 'Create and edit channels', 'Names, topics, archiving'], ['invite', 'Invite people', 'Make links to join this team'], ['addHarness', 'Plug in agents', 'Bring their own agents in here'], ['manageTasks', 'Edit the board', 'Tasks and goals'], ['linkRepos', 'Add repos', 'The ones everybody sees in Repos'], ['createPolls', 'Start polls', 'Ask the team to choose']]
const TEAM_TABS = [['look', 'Look', <Image size={16} />], ['people', 'People', <Users size={16} />], ['rights', 'Who can do what', <Settings2 size={16} />], ['decisions', 'Decisions', <Vote size={16} />], ['agents', 'Agent rules', <Bot size={16} />], ['channels', 'Channels', <Hash size={16} />]] as const

export function SpaceSettings({ s, first = 'look', onClose }: { s: SpaceState; first?: 'look' | 'people'; onClose: () => void }): ReactNode {
  useStore()
  const me = store.me!.id, admin = atLeast(s, me, 'admin'), owner = s.owner === me
  const [tab, setTab] = useState<(typeof TEAM_TABS)[number][0]>(first)
  const [c, setC] = useState(s.settings), [name, setName] = useState(s.name), [avatar, setAvatar] = useState(s.avatar), [sure, setSure] = useState<string | null>(null), [invite, setInvite] = useState(false)
  const dirty = JSON.stringify(c) !== JSON.stringify(s.settings) || name !== s.name || avatar !== s.avatar
  const n = activeMembers(s).length
  const undo = (): void => { setC(s.settings); setName(s.name); setAvatar(s.avatar) }
  return (
    <Dialog size="tabs" title={TEAM_TABS.find((t) => t[0] === tab)![1]} onClose={onClose} nav={<><h2><TeamMark name={s.name} id={s.id} avatar={s.avatar} size={22} /><span>{s.name}</span></h2><Tabs value={tab} tabs={TEAM_TABS} onChange={setTab} /></>}
      foot={admin && dirty && <><span className="muted">You changed something</span><span className="grow" /><button className="button" onClick={undo}>Undo</button><Button kind="primary" disabled={!name.trim()} run={() => call('publish', s.id, { type: 'space.update', name, settings: c, ...(avatar !== s.avatar ? { avatar } : {}) }).then(() => toast('Saved'))}>Save</Button></>}>
      {!admin && tab !== 'people' && <p className="alert">Only admins can change this. Ask nicely.</p>}
      {tab === 'look' && <>
        <div className="profile">{admin ? <PicturePick className="bigface" onPick={setAvatar}><TeamMark name={name || '?'} id={s.id} avatar={avatar} size={88} /><span><Camera size={15} /></span></PicturePick> : <TeamMark name={s.name} id={s.id} avatar={s.avatar} size={88} />}<div>{admin && <PicturePick onPick={setAvatar}>Change picture</PicturePick>}{admin && avatar && <button className="link" onClick={() => setAvatar(null)}>Back to the letter</button>}</div></div>
        <Field label="Team name"><input disabled={!admin} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="danger-zone"><h3>{owner ? 'Delete this team' : 'Leave this team'}</h3><p className="muted">{owner ? 'Wipes every message and file from the relay, for everybody. There\'s no undo.' : 'You\'ll need a new invite to come back.'}</p>
          {sure === null ? <button className="button danger" onClick={() => setSure('')}>{owner ? 'Delete it' : 'Leave'}</button> : <form className="inline" onSubmit={(e) => e.preventDefault()}><input autoFocus placeholder={`Type ${s.name} to confirm`} aria-label={`Type ${s.name} to confirm`} value={sure} onChange={(e) => setSure(e.target.value)} /><Button kind="danger" disabled={sure !== s.name} run={() => call('leave', s.id).then(onClose)}>{owner ? 'Delete for good' : 'Bye'}</Button></form>}</div></>}
      {tab === 'people' && <>{can(s, me, 'invite') && <button className="button primary" onClick={() => setInvite(true)}>Invite people</button>}
        <div className="people">{activeMembers(s).map((m) => <div key={m.id}><Avatar s={s} id={m.id} size={34} /><span>{m.name}{isMine(m.id) && ' (you)'}<small>{m.role}</small></span>
          {owner && !isMine(m.id) && <Button run={() => call('setRole', s.id, m.id, m.role === 'admin' ? 'member' : 'admin')}>{m.role === 'admin' ? 'Back to member' : 'Make admin'}</Button>}
          {admin && !isMine(m.id) && m.role !== 'owner' && (owner || m.role === 'member') && <Button kind="danger" run={() => call('removeMember', s.id, m.id)}>Remove</Button>}</div>)}</div>
        <p className="muted">Removing someone changes the encryption key and cancels open invites. They keep what they already got.</p></>}
      {tab === 'rights' && <div className="policy">{PERMS.map(([k, l, hint]) => <div key={k}><span>{l}<small>{hint}</small></span><Choice label={l} disabled={!admin} value={c.perms[k]} options={[['member', 'Everybody'], ['admin', 'Admins'], ['owner', 'Owner']]} onChange={(v) => setC({ ...c, perms: { ...c.perms, [k]: v } })} /></div>)}</div>}
      {tab === 'decisions' && <><Rule title="Polls" disabled={!admin} people={n} value={c.polls} onChange={(polls) => setC({ ...c, polls })} /><Rule title="When an agent asks for permission" approval disabled={!admin} people={n} value={c.approvals} onChange={(approvals) => setC({ ...c, approvals })} /><p className="muted">A team vote only counts for agents whose owner is fine with it. Polls that are already open keep their old rule.</p></>}
      {tab === 'agents' && <><p className="muted">The minimum for every agent in here. Owners can be stricter, never looser.</p><PolicyEditor disabled={!admin} value={c.harness.policy} onChange={(policy) => setC({ ...c, harness: { ...c.harness, policy } })} />
        <button className="link" disabled={!admin} onClick={() => setC({ ...c, harness: { ...c.harness, policy: Object.fromEntries(CAPABILITIES.map((k) => [k, 'ask'])) as Policy } })}>Make them ask for everything</button>
        <h3>In the chat they can</h3><Switch disabled={!admin} on={c.harness.tasks} onChange={(tasks) => setC({ ...c, harness: { ...c.harness, tasks } })} label="Add and move tasks" hint="They keep the board up to date on their own. Off, they can only read it." /><Switch disabled={!admin} on={c.harness.polls} onChange={(polls) => setC({ ...c, harness: { ...c.harness, polls } })} label="Start polls" hint="Asking for permission always works." /><Switch disabled={!admin} on={c.harness.files} onChange={(files) => setC({ ...c, harness: { ...c.harness, files } })} label="Send files" hint="Screenshots, reports, documents. Only from their project or temporary folder." /></>}
      {tab === 'channels' && <Channels s={s} />}
      {invite && <Invite s={s} onClose={() => setInvite(false)} />}
    </Dialog>
  )
}
function Channels({ s }: { s: SpaceState }): ReactNode {
  const allowed = can(s, store.me!.id, 'createChannels')
  return <div className="people">{channelsOf(s).map((c) => <form key={c.id} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void publish(s.id, { type: 'channel.update', channel: c.id, name: String(f.get('name')), topic: String(f.get('topic')) }).then((ok) => { if (ok) toast('Saved') }) }}><input name="name" aria-label="Name" defaultValue={c.name} disabled={!allowed} required maxLength={80} /><input name="topic" aria-label="Topic" defaultValue={c.topic} placeholder="What's it about?" disabled={!allowed} maxLength={300} />{allowed && <><button className="button">Save</button>{channelsOf(s).length > 1 && <Button kind="danger" run={() => call('publish', s.id, { type: 'channel.update', channel: c.id, archived: true })}>Archive</Button>}</>}</form>)}</div>
}
export function Invite({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  const [hours, setHours] = useState('24'), [uses, setUses] = useState('1'), [link, setLink] = useState('')
  return (
    <Dialog title={`Bring people to ${s.name}`} onClose={onClose} foot={<><span className="grow" />{link ? <button className="button primary" onClick={onClose}>Done</button> : <Button kind="primary" run={async () => setLink(await call('invite', s.id, Number(hours), Number(uses)))}>Make a link</Button>}</>}>
      <Empty small art={<Scene name={link ? 'party' : 'sky'} width={200} />} title={link ? 'Here\'s your link!' : 'One link and they\'re in'}><p>{link ? 'Send it in private: whoever has it can join and read everything from the start.' : 'They need Airflow on their computer. The link does the rest.'}</p></Empty>
      {link ? <CopyLine text={link} />
        : <div className="two"><Field label="Works for"><select value={hours} onChange={(e) => setHours(e.target.value)}><option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option></select></Field><Field label="How many people?"><select value={uses} onChange={(e) => setUses(e.target.value)}><option value="1">Just one</option><option value="5">Up to 5</option><option value="25">Up to 25</option></select></Field></div>}
    </Dialog>
  )
}

const APP_TABS = [['me', 'Me', <UserRound size={16} />], ['look', 'Look', <Palette size={16} />], ['pings', 'Pings', <Bell size={16} />], ['github', 'GitHub', <GitHubMark size={16} />], ['wires', 'Connection', <Cable size={16} />], ['key', 'Recovery key', <KeyRound size={16} />]] as const
export function AppSettings({ onClose }: { onClose: () => void }): ReactNode {
  const { me: m, device } = useStore()
  const me = m!
  const [tab, setTab] = useState<(typeof APP_TABS)[number][0]>('me')
  const [name, setName] = useState(me.name), [avatar, setAvatar] = useState(me.avatar), [token, setToken] = useState(''), [port, setPort] = useState(String(me.port)), [key, setKey] = useState('')
  useEffect(() => () => { store.device = null }, [])
  const dirty = name !== me.name || avatar !== me.avatar, moved = Number(port) !== me.port
  return (
    <Dialog size="tabs" title={APP_TABS.find((t) => t[0] === tab)![1]} onClose={onClose} nav={<><h2><span>Settings</span></h2><Tabs value={tab} tabs={APP_TABS} onChange={setTab} /><span className="grow" /><button className="navlink" onClick={() => { onClose(); show({ tour: true }) }}><Play size={14} />Replay the intro</button><small>Airflow {me.version}</small></>}
      foot={tab === 'me' && dirty ? <><span className="muted">You changed something</span><span className="grow" /><button className="button" onClick={() => { setName(me.name); setAvatar(me.avatar) }}>Undo</button><Button kind="primary" disabled={!name.trim()} run={() => call('profile', name.trim(), avatar).then(() => toast('Looking good'))}>Save</Button></>
        : tab === 'wires' && moved ? <><span className="grow" /><Button kind="primary" disabled={!(Number(port) >= 1024 && Number(port) <= 65535)} run={() => call('settings', { port: Number(port) }).then(() => toast('Moved. Restart agents that are running'))}>Use this port</Button></> : null}>
      {tab === 'me' && <><div className="profile"><PicturePick className="bigface" onPick={setAvatar}><Face id={me.id} avatar={avatar} size={88} /><span><Camera size={15} /></span></PicturePick><div><PicturePick onPick={setAvatar}>Change picture</PicturePick>{avatar && <button className="link" onClick={() => setAvatar(null)}>Back to the doodle</button>}</div></div>
        <Field label="Your name"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Your link" hint="Anyone with it can send you a chat request"><CopyLine text={me.contactLink} /></Field></>}
      {tab === 'look' && <><div className="themes" role="radiogroup" aria-label="Theme">{([['system', 'Same as my computer'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={me.theme === k} onClick={() => void act(call('settings', { theme: k }))}><i className={k}><b /><b /><b /></i>{l}</button>)}</div></>}
      {tab === 'pings' && <><Empty small art={<Scene name="mention" width={200} />} title="Only when it matters"><p>Someone calls you, texts you, or an agent needs a yes.</p></Empty><Switch on={me.notifications} onChange={(notifications) => void act(call('settings', { notifications }))} label="Ping me" hint="A notification on your computer, only while Airflow is in the background." /></>}
      {tab === 'github' && (me.github ? <><Empty small art={<Scene name="party" width={200} />} title="GitHub is connected"><p>Your access stays on this computer. It's only used to read your repos.</p><Button kind="danger" run={() => call('githubToken', null)}>Disconnect</Button></Empty></> : <>
        <p className="muted">Public repos work without any of this. Connect GitHub to see your private ones too.</p>
        {me.githubApp ? (device ? <Empty small title={device.userCode}><p>Type this code on github.com and you're done.</p></Empty> : <Button kind="primary" run={() => call('githubLogin').then((l) => toast(`Hey ${l}, you're in`))}>Sign in with GitHub</Button>)
          : <ol className="steps"><li><i>1</i><div><b>Create a token on GitHub</b><p>Pick the repos you want, then read access to Actions, Contents, Issues and Pull requests.</p><a className="button" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Open GitHub<ExternalLink size={13} /></a></div></li>
            <li><i>2</i><div><b>Paste it here</b><form className="inline" onSubmit={(e) => e.preventDefault()}><input type="password" autoComplete="off" aria-label="Token" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} /><Button kind="primary" disabled={!token.trim()} run={() => call('githubToken', token).then((l) => { setToken(''); toast(`Hey ${l}, you're in`) })}>Connect</Button></form></div></li></ol>}</>)}
      {tab === 'wires' && <>{me.hostError && <p className="alert">Agents can't get in: {me.hostError}</p>}<Field label="Port for your agents" hint="Change it only if something else is using it. Agents that Airflow set up get the new one on their own."><input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} /></Field>
        <Field label="Relay" hint="It passes your messages along and can't read them"><CopyLine text={me.relay} /></Field></>}
      {tab === 'key' && <><Empty small art={<Scene name="sky" width={200} />} title="This key is you"><p>Save it somewhere safe. It opens your account on another computer, and there's no password reset if you lose it. Never share it.</p>{!key && <Button kind="primary" run={async () => setKey(await call('recoveryKey'))}>Show me the key</Button>}</Empty>{key && <CopyLine text={key} />}</>}
    </Dialog>
  )
}
