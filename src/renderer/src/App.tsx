import { useEffect, useState, type ReactNode } from 'react'
import { AtSign, ChevronDown, FolderGit2, Hash, Inbox, KanbanSquare, Plug, Plus, Search, Settings, Vote } from 'lucide-react'
import { activeMembers, can, type SpaceState } from '../../shared/reducer.ts'
import { act, ago, call, changed, channelsOf, conversations, go, isMine, isRequest, liveOf, nameIn, openChannel, peerOf, roomOf, spaceName, store, unread, useStore, type Conversation } from './store.ts'
import { AppMark, Avatar, Button, CopyButton, Dialog, Dot, Empty, Face, Field, Logo, TeamMark, pickAvatar } from './components/ui.tsx'
import { Chat } from './components/chat.tsx'
import { Board } from './components/board.tsx'
import { Repos } from './components/repos.tsx'
import { Connect, MyHarnesses, SpaceHarnesses } from './components/harness.tsx'
import { AppSettings, Invite, SpaceSettings } from './components/settings.tsx'

export function App(): ReactNode {
  const { ready, me, toast, link, view } = useStore()
  const [settings, setSettings] = useState(false), [adding, setAdding] = useState(false)
  useEffect(() => { document.documentElement.dataset.theme = me?.theme ?? 'system'; document.documentElement.dataset.platform = me?.platform ?? '' }, [me?.theme, me?.platform])
  const waiting = me ? conversations() : []
  const badge = waiting.reduce((n, c) => n + (c.space.kind === 'dm' ? c.unread : c.decisions), 0)
  useEffect(() => { if (me) void call('badge', badge).catch(() => {}) }, [badge, !!me])
  if (!ready) return null
  if (!me) return <><Onboarding /><Toast t={toast} /></>
  const space = view.at === 'space' ? store.spaces.get(view.space) : undefined
  return (
    <div className="app">
      <Rail waiting={waiting} onSettings={() => setSettings(true)} onAdd={() => setAdding(true)} />
      {view.at === 'space' && space ? <TeamSide s={space} /> : <HomeSide list={waiting} onAdd={() => setAdding(true)} />}
      <main>
        {view.at === 'space' && space ? <SpaceView s={space} /> : view.at === 'harnesses' ? <MyHarnesses /> : view.at === 'inbox' ? <InboxView list={waiting} onAdd={() => setAdding(true)} /> : null}
      </main>
      {settings && <AppSettings onClose={() => setSettings(false)} />}
      {adding && <Add onClose={() => setAdding(false)} />}
      {link && <OpenLink link={link} />}
      <Toast t={toast} />
    </div>
  )
}
const Toast = ({ t }: { t: typeof store.toast }): ReactNode => <div className={`toast ${t ? 'on' : ''} ${t?.bad ? 'bad' : ''}`} role="status">{t?.text}</div>

function Rail({ waiting, onSettings, onAdd }: { waiting: Conversation[]; onSettings: () => void; onAdd: () => void }): ReactNode {
  const { view, spaces, me, status } = useStore()
  const count = (id: string): number => waiting.filter((c) => c.space.id === id).reduce((n, c) => n + c.unread, 0)
  const mine = waiting.reduce((n, c) => n + (c.space.kind === 'dm' ? c.unread : 0) + c.decisions, 0)
  return (
    <nav className="rail drag" aria-label="Teams">
      <span className="brand"><AppMark size={24} /></span>
      <button title="Inbox" aria-label="Inbox" aria-current={view.at === 'inbox'} onClick={() => go({ at: 'inbox', filter: 'all', open: null })}><Inbox size={18} />{mine > 0 && <em>{mine > 99 ? '99' : mine}</em>}</button>
      <button title="Your harnesses" aria-label="Your harnesses" aria-current={view.at === 'harnesses'} onClick={() => go({ at: 'harnesses' })}><Plug size={18} /></button>
      <hr />
      {[...spaces.values()].filter((s) => s.kind === 'team').map((s) => <button key={s.id} title={s.name} aria-label={s.name} aria-current={view.at === 'space' && view.space === s.id} onClick={() => go({ at: 'space', space: s.id, tab: 'chat', channel: null })}><TeamMark name={s.name} id={s.id} size={28} />{count(s.id) > 0 && <i />}</button>)}
      <button title="Add" aria-label="Create or join a team" onClick={onAdd}><Plus size={18} /></button>
      <span className="grow" />
      {status !== 'online' && <span className="offline" title="Trying to reach the relay. You can read, not write.">{status === 'connecting' ? 'connecting' : 'offline'}</span>}
      <button title="Settings" aria-label="Settings" onClick={onSettings}><Settings size={18} /></button>
      <button title={me!.name} aria-label="Your profile" onClick={onSettings}><Face id={me!.id} avatar={me!.avatar} size={28} /></button>
    </nav>
  )
}
const Item = ({ on, onClick, icon, children, count, strong }: { on?: boolean; onClick: () => void; icon: ReactNode; children: ReactNode; count?: number | string; strong?: boolean }): ReactNode => (
  <button className={`item ${strong ? 'strong' : ''}`} aria-current={!!on} onClick={onClick}>{icon}<span>{children}</span>{count ? <em>{count}</em> : null}</button>
)
const Section = ({ title, add, addLabel, children }: { title: string; add?: () => void; addLabel?: string; children: ReactNode }): ReactNode => (
  <section><h2>{title}{add && <button className="icon boxed" aria-label={addLabel} title={addLabel} onClick={add}><Plus size={13} /></button>}</h2>{children}</section>
)

function HomeSide({ list, onAdd }: { list: Conversation[]; onAdd: () => void }): ReactNode {
  const { view, me } = useStore()
  const [connect, setConnect] = useState(false)
  const filter = view.at === 'inbox' ? view.filter : null
  const pick = (f: 'all' | 'mentions' | 'decisions'): void => go({ at: 'inbox', filter: f, open: null })
  const direct = list.filter((c) => c.space.kind === 'dm')
  return (
    <aside className="side"><header className="top drag"><h1>Inbox</h1></header><div className="scroll">
      <Item on={filter === 'all'} onClick={() => pick('all')} icon={<Inbox size={16} />} count={list.reduce((n, c) => n + c.unread, 0)}>All chats</Item>
      <Item on={filter === 'mentions'} onClick={() => pick('mentions')} icon={<AtSign size={16} />}>Mentions</Item>
      <Item on={filter === 'decisions'} onClick={() => pick('decisions')} icon={<Vote size={16} />} count={list.reduce((n, c) => n + c.decisions, 0)}>Decisions</Item>
      <Section title="Your harnesses" add={() => setConnect(true)} addLabel="Connect a harness">{me!.harnesses.map((h) => <Item key={h.id} onClick={() => go({ at: 'harnesses' })} icon={<Logo kind={h.kind} size={18} />} count={undefined}><span className="between">{h.name}<Dot state={liveOf(h.id)?.state ?? 'offline'} /></span></Item>)}{!me!.harnesses.length && <p className="hint">None connected</p>}</Section>
      <Section title="People" add={onAdd} addLabel="Add a contact">{direct.map((c) => <Item key={c.space.id} strong={c.unread > 0} on={view.at === 'inbox' && view.open?.space === c.space.id} onClick={() => openChannel(c.space.id, c.channel)} icon={<Avatar s={c.space} id={peerOf(c.space)} size={18} />} count={isRequest(c.space) ? 'new' : c.unread}>{spaceName(c.space)}</Item>)}{!direct.length && <p className="hint">Nobody yet</p>}</Section>
    </div>{connect && <Connect s={null} onClose={() => setConnect(false)} />}</aside>
  )
}
function InboxView({ list, onAdd }: { list: Conversation[]; onAdd: () => void }): ReactNode {
  const { view } = useStore()
  const [search, setSearch] = useState('')
  if (view.at !== 'inbox') return null
  const q = search.trim().toLowerCase()
  const shown = list.filter((c) => (view.filter === 'all' || (view.filter === 'mentions' ? c.mentioned : c.decisions > 0)) && (!q || `${spaceName(c.space)} ${c.space.channels[c.channel].name}`.toLowerCase().includes(q)))
  const hits = q.length > 1 ? [...store.spaces.values()].flatMap((s) => s.messages.filter((m) => !m.deleted && m.text.toLowerCase().includes(q)).slice(-20).map((m) => ({ s, m }))).sort((a, b) => b.m.ts - a.m.ts).slice(0, 30) : []
  const open = view.open ? store.spaces.get(view.open.space) : undefined
  const room = open && roomOf(open, view.open!.channel)
  return (
    <div className="split">
      <div className="convs"><header className="top drag"><label className="searchbox"><Search size={14} /><input placeholder="Search chats and messages" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} /></label></header>
        <div className="scroll">{shown.map((c) => {
          const s = c.space, busy = Object.values(s.harnesses).some((h) => h.active && liveOf(h.id)?.state === 'working' && liveOf(h.id)?.channel === c.channel)
          return <button key={c.channel} className={`conv ${c.unread ? 'strong' : ''}`} aria-current={room === c.channel} onClick={() => go({ ...view, open: { space: s.id, channel: c.channel } })}>
            <span className="pic">{s.kind === 'dm' ? <Avatar s={s} id={peerOf(s)} size={34} /> : <TeamMark name={s.name} id={s.id} size={34} />}{c.unread > 0 && <i />}</span>
            <span className="txt"><b>{s.kind === 'dm' ? spaceName(s) : <>{s.name} <span>#{s.channels[c.channel].name}</span></>}</b><small>{c.last ? `${s.kind === 'team' || isMine(c.last.author) ? `${isMine(c.last.author) ? 'You' : nameIn(s, c.last.author)}: ` : ''}${c.last.text || c.last.files[0]?.name}` : 'No messages yet'}</small></span>
            <span className="end"><Dot state={c.decisions ? 'pending' : busy ? 'working' : c.unread ? 'listening' : 'offline'} /><time>{c.last && ago(c.last.ts)}</time></span></button>
        })}
          {hits.length > 0 && <h2 className="cap">Messages</h2>}{hits.map(({ s, m }) => <button key={m.id} className="conv" onClick={() => go({ ...view, open: { space: s.id, channel: m.channel } })}><span className="pic"><Avatar s={s} id={m.author} size={34} /></span><span className="txt"><b>{nameIn(s, m.author)} <span>{s.kind === 'dm' ? '' : `#${s.channels[m.channel].name}`}</span></b><small>{m.text}</small></span><span className="end"><time>{ago(m.ts)}</time></span></button>)}
          {!shown.length && !hits.length && <Empty title={q ? 'No results' : view.filter === 'decisions' ? 'Nothing to decide' : view.filter === 'mentions' ? 'No mentions' : 'No chats yet'}>{!q && view.filter === 'all' && <button className="button" onClick={onAdd}>Create a team</button>}</Empty>}</div></div>
      {open && room ? <Chat key={room} s={open} channel={room} /> : <div className="page"><header className="top drag" /><Empty title="Pick a chat"><p>Or press the plus button to add a team or a contact.</p></Empty></div>}
    </div>
  )
}

function TeamSide({ s }: { s: SpaceState }): ReactNode {
  const { view } = useStore()
  const [settings, setSettings] = useState(false), [invite, setInvite] = useState(false), [connect, setConnect] = useState(false), [channel, setChannel] = useState(false)
  if (view.at !== 'space') return null
  const me = store.me!.id, rooms = channelsOf(s), current = roomOf(s, view.channel)
  const tab = (t: 'board' | 'repos' | 'harnesses'): void => go({ ...view, tab: t })
  const doing = Object.values(s.tasks).filter((t) => t.column === 'doing').length
  return (
    <aside className="side"><header className="top drag"><button className="team" onClick={() => setSettings(true)}><h1>{s.name}</h1><ChevronDown size={15} /></button></header><div className="scroll">
      {store.errors[s.id] && <p className="alert">{store.errors[s.id]}</p>}
      <Item on={view.tab === 'board'} onClick={() => tab('board')} icon={<KanbanSquare size={16} />} count={doing}>Board</Item>
      <Item on={view.tab === 'harnesses'} onClick={() => tab('harnesses')} icon={<Plug size={16} />}>Harnesses</Item>
      <Item on={view.tab === 'repos'} onClick={() => tab('repos')} icon={<FolderGit2 size={16} />}>Repositories</Item>
      <Section title="Channels" add={can(s, me, 'createChannels') ? () => setChannel(true) : undefined} addLabel="New channel">{rooms.map((c) => <Item key={c.id} strong={unread(s, c.id) > 0} on={view.tab === 'chat' && current === c.id} onClick={() => go({ ...view, tab: 'chat', channel: c.id })} icon={<Hash size={15} />} count={unread(s, c.id)}>{c.name}</Item>)}</Section>
      <Section title="Harnesses" add={can(s, me, 'addHarness') ? () => setConnect(true) : undefined} addLabel="Connect a harness">{Object.values(s.harnesses).filter((h) => h.active).map((h) => <Item key={h.id} onClick={() => tab('harnesses')} icon={<Logo kind={h.config.kind} size={18} />}><span className="between">{h.config.name}<Dot state={liveOf(h.id)?.state ?? 'offline'} /></span></Item>)}</Section>
      <Section title="People" add={can(s, me, 'invite') ? () => setInvite(true) : undefined} addLabel="Invite people">{activeMembers(s).map((m) => <Item key={m.id} onClick={() => { if (!isMine(m.id)) void act(call<string>('openLink', m.id)).then((id) => { if (id) openChannel(id, null) }) }} icon={<Avatar s={s} id={m.id} size={18} />} count={m.role === 'member' ? undefined : m.role}>{m.name}</Item>)}</Section>
    </div>
      {settings && <SpaceSettings s={s} onClose={() => setSettings(false)} />}{invite && <Invite s={s} onClose={() => setInvite(false)} />}{connect && <Connect s={s} onClose={() => setConnect(false)} />}{channel && <NewChannel s={s} onClose={() => setChannel(false)} />}</aside>
  )
}
function NewChannel({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  const [name, setName] = useState(''), [topic, setTopic] = useState('')
  return <Dialog title="New channel" onClose={onClose} foot={<Button kind="primary" disabled={!name.trim()} run={async () => { const id = await call<string>('publish', s.id, { type: 'channel.create', name, topic }); onClose(); go({ at: 'space', space: s.id, tab: 'chat', channel: id }) }}>Create</Button>}><Field label="Name"><input autoFocus value={name} maxLength={80} placeholder="frontend" onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, '-'))} /></Field><Field label="Topic" hint="Harnesses read it too"><input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} /></Field></Dialog>
}
function SpaceView({ s }: { s: SpaceState }): ReactNode {
  const { view } = useStore()
  if (view.at !== 'space') return null
  if (view.tab === 'board') return <Board key={s.id} s={s} />
  if (view.tab === 'repos') return <Repos key={s.id} s={s} />
  if (view.tab === 'harnesses') return <SpaceHarnesses key={s.id} s={s} />
  const channel = roomOf(s, view.channel)
  return channel ? <Chat key={channel} s={s} channel={channel} /> : <Empty title="Loading this team…" />
}

const enter = (id: string): void => openChannel(id, null)
function Add({ onClose }: { onClose: () => void }): ReactNode {
  const { me } = useStore()
  const [name, setName] = useState(''), [link, setLink] = useState('')
  return (
    <Dialog title="Add" onClose={onClose}>
      <h3>New team</h3><form className="inline" onSubmit={(e) => e.preventDefault()}><input autoFocus value={name} maxLength={80} placeholder="Team name" aria-label="Team name" onChange={(e) => setName(e.target.value)} /><Button kind="primary" disabled={!name.trim()} run={async () => { const id = await call<string>('createTeam', name); onClose(); enter(id) }}>Create</Button></form>
      <h3>Join a team or add a contact</h3><form className="inline" onSubmit={(e) => e.preventDefault()}><input value={link} placeholder="Paste a link or a contact code" aria-label="Link" onChange={(e) => setLink(e.target.value)} /><Button disabled={!link.trim()} run={async () => { const id = await call<string>('openLink', link); onClose(); enter(id) }}>Open</Button></form>
      <h3>Your contact link</h3><div className="copybox"><code>{me!.contactLink}</code><CopyButton text={me!.contactLink} /></div><p className="muted">Send it to people who should be able to write to you.</p>
    </Dialog>
  )
}
function OpenLink({ link }: { link: string }): ReactNode {
  const close = (): void => { store.link = null; void call('linkSeen'); changed() }
  const join = link.startsWith('airflow://join')
  return <Dialog title={join ? 'Join this team?' : 'Add this contact?'} onClose={close} foot={<><button className="button" onClick={close}>Cancel</button><span className="grow" /><Button kind="primary" disabled={store.status !== 'online'} run={async () => { const id = await call<string>('openLink', link); close(); enter(id) }}>{join ? 'Join' : 'Start chat'}</Button></>}><p>{join ? 'Everybody in the team will see your name and picture.' : 'They will receive a chat request from you.'}</p></Dialog>
}
function Onboarding(): ReactNode {
  const [name, setName] = useState(''), [avatar, setAvatar] = useState<string | null>(null), [more, setMore] = useState(false), [key, setKey] = useState(''), [relay, setRelay] = useState('')
  return (
    <div className="welcome drag"><form onSubmit={(e) => e.preventDefault()}>
      <AppMark size={44} /><h1>What should people call you?</h1><p>No email, no password. Your account is a key that is created on this computer.</p>
      <div className="profile">{avatar ? <img className="face" src={avatar} alt="" width={44} height={44} /> : <Face id={name || 'airflow'} size={44} />}<input autoFocus value={name} maxLength={80} placeholder="Your name" aria-label="Your name" onChange={(e) => setName(e.target.value)} /></div>
      <label className="link">Use a picture<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickAvatar(f).then(setAvatar) }} /></label>
      {more && <><Field label="Recovery key" hint="From Settings on your other computer"><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></Field><Field label="Relay" hint="Leave empty unless you host your own"><input value={relay} placeholder="wss://airflow-net.it" onChange={(e) => setRelay(e.target.value)} /></Field></>}
      <div className="row"><Button kind="primary" disabled={!name.trim()} run={() => call('onboard', name, avatar, key || null, relay || null)}>Continue</Button>{!more && <button type="button" className="link" onClick={() => setMore(true)}>I already have an account</button>}</div>
    </form></div>
  )
}
