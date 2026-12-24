import { useEffect, useState, type ReactNode } from 'react'
import { CAPABILITIES, type DecisionRule, type Settings } from '../../../shared/events.ts'
import { activeMembers, atLeast, can, votesNeeded, type SpaceState } from '../../../shared/reducer.ts'
import { act, call, channelsOf, isMine, publish, store, toast, useStore } from '../store.ts'
import { PolicyEditor } from './harness.tsx'
import { Avatar, Button, Choice, CopyButton, Dialog, Face, Field, pickAvatar, Switch } from './ui.tsx'

function Rule({ title, value, onChange, people, approval, disabled }: { title: string; value: DecisionRule; onChange: (r: DecisionRule) => void; people: number; approval?: boolean; disabled: boolean }): ReactNode {
  const n = votesNeeded(value, people)
  return (
    <div className="rule"><h3>{title}</h3>
      <Choice label={title} disabled={disabled} value={value.mode} options={[['first', 'First vote'], ['quorum', 'Quorum'], ['majority', 'Majority']]} onChange={(mode) => onChange({ ...value, mode })} />
      {value.mode === 'quorum' && <Field label="Votes needed"><input type="number" min={1} max={100} disabled={disabled} value={value.quorum} onChange={(e) => onChange({ ...value, quorum: Math.min(100, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>}
      <Field label="Who can vote"><select disabled={disabled} value={value.voters} onChange={(e) => onChange({ ...value, voters: e.target.value as DecisionRule['voters'] })}>{approval && <option value="harness-owner">Owner of the harness</option>}<option value="member">Everyone</option><option value="admin">Admins</option><option value="owner">Team owner</option></select></Field>
      <small>{value.voters === 'harness-owner' ? 'The person who connected the harness decides.' : approval ? `${n} ${n === 1 ? 'approval is' : 'approvals are'} enough with today's team. One "Deny" stops the action.` : `${n} ${n === 1 ? 'vote decides' : 'votes for the same option decide'} with today's team.`}</small></div>
  )
}
const PERMS: [keyof Settings['perms'], string][] = [['createChannels', 'Create and edit channels'], ['invite', 'Invite people'], ['addHarness', 'Connect harnesses'], ['manageTasks', 'Edit the board'], ['linkRepos', 'Link repositories'], ['createPolls', 'Create polls']]

export function SpaceSettings({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  useStore()
  const me = store.me!.id, admin = atLeast(s, me, 'admin'), owner = s.owner === me
  const [tab, setTab] = useState<'people' | 'decisions' | 'harnesses' | 'channels' | 'general'>('people')
  const [c, setC] = useState(s.settings), [name, setName] = useState(s.name), [sure, setSure] = useState(''), [invite, setInvite] = useState(false)
  const dirty = JSON.stringify(c) !== JSON.stringify(s.settings) || name !== s.name
  const n = activeMembers(s).length
  return (
    <Dialog title={s.name} wide onClose={onClose} foot={admin && dirty && <><span className="muted">Unsaved changes</span><span className="grow" /><Button kind="primary" run={() => call('publish', s.id, { type: 'space.update', name, settings: c }).then(() => toast('Saved'))}>Save</Button></>}>
      <div className="tabs" role="tablist">{([['people', 'People'], ['decisions', 'Decisions'], ['harnesses', 'Harness rules'], ['channels', 'Channels'], ['general', 'General']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {!admin && tab !== 'people' && <p className="muted">Only admins can change these.</p>}
      {tab === 'people' && <>{can(s, me, 'invite') && <button className="button" onClick={() => setInvite(true)}>Invite people</button>}
        <div className="people">{activeMembers(s).map((m) => <div key={m.id}><Avatar s={s} id={m.id} /><span>{m.name}{isMine(m.id) && ' (you)'}<small>{m.role}</small></span>
          {owner && !isMine(m.id) && <Button run={() => call('setRole', s.id, m.id, m.role === 'admin' ? 'member' : 'admin')}>{m.role === 'admin' ? 'Make member' : 'Make admin'}</Button>}
          {admin && !isMine(m.id) && m.role !== 'owner' && (owner || m.role === 'member') && <Button kind="danger" run={() => call('removeMember', s.id, m.id)}>Remove</Button>}</div>)}</div>
        <p className="muted">Removing somebody changes the encryption key and cancels open invites. They keep what they already received.</p>
        <h3>What people can do</h3><div className="policy">{PERMS.map(([k, l]) => <div key={k}><span>{l}</span><Choice label={l} disabled={!admin} value={c.perms[k]} options={[['member', 'Everyone'], ['admin', 'Admins'], ['owner', 'Owner']]} onChange={(v) => setC({ ...c, perms: { ...c.perms, [k]: v } })} /></div>)}</div></>}
      {tab === 'decisions' && <div className="two"><Rule title="Polls" disabled={!admin} people={n} value={c.polls} onChange={(polls) => setC({ ...c, polls })} /><Rule title="Approvals" approval disabled={!admin} people={n} value={c.approvals} onChange={(approvals) => setC({ ...c, approvals })} /><p className="muted span">A team vote approves actions only for harnesses whose owner allowed it. Open polls keep the rule they started with.</p></div>}
      {tab === 'harnesses' && <><p className="muted">Minimum rules for every harness in this team. Owners can be stricter, never looser.</p><PolicyEditor disabled={!admin} value={c.harness.policy} onChange={(policy) => setC({ ...c, harness: { ...c.harness, policy } })} />
        <h3>In the chat</h3><Switch disabled={!admin} on={c.harness.tasks} onChange={(tasks) => setC({ ...c, harness: { ...c.harness, tasks } })} label="Create and move tasks" /><Switch disabled={!admin} on={c.harness.polls} onChange={(polls) => setC({ ...c, harness: { ...c.harness, polls } })} label="Create polls" hint="Approval requests always work." /><Switch disabled={!admin} on={c.harness.files} onChange={(files) => setC({ ...c, harness: { ...c.harness, files } })} label="Send files" />
        <button className="link" disabled={!admin} onClick={() => setC({ ...c, harness: { ...c.harness, policy: Object.fromEntries(CAPABILITIES.map((k) => [k, 'ask'])) as Settings['harness']['policy'] } })}>Ask for everything</button></>}
      {tab === 'channels' && <Channels s={s} />}
      {tab === 'general' && <><Field label="Team name"><input disabled={!admin} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <h3>{owner ? 'Delete team' : 'Leave team'}</h3><p className="muted">{owner ? 'Deletes every message and file from the relay, for everybody. This cannot be undone.' : 'You need a new invite to come back.'}</p>
        <Field label={`Type ${s.name} to confirm`}><input value={sure} onChange={(e) => setSure(e.target.value)} /></Field><Button kind="danger" disabled={sure !== s.name} run={() => call('leave', s.id).then(onClose)}>{owner ? 'Delete team' : 'Leave team'}</Button></>}
      {invite && <Invite s={s} onClose={() => setInvite(false)} />}
    </Dialog>
  )
}
function Channels({ s }: { s: SpaceState }): ReactNode {
  const allowed = can(s, store.me!.id, 'createChannels')
  return <div className="people">{channelsOf(s).map((c) => <form key={c.id} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void publish(s.id, { type: 'channel.update', channel: c.id, name: String(f.get('name')), topic: String(f.get('topic')) }) }}><input name="name" aria-label="Name" defaultValue={c.name} disabled={!allowed} required maxLength={80} /><input name="topic" aria-label="Topic" defaultValue={c.topic} placeholder="Topic" disabled={!allowed} maxLength={300} />{allowed && <><button className="button">Save</button>{channelsOf(s).length > 1 && <Button kind="danger" run={() => call('publish', s.id, { type: 'channel.update', channel: c.id, archived: true })}>Archive</Button>}</>}</form>)}</div>
}
export function Invite({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  const [hours, setHours] = useState('24'), [uses, setUses] = useState('1'), [link, setLink] = useState('')
  return (
    <Dialog title={`Invite to ${s.name}`} onClose={onClose} foot={!link && <Button kind="primary" run={async () => setLink(await call('invite', s.id, Number(hours), Number(uses)))}>Create link</Button>}>
      {link ? <><div className="copybox"><code>{link}</code><CopyButton text={link} /></div><p className="muted">Whoever has this link can join and read the whole history. Send it privately. The key is in the part after #, which never reaches the relay.</p></>
        : <div className="two"><Field label="Valid for"><select value={hours} onChange={(e) => setHours(e.target.value)}><option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option></select></Field><Field label="People"><select value={uses} onChange={(e) => setUses(e.target.value)}><option value="1">1</option><option value="5">5</option><option value="25">25</option></select></Field></div>}
    </Dialog>
  )
}

export function AppSettings({ onClose }: { onClose: () => void }): ReactNode {
  const { me: m, device } = useStore()
  const me = m!
  const [name, setName] = useState(me.name), [avatar, setAvatar] = useState(me.avatar), [token, setToken] = useState(''), [port, setPort] = useState(String(me.port)), [key, setKey] = useState(''), [latest, setLatest] = useState<string | null>(null)
  useEffect(() => { call<string | null>('latestVersion').then(setLatest).catch(() => {}); return () => { store.device = null } }, [])
  return (
    <Dialog title="Settings" onClose={onClose}>
      <h3>Profile</h3>
      <div className="profile"><Face id={me.id} avatar={avatar} size={52} /><label className="button">Change picture<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickAvatar(f).then((a) => { if (a) setAvatar(a) }) }} /></label>{avatar && <button className="link" onClick={() => setAvatar(null)}>Use the drawing</button>}</div>
      <Field label="Name"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
      {(name !== me.name || avatar !== me.avatar) && <Button kind="primary" disabled={!name.trim()} run={() => call('profile', name.trim(), avatar).then(() => toast('Saved'))}>Save profile</Button>}
      <h3>GitHub</h3>
      {me.github ? <div className="srow"><span>Connected<small>Used only on this computer to read repositories.</small></span><Button run={() => call('githubToken', null)}>Disconnect</Button></div> : <>
        {me.githubApp && (device ? <p>Type <code className="code">{device.userCode}</code> on github.com to finish.</p> : <Button kind="primary" run={() => call('githubLogin').then((l) => toast(`Connected as ${l}`))}>Sign in with GitHub</Button>)}
        <Field label="Access token" hint={<>Needed only for private repositories and higher limits. <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Create a fine-grained token</a> with read access to Actions, Contents, Issues, Metadata and Pull requests.</>}><input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <Button disabled={!token.trim()} run={() => call('githubToken', token).then((l) => { setToken(''); toast(`Connected as ${l}`) })}>Connect</Button></>}
      <h3>Appearance</h3>
      <Choice label="Theme" value={me.theme} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(theme) => void act(call('settings', { theme }))} />
      <Switch on={me.notifications} onChange={(notifications) => void act(call('settings', { notifications }))} label="Notifications" hint="Mentions, direct messages and decisions waiting for you." />
      <h3>Connection</h3>
      <Field label="Port for harnesses" hint={me.hostError ? `Not working: ${me.hostError}` : 'If you change it, update the setup of every harness.'}><input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} onBlur={() => { if (Number(port) !== me.port) void act(call('settings', { port: Number(port) })) }} /></Field>
      <p className="muted">Relay: {me.relay}</p>
      <h3>Recovery key</h3>
      <p className="muted">There is no password reset. This key is your account: with it you can open Airflow on another computer, and so can anybody else who has it.</p>
      {key ? <div className="copybox"><code>{key}</code><CopyButton text={key} /></div> : <Button run={async () => setKey(await call('recoveryKey'))}>Show recovery key</Button>}
      <p className="muted">Airflow {me.version}{latest && latest !== me.version && <>. <a href="https://github.com/tictacguy/airflow/releases/latest" target="_blank" rel="noreferrer">Version {latest} is available</a></>}</p>
    </Dialog>
  )
}
