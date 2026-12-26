import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Bot, Cable, Camera, Clapperboard, ExternalLink, Hash, Image, KeyRound, Palette, Play, Settings2, UserRound, Users, Vote } from 'lucide-react'
import { LANGUAGES, plural, t, type Language } from '../../../shared/i18n.ts'
import { CAPABILITIES, type DecisionRule, type Policy, type Settings } from '../../../shared/events.ts'
import { activeMembers, atLeast, can, votesNeeded, type SpaceState } from '../../../shared/reducer.ts'
import { act, call, channelsOf, isMine, publish, show, store, toast, useStore } from '../store.ts'
import { PolicyEditor } from './connect.tsx'
import { Scene } from './art.tsx'
import { Avatar, Button, Choice, CopyLine, Dialog, Empty, Face, Field, GitHubMark, PicturePick, ROLE, Switch, Tabs, TeamMark } from './ui.tsx'

function Rule({ title, value, onChange, people, approval, disabled }: { title: string; value: DecisionRule; onChange: (r: DecisionRule) => void; people: number; approval?: boolean; disabled: boolean }): ReactNode {
  const n = votesNeeded(value, people)
  return (
    <div className="rule"><h3>{title}</h3>
      <Choice label={title} disabled={disabled} value={value.mode} options={[['first', t('First vote')], ['quorum', t('A set number')], ['majority', t('Majority')]]} onChange={(mode) => onChange({ ...value, mode })} />
      {value.mode === 'quorum' && <Field label={t('How many votes?')}><input type="number" min={1} max={100} disabled={disabled} value={value.quorum} onChange={(e) => onChange({ ...value, quorum: Math.min(100, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>}
      <Field label={t('Who gets to vote?')}><select disabled={disabled} value={value.voters} onChange={(e) => onChange({ ...value, voters: e.target.value as DecisionRule['voters'] })}>{approval && <option value="harness-owner">{t('Whoever owns the agent')}</option>}<option value="member">{t('Everybody')}</option><option value="moderator">{t('Moderators')}</option><option value="admin">{t('Admins')}</option><option value="owner">{t('Owner of the Space')}</option></select></Field>
      <small>{value.voters === 'harness-owner' ? t('Whoever plugged the agent in decides.') : approval ? plural(n, 'With the people here today, {n} yes is enough. A single no stops it.', 'With the people here today, {n} yeses are enough. A single no stops it.') : plural(n, 'With the people here today, {n} vote settles it.', 'With the people here today, {n} votes for the same option settle it.')}</small></div>
  )
}
const PERMS: [keyof Settings['perms'], string, string][] = [['createChannels', 'Create and edit channels', 'Names, topics, archiving'], ['invite', 'Invite people', 'Make links to join this Space'], ['addHarness', 'Plug in agents', 'Bring their own agents in here'], ['linkRepos', 'Add repos', 'The ones everybody sees in Repos'], ['createPolls', 'Start polls', 'Ask everybody to choose']]
/** What each role may do, from the bottom up. */
const ROLES = [['guest', 'Reads and chats. Nothing else'], ['member', 'Everything the Space allows to everybody'], ['moderator', 'Keeps the chat tidy: deletes messages, closes polls, unplugs agents'], ['admin', 'Changes the rules, the roles and who is in']] as const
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
    <Dialog size="tabs" title={t(TEAM_TABS.find((x) => x[0] === tab)![1])} onClose={onClose} nav={<><h2><TeamMark name={s.name} id={s.id} avatar={s.avatar} size={22} /><span>{s.name}</span></h2><Tabs value={tab} tabs={TEAM_TABS} onChange={setTab} /></>}
      foot={admin && dirty && <><span className="muted">{t('You changed something')}</span><span className="grow" /><button className="button" onClick={undo}>{t('Undo')}</button><Button kind="primary" disabled={!name.trim()} run={() => call('publish', s.id, { type: 'space.update', name, settings: c, ...(avatar !== s.avatar ? { avatar } : {}) }).then(() => toast('Saved'))}>{t('Save')}</Button></>}>
      {!admin && tab !== 'people' && <p className="alert">{t('Only admins can change this. Ask nicely.')}</p>}
      {tab === 'look' && <>
        <div className="profile">{admin ? <PicturePick className="bigface" onPick={setAvatar}><TeamMark name={name || '?'} id={s.id} avatar={avatar} size={88} /><span><Camera size={15} /></span></PicturePick> : <TeamMark name={s.name} id={s.id} avatar={s.avatar} size={88} />}<div>{admin && <PicturePick onPick={setAvatar}>{t('Change picture')}</PicturePick>}{admin && avatar && <button className="link" onClick={() => setAvatar(null)}>{t('Back to the letter')}</button>}</div></div>
        <Field label={t('Space name')}><input disabled={!admin} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="danger-zone"><h3>{owner ? t('Delete this Space') : t('Leave this Space')}</h3><p className="muted">{owner ? t('Wipes every message and file from the relay, for everybody. There\'s no undo.') : t('You\'ll need a new invite to come back.')}</p>
          {sure === null ? <button className="button danger" onClick={() => setSure('')}>{owner ? t('Delete it') : t('Leave')}</button> : <form className="inline" onSubmit={(e) => e.preventDefault()}><input autoFocus placeholder={t('Type {name} to confirm', { name: s.name })} aria-label={t('Type {name} to confirm', { name: s.name })} value={sure} onChange={(e) => setSure(e.target.value)} /><Button kind="danger" disabled={sure !== s.name} run={() => call('leave', s.id).then(onClose)}>{owner ? t('Delete for good') : t('Bye')}</Button></form>}</div></>}
      {tab === 'people' && <>{can(s, me, 'invite') && <button className="button primary" onClick={() => setInvite(true)}>{t('Invite people')}</button>}
        <div className="people">{activeMembers(s).map((m) => <div key={m.id}><Avatar s={s} id={m.id} size={34} /><span>{m.name}{isMine(m.id) && ` (${t('you')})`}{(isMine(m.id) || !admin || m.role === 'owner') && <small>{t(ROLE[m.role])}</small>}</span>
          {admin && !isMine(m.id) && m.role !== 'owner' && (owner || m.role !== 'admin') && <select aria-label={t('Role of {name}', { name: m.name })} value={m.role} onChange={(e) => void act(call('setRole', s.id, m.id, e.target.value))}>{ROLES.filter(([r]) => owner || r !== 'admin').map(([r]) => <option key={r} value={r}>{t(ROLE[r])}</option>)}</select>}
          {admin && !isMine(m.id) && m.role !== 'owner' && (owner || m.role !== 'admin') && <Button kind="danger" run={() => call('removeMember', s.id, m.id)}>{t('Remove')}</Button>}</div>)}</div>
        <dl className="roles">{ROLES.map(([r, text]) => <div key={r}><dt><span className={`role ${r}`}>{t(ROLE[r])}</span></dt><dd>{t(text)}</dd></div>)}</dl>
        <p className="muted">{t('Removing someone changes the encryption key and cancels open invites. They keep what they already got.')}</p></>}
      {tab === 'rights' && <div className="policy">{PERMS.map(([k, l, hint]) => <div key={k}><span>{t(l)}<small>{t(hint)}</small></span><Choice label={t(l)} disabled={!admin} value={c.perms[k]} options={[['member', t('Everybody')], ['moderator', t('Moderators')], ['admin', t('Admins')], ['owner', t('Owner')]]} onChange={(v) => setC({ ...c, perms: { ...c.perms, [k]: v } })} /></div>)}</div>}
      {tab === 'decisions' && <><Rule title={t('Polls')} disabled={!admin} people={n} value={c.polls} onChange={(polls) => setC({ ...c, polls })} /><Rule title={t('When an agent asks for permission')} approval disabled={!admin} people={n} value={c.approvals} onChange={(approvals) => setC({ ...c, approvals })} /><p className="muted">{t('A shared vote only counts for agents whose owner is fine with it. Polls that are already open keep their old rule.')}</p></>}
      {tab === 'agents' && <><p className="muted">{t('The minimum for every agent in here. Owners can be stricter, never looser.')}</p><PolicyEditor disabled={!admin} value={c.harness.policy} onChange={(policy) => setC({ ...c, harness: { ...c.harness, policy } })} />
        <button className="link" disabled={!admin} onClick={() => setC({ ...c, harness: { ...c.harness, policy: Object.fromEntries(CAPABILITIES.map((k) => [k, 'ask'])) as Policy } })}>{t('Make them ask for everything')}</button>
        <h3>{t('In the chat they can')}</h3><Switch disabled={!admin} on={c.harness.tasks} onChange={(tasks) => setC({ ...c, harness: { ...c.harness, tasks } })} label={t('Keep the board up to date')} hint={t('They add cards and move them on their own. Off, the board stays still.')} /><Switch disabled={!admin} on={c.harness.polls} onChange={(polls) => setC({ ...c, harness: { ...c.harness, polls } })} label={t('Start polls')} hint={t('Asking for permission always works.')} /><Switch disabled={!admin} on={c.harness.files} onChange={(files) => setC({ ...c, harness: { ...c.harness, files } })} label={t('Send files')} hint={t('Screenshots, reports, documents. Only from their project or temporary folder.')} /></>}
      {tab === 'channels' && <Channels s={s} />}
      {invite && <Invite s={s} onClose={() => setInvite(false)} />}
    </Dialog>
  )
}
function Channels({ s }: { s: SpaceState }): ReactNode {
  const allowed = can(s, store.me!.id, 'createChannels'), rooms = channelsOf(s)
  return <div className="people">{rooms.map((c) => <form key={c.id} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void publish(s.id, { type: 'channel.update', channel: c.id, name: String(f.get('name')), topic: String(f.get('topic')) }).then((ok) => { if (ok) toast('Saved') }) }}><span className="logo-spot" title={c.agents ? t('Agents only') : undefined}>{c.agents ? <Bot size={17} /> : <Hash size={17} />}</span><input name="name" aria-label={t('Name')} defaultValue={c.name} disabled={!allowed} required maxLength={80} /><input name="topic" aria-label={t('Topic')} defaultValue={c.topic} placeholder={t('What\'s it about?')} disabled={!allowed} maxLength={300} />{allowed && <><button className="button">{t('Save')}</button>{rooms.filter((x) => x.agents === c.agents).length > 1 && <Button kind="danger" run={() => call('publish', s.id, { type: 'channel.update', channel: c.id, archived: true })}>{t('Archive')}</Button>}</>}</form>)}</div>
}
export function Invite({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  const [hours, setHours] = useState('24'), [uses, setUses] = useState('1'), [link, setLink] = useState('')
  return (
    <Dialog title={t('Bring people to {name}', { name: s.name })} onClose={onClose} foot={<><span className="grow" />{link ? <button className="button primary" onClick={onClose}>{t('Done')}</button> : <Button kind="primary" run={async () => setLink(await call('invite', s.id, Number(hours), Number(uses)))}>{t('Make a link')}</Button>}</>}>
      <Empty small art={<Scene name={link ? 'party' : 'sky'} width={200} />} title={link ? t('Here\'s your link!') : t('One link and they\'re in')}><p>{link ? t('Send it in private: whoever has it can join and read everything from the start.') : t('They need Airflow on their computer. The link does the rest.')}</p></Empty>
      {link ? <CopyLine text={link} />
        : <div className="two"><Field label={t('Works for')}><select value={hours} onChange={(e) => setHours(e.target.value)}><option value="1">{t('1 hour')}</option><option value="24">{t('1 day')}</option><option value="168">{t('7 days')}</option></select></Field><Field label={t('How many people?')}><select value={uses} onChange={(e) => setUses(e.target.value)}><option value="1">{t('Just one')}</option><option value="5">{t('Up to 5')}</option><option value="25">{t('Up to 25')}</option></select></Field></div>}
    </Dialog>
  )
}

const APP_TABS = [['me', 'Me', <UserRound size={16} />], ['look', 'Look', <Palette size={16} />], ['pings', 'Pings', <Bell size={16} />], ['github', 'GitHub', <GitHubMark size={16} />], ['gifs', 'GIFs', <Clapperboard size={16} />], ['wires', 'Connection', <Cable size={16} />], ['key', 'Recovery key', <KeyRound size={16} />]] as const
export function AppSettings({ onClose }: { onClose: () => void }): ReactNode {
  const { me: m, device, settings } = useStore()
  const me = m!
  const [tab, setTab] = useState<(typeof APP_TABS)[number][0]>(typeof settings === 'string' ? settings : 'look')
  const [name, setName] = useState(me.name), [avatar, setAvatar] = useState(me.avatar), [token, setToken] = useState(''), [port, setPort] = useState(String(me.port)), [key, setKey] = useState(''), [gif, setGif] = useState(''), [cli, setCli] = useState(false)
  useEffect(() => { void call<boolean>('hasGithubCli').then(setCli, () => {}); return () => { store.device = null } }, [])
  const dirty = name !== me.name || avatar !== me.avatar, moved = Number(port) !== me.port
  return (
    <Dialog size="tabs" title={t(APP_TABS.find((x) => x[0] === tab)![1])} onClose={onClose} nav={<><h2><span>{t('Settings')}</span></h2><Tabs value={tab} tabs={APP_TABS} onChange={setTab} /><span className="grow" /><button className="navlink" onClick={() => { onClose(); show({ tour: true }) }}><Play size={14} />{t('Replay the intro')}</button><small>{`Airflow ${me.version}`}</small></>}
      foot={tab === 'me' && dirty ? <><span className="muted">{t('You changed something')}</span><span className="grow" /><button className="button" onClick={() => { setName(me.name); setAvatar(me.avatar) }}>{t('Undo')}</button><Button kind="primary" disabled={!name.trim()} run={() => call('profile', name.trim(), avatar).then(() => toast('Looking good'))}>{t('Save')}</Button></>
        : tab === 'wires' && moved ? <><span className="grow" /><Button kind="primary" disabled={!(Number(port) >= 1024 && Number(port) <= 65535)} run={() => call('settings', { port: Number(port) }).then(() => toast('Moved. Restart agents that are running'))}>{t('Use this port')}</Button></> : null}>
      {tab === 'me' && <><div className="profile"><PicturePick className="bigface" onPick={setAvatar}><Face id={me.id} avatar={avatar} size={88} /><span><Camera size={15} /></span></PicturePick><div><PicturePick onPick={setAvatar}>{t('Change picture')}</PicturePick>{avatar && <button className="link" onClick={() => setAvatar(null)}>{t('Back to the doodle')}</button>}</div></div>
        <Field label={t('Your name')}><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('Your link')} hint={t('Anyone with it can send you a chat request')}><CopyLine text={me.contactLink} /></Field></>}
      {tab === 'look' && <><div className="themes" role="radiogroup" aria-label={t('Theme')}>{([['system', 'Same as my computer'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={me.theme === k} onClick={() => void act(call('settings', { theme: k }))}><i className={k}><b /><b /><b /></i>{t(l)}</button>)}</div>
        <Field label={t('Language')}><select value={me.language} onChange={(e) => void act(call('settings', { language: e.target.value as Language }))}><option value="system">{t('Same as my computer')}</option>{Object.entries(LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></>}
      {tab === 'pings' && <><Switch on={me.notifications} onChange={(notifications) => void act(call('settings', { notifications }))} label={t('Ping me')} hint={t('A notification on your computer, only while Airflow is in the background.')} /><Empty small art={<Scene name="mention" width={200} />} title={t('Only when it matters')}><p>{t('Someone calls you, texts you, or an agent needs a yes.')}</p></Empty></>}
      {tab === 'github' && (me.github ? <><Empty small art={<Scene name="party" width={200} />} title={t('GitHub is connected')}><p>{t('Your access stays on this computer. It\'s only used to read your repos.')}</p><Button kind="danger" run={() => call('githubToken', null)}>{t('Disconnect')}</Button></Empty></> : <>
        <p className="muted">{t('Public repos work without any of this. Connect GitHub to pick from your own list and see your private ones too.')}</p>
        {cli && <div className="launch"><GitHubMark size={34} /><div><b>{t('You\'re already signed in on this computer')}</b><p>{t('Airflow can use the login of GitHub\'s command line tool. Your repos show up right away.')}</p></div><Button kind="primary" run={() => call<string>('githubCli').then((l) => toast(t('Hey {name}, you\'re in', { name: l })))}>{t('Use my GitHub login')}</Button></div>}
        {me.githubApp ? (device ? <Empty small title={device.userCode}><p>{t('Type this code on github.com and you\'re done.')}</p></Empty> : <Button kind="primary" run={() => call<string>('githubLogin').then((l) => toast(t('Hey {name}, you\'re in', { name: l })))}>{t('Sign in with GitHub')}</Button>)
          : <ol className="steps"><li><i>1</i><div><b>{t('Create a token on GitHub')}</b><p>{t('Pick the repos you want, then give read access to Contents, Issues, Pull requests, Actions, Discussions, Projects and Dependabot alerts. What you leave out stays grey in Repos.')}</p><a className="button" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t('Open GitHub')}<ExternalLink size={13} /></a></div></li>
            <li><i>2</i><div><b>{t('Paste it here')}</b><form className="inline" onSubmit={(e) => e.preventDefault()}><input type="password" autoComplete="off" aria-label={t('Token')} placeholder={t('github_pat_…')} value={token} onChange={(e) => setToken(e.target.value)} /><Button kind="primary" disabled={!token.trim()} run={() => call<string>('githubToken', token).then((l) => { setToken(''); toast(t('Hey {name}, you\'re in', { name: l })) })}>{t('Connect')}</Button></form></div></li></ol>}</>)}
      {tab === 'gifs' && (me.giphy ? <Empty small art={<Scene name="party" width={200} />} title={t('GIFs are on')}><p>{t('Your key stays on this computer. Whoever opens a chat with a GIF in it downloads that GIF from Giphy.')}</p><Button kind="danger" run={() => call('giphyKey', null)}>{t('Remove the key')}</Button></Empty> : <>
        <p className="muted">{t('GIFs come from Giphy. It wants a key, which is free and yours. When you send a GIF, everybody in the chat downloads it from Giphy, not from Airflow.')}</p>
        <ol className="steps"><li><i>1</i><div><b>{t('Get a key from Giphy')}</b><p>{t('Sign up, press Create an App, choose API and copy the key.')}</p><a className="button" href="https://developers.giphy.com/dashboard/" target="_blank" rel="noreferrer">{t('Open Giphy')}<ExternalLink size={13} /></a></div></li>
          <li><i>2</i><div><b>{t('Paste it here')}</b><form className="inline" onSubmit={(e) => e.preventDefault()}><input type="password" autoComplete="off" aria-label={t('Giphy key')} value={gif} onChange={(e) => setGif(e.target.value)} /><Button kind="primary" disabled={!gif.trim()} run={() => call('giphyKey', gif).then(() => { setGif(''); toast('GIFs are on') })}>{t('Turn on GIFs')}</Button></form></div></li></ol></>)}
      {tab === 'wires' && <>{me.hostError && <p className="alert">{t('Agents can\'t get in.')} {t(me.hostError)}</p>}<Field label={t('Port for your agents')} hint={t('Change it only if something else is using it. Agents that Airflow set up get the new one on their own.')}><input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} /></Field>
        <Field label={t('Relay')} hint={t('It passes your messages along and can\'t read them')}><CopyLine text={me.relay} /></Field></>}
      {tab === 'key' && <><Empty small art={<Scene name="sky" width={200} />} title={t('This key is you')}><p>{t('Save it somewhere safe. It opens your account on another computer, and there\'s no password reset if you lose it. Never share it.')}</p>{!key && <Button kind="primary" run={async () => setKey(await call('recoveryKey'))}>{t('Show me the key')}</Button>}</Empty>{key && <CopyLine text={key} />}</>}
    </Dialog>
  )
}
