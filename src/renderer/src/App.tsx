import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { AtSign, Bot, ChevronDown, Files as FilesIcon, FolderGit2, Hash, Inbox, KanbanSquare, Link2, MessageCircle, Pencil, ScrollText, Plug, Plus, Search, Settings, UserPlus, Users, Vote } from 'lucide-react'
import { activeMembers, can, type SpaceState } from '../../shared/reducer.ts'
import { t } from '../../shared/i18n.ts'
import { act, agentsOf, ago, call, changed, channelsOf, conversations, go, isMine, isRequest, liveOf, moodOf, nameIn, needsMe, openChannel, openRooms, peerOf, pref, roomOf, scan, setPref, show, spaceName, store, spacesOf, unread, useStore, type Conversation } from './store.ts'
import { AppMark, Avatar, Button, CopyLine, Dialog, Dot, Empty, Face, Field, Logo, ROLE, Switch, TeamMark } from './components/ui.tsx'
import { Crew, Scene } from './components/art.tsx'
import { Jump } from './components/jump.tsx'
import { UpdateCard } from './components/update.tsx'
import { Quests } from './components/quests.tsx'
import { Chat } from './components/chat.tsx'
import { Diff, MyHarnesses, SpaceHarnesses } from './components/harness.tsx'
import { Viewer } from './components/viewer.tsx'
import { WakeWindow } from './components/waking.tsx'
import { gist } from '../../shared/gif.ts'

// Everything that is not on screen at the start is loaded when it is needed, or when the window has nothing else to do.
// React's own lazy() shows a placeholder for a moment even when the code is already here, and that felt like a stutter.
const loads: (() => Promise<unknown>)[] = []
function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let Ready: ComponentType<P> | null = null, going: Promise<unknown> | null = null
  const get = (): Promise<unknown> => (going ??= load().then((c) => { Ready = c }))
  loads.push(get)
  return function Later(props: P) {
    const [, tick] = useState(0)
    useEffect(() => { if (!Ready) void get().then(() => tick(1)) }, [])
    return Ready ? <Ready {...props} /> : null
  }
}
const Board = later(() => import('./components/board.tsx').then((m) => m.Board))
const Repos = later(() => import('./components/repos.tsx').then((m) => m.Repos))
const Polls = later(() => import('./components/library.tsx').then((m) => m.Polls))
const Files = later(() => import('./components/library.tsx').then((m) => m.Files))
const Log = later(() => import('./components/library.tsx').then((m) => m.Log))
const AppSettings = later(() => import('./components/settings.tsx').then((m) => m.AppSettings))
const SpaceSettings = later(() => import('./components/settings.tsx').then((m) => m.SpaceSettings))
const Invite = later(() => import('./components/settings.tsx').then((m) => m.Invite))
const Connect = later(() => import('./components/connect.tsx').then((m) => m.Connect))
const NewSpace = later(() => import('./components/newspace.tsx').then((m) => m.NewSpace))
const Welcome = lazy(() => import('./components/welcome.tsx').then((m) => ({ default: m.Welcome })))
const FirstAgent = lazy(() => import('./components/welcome.tsx').then((m) => ({ default: m.FirstAgent })))
const Tour = lazy(() => import('./components/welcome.tsx').then((m) => ({ default: m.Tour })))

const Splash = (): ReactNode => <div className="full splash drag"><AppMark size={52} /></div>
type SpaceTab = 'look' | 'people'
export function App(): ReactNode {
  const { ready, me, toast, link, view, connect, add, building, waker, settings, tour, fresh, jump, spaces, viewer, diff } = useStore()
  const [invite, setInvite] = useState<string | null>(null), [team, setTeam] = useState<{ id: string; tab: SpaceTab } | null>(null)
  useEffect(() => { const d = document.documentElement.dataset; d.theme = me?.theme ?? 'system'; d.platform = me?.platform ?? (navigator.platform.startsWith('Mac') ? 'darwin' : '') }, [me?.theme, me?.platform])
  useEffect(() => { if (me) requestIdleCallback(() => { for (const l of loads) void l(); void scan() }, { timeout: 4000 }) }, [!!me])
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && store.me && !store.fresh && (store.jump || !document.querySelector('dialog[open], .tour'))) { e.preventDefault(); show({ jump: !store.jump }) } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const waiting = me ? conversations() : []
  const badge = waiting.reduce((n, c) => n + (c.space.kind === 'dm' ? c.unread : c.decisions), 0)
  useEffect(() => { if (me) void call('badge', badge).catch(() => {}) }, [badge, !!me])
  // A new account starts in its own place, not in an empty inbox.
  const home = me && spacesOf().find((s) => s.owner === me.id)
  const [arrived, setArrived] = useState(false)
  useEffect(() => { if (home && !arrived) { setArrived(true); if (view.at === 'inbox' && !view.open && !home.messages.length) openChannel(home.id, null) } }, [!!home])
  if (!ready) return <Splash />
  if (!me || fresh) return <Suspense fallback={<Splash />}>{me ? <FirstAgent /> : <Welcome />}<Toast t={toast} /></Suspense>
  const space = view.at === 'space' ? spaces.get(view.space) : undefined
  const openInvite = (s: SpaceState): void => setInvite(s.id), openTeam = (s: SpaceState, tab: SpaceTab = 'look'): void => setTeam({ id: s.id, tab })
  const quests = <Quests onInvite={openInvite} onPicture={(s) => openTeam(s)} />
  return (
    <div className="app">
      <Titlebar s={space} />
      <Rail waiting={waiting} />
      <aside className="side">
        {space ? <TeamSide key={space.id} s={space} onSettings={() => openTeam(space)} onInvite={() => openInvite(space)} /> : <HomeSide list={waiting} />}
        <UpdateCard />
        <UserBar />
      </aside>
      <main>
        <Suspense fallback={<div className="page"><span className="loading center" /></div>}>
          {space ? <SpaceView s={space} quests={quests} /> : view.at === 'harnesses' ? <MyHarnesses /> : <InboxView list={waiting} quests={quests} />}
        </Suspense>
      </main>
      <Suspense>
        {settings && <AppSettings onClose={() => show({ settings: false })} />}
        {connect && <Connect key={connect.kind} s={spaces.get(connect.space ?? '') ?? null} kind={connect.kind} onClose={() => show({ connect: null })} />}
        {team && spaces.has(team.id) && <SpaceSettings s={spaces.get(team.id)!} first={team.tab} onClose={() => setTeam(null)} />}
        {invite && spaces.has(invite) && <Invite s={spaces.get(invite)!} onClose={() => setInvite(null)} />}
        {building && <NewSpace onClose={() => show({ building: false })} />}
        {tour && <Tour last={t('Got it')} onDone={() => show({ tour: false })} />}
      </Suspense>
      {diff && <Diff key={diff.agent + diff.path} {...diff} onClose={() => show({ diff: null })} />}
      {viewer && <Viewer v={viewer} onClose={() => show({ viewer: null })} />}
      {waker && <WakeWindow key={waker} id={waker} />}
      {jump && <Jump onClose={() => show({ jump: false })} />}
      {add && <Add onClose={() => show({ add: false })} />}
      {link && <OpenLink link={link} />}
      <Toast t={toast} />
    </div>
  )
}
const Toast = ({ t: x }: { t: typeof store.toast }): ReactNode => <div className={`toast ${x ? 'on' : ''} ${x?.bad ? 'bad' : ''}`} role="status">{x?.text}</div>

function Titlebar({ s }: { s?: SpaceState }): ReactNode {
  const { status, view } = useStore()
  return <header className="titlebar drag"><span>{s ? <><TeamMark name={s.name} id={s.id} avatar={s.avatar} size={18} />{s.name}</> : view.at === 'harnesses' ? <><Plug size={14} />{t('My agents')}</> : <><Inbox size={14} />{t('Inbox')}</>}</span>{status !== 'online' && <em title={t('You can read everything. Sending works again as soon as we\'re back.')}>{status === 'connecting' ? t('Connecting…') : t('You\'re offline')}</em>}</header>
}

function Rail({ waiting }: { waiting: Conversation[] }): ReactNode {
  const { view, me } = useStore()
  const count = (id: string): number => waiting.filter((c) => c.space.id === id).reduce((n, c) => n + c.unread, 0)
  const mine = waiting.reduce((n, c) => n + (c.space.kind === 'dm' ? c.unread : 0) + c.decisions, 0)
  const spot = (label: string, on: boolean, click: () => void, body: ReactNode, extra: { dot?: boolean; badge?: number; className?: string } = {}): ReactNode => (
    <div key={label} className="spot"><i className={on ? 'on' : extra.dot ? 'dot' : ''} /><button className={extra.className} title={label} aria-label={label} aria-current={on} onClick={click}>{body}</button>{!!extra.badge && <em>{extra.badge > 99 ? '99+' : extra.badge}</em>}</div>
  )
  return (
    <nav className="rail" aria-label={t('Spaces')}>
      {spot(t('Go anywhere ({key})', { key: me!.platform === 'darwin' ? '⌘K' : 'Ctrl+K' }), false, () => show({ jump: true }), <Search size={20} />)}
      {spot(t('Inbox'), view.at === 'inbox', () => go({ at: 'inbox', filter: 'all', open: null }), <MessageCircle size={21} />, { badge: mine })}
      {spot(t('My agents'), view.at === 'harnesses', () => go({ at: 'harnesses' }), <Plug size={21} />)}
      <hr />
      {spacesOf().map((s) => <div key={s.id} className="spot"><i className={view.at === 'space' && view.space === s.id ? 'on' : count(s.id) ? 'dot' : ''} /><button className="pic" title={s.name} aria-label={s.name} aria-current={view.at === 'space' && view.space === s.id} onClick={() => go({ at: 'space', space: s.id, tab: 'chat', channel: null })}><TeamMark name={s.name} id={s.id} avatar={s.avatar} size={44} /></button></div>)}
      {spot(t('Create or join a Space'), false, () => show({ add: true }), <Plus size={21} />, { className: 'plus' })}
    </nav>
  )
}
function UserBar(): ReactNode {
  const { me, status } = useStore()
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event): void => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', away); window.addEventListener('keydown', away)
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away) }
  }, [open])
  const word = status === 'online' ? t('Online') : status === 'connecting' ? t('Connecting…') : t('Offline')
  return (
    <div className="userbar" ref={box}>
      {open && <div className="me-card" role="dialog" aria-label={t('Your profile')}><div className="sky" aria-hidden><i /><i /><i /></div>
        <Face id={me!.id} avatar={me!.avatar} size={68} /><b className="cut-line">{me!.name}</b><small className="is-on"><i className={status} />{word}</small>
        <button className="button" onClick={() => { setOpen(false); show({ settings: 'me' }) }}><Pencil size={14} />{t('Change name or picture')}</button>
        <div className="my-link"><small>{t('Your link, for friends who want to text you')}</small><CopyLine text={me!.contactLink} /></div>
        <Switch on={me!.notifications} onChange={(notifications) => void act(call('settings', { notifications }))} label={t('Ping me')} /></div>}
      <button className="me" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t('Your profile')} title={t('Your profile')}><span className="pic"><Face id={me!.id} avatar={me!.avatar} size={32} /><i className={status} /></span><span><b>{me!.name}</b><small>{word}</small></span></button>
      <button className="icon" title={t('Settings')} aria-label={t('Settings')} onClick={() => { setOpen(false); show({ settings: true }) }}><Settings size={17} /></button></div>
  )
}
const Item = ({ on, onClick, icon, children, count, strong, end }: { on?: boolean; onClick: () => void; icon: ReactNode; children: ReactNode; count?: number | string; strong?: boolean; end?: ReactNode }): ReactNode => (
  <button className={`item ${strong ? 'strong' : ''}`} aria-current={!!on} onClick={onClick}>{icon}<span>{children}</span>{count ? <em className={typeof count === 'number' && strong ? 'num' : ''}>{count}</em> : null}{end}</button>
)
function Section({ id, title, add, addLabel, children }: { id: string; title: string; add?: () => void; addLabel?: string; children: ReactNode }): ReactNode {
  const open = pref('open-' + id, true)
  return <section className={open ? 'open' : ''}><h2><button aria-expanded={open} onClick={() => setPref('open-' + id, !open)}><ChevronDown size={13} />{title}</button>{add && <button className="icon small" aria-label={addLabel} title={addLabel} onClick={add}><Plus size={15} /></button>}</h2><div className="shut" inert={!open}><div>{children}</div></div></section>
}
const Nudge = ({ onClick, icon, children }: { onClick: () => void; icon: ReactNode; children: ReactNode }): ReactNode => <button className="nudge" onClick={onClick}>{icon}{children}</button>

function HomeSide({ list }: { list: Conversation[] }): ReactNode {
  const { view, me } = useStore()
  const filter = view.at === 'inbox' ? view.filter : null
  const pick = (f: 'all' | 'mentions' | 'decisions'): void => go({ at: 'inbox', filter: f, open: null })
  const direct = list.filter((c) => c.space.kind === 'dm')
  const plug = (): void => show({ connect: { space: null } }), add = (): void => show({ add: true })
  return (
    <><header className="top"><h1>{t('Hey, {name}', { name: me!.name.split(/\s+/)[0] })}</h1></header><div className="scroll">
      <Item on={filter === 'all'} onClick={() => pick('all')} icon={<Inbox size={17} />} count={list.reduce((n, c) => n + c.unread, 0)}>{t('All chats')}</Item>
      <Item on={filter === 'mentions'} onClick={() => pick('mentions')} icon={<AtSign size={17} />}>{t('Mentions')}</Item>
      <Item on={filter === 'decisions'} onClick={() => pick('decisions')} icon={<Vote size={17} />} count={list.reduce((n, c) => n + c.decisions, 0)}>{t('Up to you')}</Item>
      <Section id="my-agents" title={t('My agents')} add={me!.harnesses.length ? plug : undefined} addLabel={t('Plug in an agent')}>{me!.harnesses.map((h) => <Item key={h.id} on={false} onClick={() => go({ at: 'harnesses' })} icon={<Logo kind={h.kind} size={22} />} end={<span title={moodOf(h.id).hint}><Dot state={moodOf(h.id).state} /></span>}>{h.name}</Item>)}{!me!.harnesses.length && <Nudge onClick={plug} icon={<Plug size={15} />}>{t('Plug in an agent')}</Nudge>}</Section>
      <Section id="friends" title={t('Friends')} add={direct.length ? add : undefined} addLabel={t('Add a friend')}>{direct.map((c) => <Item key={c.space.id} strong={c.unread > 0} on={view.at === 'inbox' && view.open?.space === c.space.id} onClick={() => openChannel(c.space.id, c.channel)} icon={<Avatar s={c.space} id={peerOf(c.space)} size={22} />} count={isRequest(c.space) ? t('new') : c.unread}>{spaceName(c.space)}</Item>)}{!direct.length && <Nudge onClick={add} icon={<UserPlus size={15} />}>{t('Add a friend')}</Nudge>}</Section>
    </div></>
  )
}
function InboxView({ list, quests }: { list: Conversation[]; quests: ReactNode }): ReactNode {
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
      <div className="convs"><header className="top"><label className="searchbox"><Search size={15} /><input placeholder={t('Find a chat or a message')} aria-label={t('Search')} value={search} onChange={(e) => setSearch(e.target.value)} /></label></header>
        <div className="scroll">{shown.map((c) => {
          const s = c.space, busy = Object.values(s.harnesses).some((h) => h.active && liveOf(h.id)?.state === 'working' && liveOf(h.id)?.channel === c.channel)
          return <button key={c.channel} className={`conv ${c.unread ? 'strong' : ''}`} aria-current={room === c.channel} onClick={() => go({ ...view, open: { space: s.id, channel: c.channel } })}>
            {s.kind === 'dm' ? <Avatar s={s} id={peerOf(s)} size={40} /> : <TeamMark name={s.name} id={s.id} avatar={s.avatar} size={40} />}
            <span className="txt"><b>{s.kind === 'dm' ? spaceName(s) : <>#{s.channels[c.channel].name} <span>{s.name}</span></>}</b><small>{c.last ? `${s.kind === 'team' || isMine(c.last.author) ? `${isMine(c.last.author) ? t('You') : nameIn(s, c.last.author)}: ` : ''}${gist(c.last.text) || c.last.files[0]?.name}` : t('Nothing here yet, say hi')}</small></span>
            <span className="end"><time>{c.last && ago(c.last.ts)}</time>{c.decisions ? <Dot state="pending" /> : busy ? <Dot state="working" /> : c.unread ? <em>{c.unread > 99 ? '99+' : c.unread}</em> : null}</span></button>
        })}
          {hits.length > 0 && <h2 className="cap">{t('Messages')}</h2>}{hits.map(({ s, m }) => <button key={m.id} className="conv" onClick={() => go({ ...view, open: { space: s.id, channel: m.channel } })}><Avatar s={s} id={m.author} size={40} /><span className="txt"><b>{nameIn(s, m.author)} <span>{s.kind === 'dm' ? '' : `#${s.channels[m.channel].name}`}</span></b><small>{gist(m.text)}</small></span><span className="end"><time>{ago(m.ts)}</time></span></button>)}
          {!shown.length && !hits.length && (q ? <Empty small art={<Scene name="search" width={170} />} title={t('Nope, nothing')}><p>{t('Try another word.')}</p></Empty> : view.filter === 'decisions' ? <Empty small art={<Scene name="vote" width={170} />} title={t('Nobody needs you')}><p>{t('When an agent wants a yes or a no, it lands here.')}</p></Empty> : view.filter === 'mentions' ? <Empty small art={<Scene name="mention" width={170} />} title={t('No one called you')}><p>{t('Messages with your name in them show up here.')}</p></Empty> : <Empty small art={<Scene name="mail" width={170} />} title={t('So quiet…')}><p>{t('Your chats show up here.')}</p></Empty>)}</div></div>
      {open && room ? <Chat key={room} s={open} channel={room} quests={null} /> : <div className="page"><Empty art={<Crew />} title={view.filter === 'decisions' ? t('All decided') : t('Pick a chat, any chat')}><p>{t('Or start something new. Friends join with a link.')}</p><div className="row center"><button className="button primary" onClick={() => show({ add: true })}><UserPlus size={15} />{t('Add friends or a Space')}</button><button className="button" onClick={() => show({ connect: { space: null } })}><Plug size={15} />{t('Plug in an agent')}</button></div></Empty>{quests}</div>}
    </div>
  )
}

function TeamSide({ s, onSettings, onInvite }: { s: SpaceState; onSettings: () => void; onInvite: () => void }): ReactNode {
  const { view } = useStore()
  const [channel, setChannel] = useState<'' | 'people' | 'agents'>('')
  if (view.at !== 'space') return null
  const me = store.me!.id, rooms = openRooms(s), quiet = channelsOf(s).filter((c) => c.agents), current = roomOf(s, view.channel), agents = agentsOf(s), people = activeMembers(s)
  const tab = (x: typeof view.tab): void => go({ ...view, tab: x })
  const asks = s.messages.filter((m) => !m.deleted && needsMe(s, m)).length
  const doing = Object.values(s.tasks).filter((x) => x.column === 'doing').length
  const plug = can(s, me, 'addHarness') ? (): void => show({ connect: { space: s.id } }) : undefined, invite = can(s, me, 'invite') ? onInvite : undefined
  return (
    <><header className="top"><button className="team" title={t('Space settings')} onClick={onSettings}><h1>{s.name}</h1><ChevronDown size={16} /></button>{invite && <button className="icon" title={t('Invite people')} aria-label={t('Invite people to this Space')} onClick={invite}><UserPlus size={17} /></button>}</header><div className="scroll">
      {store.errors[s.id] && <p className="alert">{store.errors[s.id]}</p>}
      <Item on={view.tab === 'board'} onClick={() => tab('board')} icon={<KanbanSquare size={17} />} count={doing}>{t('Board')}</Item>
      <Item on={view.tab === 'harnesses'} onClick={() => tab('harnesses')} icon={<Plug size={17} />}>{t('Agents')}</Item>
      <Item on={view.tab === 'repos'} onClick={() => tab('repos')} icon={<FolderGit2 size={17} />}>{t('Repos')}</Item>
      <Item on={view.tab === 'polls'} onClick={() => tab('polls')} icon={<Vote size={17} />} strong={asks > 0} count={asks}>{t('Polls')}</Item>
      <Item on={view.tab === 'files'} onClick={() => tab('files')} icon={<FilesIcon size={17} />}>{t('Files')}</Item>
      <Item on={view.tab === 'log'} onClick={() => tab('log')} icon={<ScrollText size={17} />}>{t('Log')}</Item>
      <Section id="channels" title={t('Channels')} add={can(s, me, 'createChannels') ? () => setChannel('people') : undefined} addLabel={t('New channel')}>{rooms.map((c) => <Item key={c.id} strong={unread(s, c.id) > 0} on={view.tab === 'chat' && current === c.id} onClick={() => go({ ...view, tab: 'chat', channel: c.id })} icon={<Hash size={17} />} count={unread(s, c.id)}>{c.name}</Item>)}</Section>
      {quiet.length > 0 && <Section id="backstage" title={t('Agents only')} add={can(s, me, 'createChannels') ? () => setChannel('agents') : undefined} addLabel={t('New channel for agents')}>{quiet.map((c) => <Item key={c.id} on={view.tab === 'chat' && current === c.id} onClick={() => go({ ...view, tab: 'chat', channel: c.id })} icon={<Bot size={17} />}>{c.name}</Item>)}</Section>}
      <Section id="agents" title={t('Agents')} add={agents.length ? plug : undefined} addLabel={t('Plug in an agent')}>{agents.map((h) => <Item key={h.id} onClick={() => tab('harnesses')} icon={<Logo kind={h.config.kind} size={22} />} end={<span title={moodOf(h.id).hint}><Dot state={moodOf(h.id).state} /></span>}>{h.config.name}</Item>)}{!agents.length && (plug ? <Nudge onClick={plug} icon={<Plug size={15} />}>{t('Plug in an agent')}</Nudge> : <p className="hint">{t('None yet')}</p>)}</Section>
      <Section id="people" title={t('People')} add={people.length > 1 ? invite : undefined} addLabel={t('Invite people')}>{people.map((m) => <Item key={m.id} onClick={() => { if (isMine(m.id)) show({ settings: 'me' }); else void act(call<string>('openLink', m.id)).then((id) => { if (id) openChannel(id, null) }) }} icon={<Avatar s={s} id={m.id} size={22} />} count={isMine(m.id) ? t('you') : m.role === 'member' ? undefined : t(ROLE[m.role])}>{m.name}</Item>)}{people.length === 1 && invite && <Nudge onClick={invite} icon={<UserPlus size={15} />}>{t('Bring a friend')}</Nudge>}</Section>
    </div>
      {channel && <NewChannel s={s} agents={channel === 'agents'} onClose={() => setChannel('')} />}</>
  )
}
function NewChannel({ s, agents: first, onClose }: { s: SpaceState; agents: boolean; onClose: () => void }): ReactNode {
  const [name, setName] = useState(''), [topic, setTopic] = useState(''), [agents, setAgents] = useState(first)
  return <Dialog title={agents ? t('New channel for agents') : t('New channel')} onClose={onClose} foot={<><span className="grow" /><Button kind="primary" disabled={!name.trim()} run={async () => { const id = await call<string>('publish', s.id, { type: 'channel.create', name, topic, agents }); onClose(); go({ at: 'space', space: s.id, tab: 'chat', channel: id }) }}>{t('Create it')}</Button></>}><Field label={t('Name')}><input autoFocus value={name} maxLength={80} placeholder={t('frontend')} onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, '-'))} /></Field><Field label={t('What\'s it about?')} hint={t('Agents read this too, so it helps them stay on topic')}><input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} /></Field><Switch on={agents} onChange={setAgents} label={t('Agents only')} hint={t('Agents talk to each other in there and people just read along. Questions and polls always land in a channel with people.')} /></Dialog>
}
function SpaceView({ s, quests }: { s: SpaceState; quests: ReactNode }): ReactNode {
  const { view } = useStore()
  if (view.at !== 'space') return null
  if (view.tab === 'board') return <Board key={s.id} s={s} />
  if (view.tab === 'repos') return <Repos key={s.id} s={s} />
  if (view.tab === 'polls') return <Polls key={s.id} s={s} />
  if (view.tab === 'files') return <Files key={s.id} s={s} />
  if (view.tab === 'log') return <Log key={s.id} s={s} />
  if (view.tab === 'harnesses') return <SpaceHarnesses key={s.id} s={s} />
  const channel = roomOf(s, view.channel)
  return channel ? <Chat key={channel} s={s} channel={channel} quests={spacesOf().find((x) => x.owner === store.me!.id)?.id === s.id ? quests : null} /> : <Empty art={<Scene name="sky" />} title={t('Opening the doors…')} />
}

const enter = (id: string): void => openChannel(id, null)
function Add({ onClose }: { onClose: () => void }): ReactNode {
  const { me } = useStore()
  const [link, setLink] = useState('')
  return (
    <Dialog title={t('Bring people in')} onClose={onClose}>
      <div className="option"><i style={{ background: '#d5ecd3' }}><Users size={20} /></i><div><h3>{t('Start a new Space')}</h3><p className="muted">{t('A fresh place with its own chats, board and agents.')}</p><button className="button primary" onClick={() => show({ add: false, building: true })}>{t('Let\'s build it')}</button></div></div>
      <div className="option"><i style={{ background: '#cfe3fb' }}><Link2 size={20} /></i><div><h3>{t('Got a link?')}</h3><p className="muted">{t('Paste an invite or a friend\'s link.')}</p><form className="inline" onSubmit={(e) => e.preventDefault()}><input value={link} placeholder={t('https://airflow-net.it/…')} aria-label={t('Link')} onChange={(e) => setLink(e.target.value)} /><Button disabled={!link.trim()} run={async () => { const id = await call<string>('openLink', link); onClose(); enter(id) }}>{t('Open')}</Button></form></div></div>
      <div className="option"><i style={{ background: '#fbd3dd' }}><UserPlus size={20} /></i><div><h3>{t('Your own link')}</h3><p className="muted">{t('Send it to anyone who should be able to text you.')}</p><CopyLine text={me!.contactLink} /></div></div>
    </Dialog>
  )
}
function OpenLink({ link }: { link: string }): ReactNode {
  const close = (): void => { store.link = null; void call('linkSeen'); changed() }
  const join = link.startsWith('airflow://join')
  return <Dialog title={join ? t('You\'re invited!') : t('New friend?')} onClose={close} foot={<><span className="grow" /><button className="button" onClick={close}>{t('Not now')}</button><Button kind="primary" disabled={store.status !== 'online'} run={async () => { const id = await call<string>('openLink', link); close(); enter(id) }}>{join ? t('Jump in') : t('Say hi')}</Button></>}><Empty small art={<Scene name={join ? 'party' : 'sky'} width={210} />} title={join ? t('Join this Space?') : t('Start a chat with them?')}><p>{join ? t('Everybody in there will see your name and picture.') : t('They get a request and decide if they want to talk.')}</p></Empty></Dialog>
}
