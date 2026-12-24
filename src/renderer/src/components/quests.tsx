import type { ReactNode } from 'react'
import { AtSign, Camera, Check, Plug, UserPlus, X } from 'lucide-react'
import { activeMembers, type SpaceState } from '../../../shared/reducer.ts'
import { agentsOf, isMine, openChannel, pref, setPref, show, store, teamsOf, useStore } from '../store.ts'

/** First things to do. Each one is ticked by what really happened, not by a click here. */
export function Quests({ onInvite, onPicture }: { onInvite: (s: SpaceState) => void; onPicture: (s: SpaceState) => void }): ReactNode {
  const { me, spaces } = useStore()
  const teams = teamsOf(), home = teams.find((s) => s.owner === me!.id)
  if (!home || pref('quests-hidden', false)) return null
  const agent = agentsOf(home).find((h) => isMine(h.owner))
  const list = [
    { icon: <Plug size={18} />, title: 'Plug in your first agent', text: 'One click if it lives on this computer', done: me!.harnesses.some((h) => h.connectedAt), go: () => show({ connect: { space: home.id } }) },
    { icon: <AtSign size={18} />, title: 'Give it something to do', text: agent ? `Type @${agent.config.name} and ask away` : 'Type @ and pick it from the list', done: teams.some((s) => s.messages.some((m) => isMine(m.author) && m.mentions.some((x) => s.harnesses[x]))), go: () => { openChannel(home.id, null); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(), 60) } },
    { icon: <UserPlus size={18} />, title: 'Bring a friend', text: 'Send a link, they\'re in', done: [...spaces.values()].some((s) => (s.kind === 'team' ? activeMembers(s).length > 1 : s.messages.length > 0)), go: () => onInvite(home) },
    { icon: <Camera size={18} />, title: 'Make this place yours', text: 'Give your Hangar a picture', done: !!home.avatar, go: () => onPicture(home) }
  ]
  const done = list.filter((q) => q.done).length
  if (done === list.length) return null
  return (
    <section className="quests" aria-label="First steps"><header><b>{done ? `${done} down, ${list.length - done} to go` : 'Four quick wins to get going'}</b><i className="bar"><b style={{ width: `${(done / list.length) * 100}%` }} /></i><button className="icon" title="Hide these" aria-label="Hide these" onClick={() => setPref('quests-hidden', true)}><X size={15} /></button></header>
      <div>{list.map((q) => <button key={q.title} className={q.done ? 'done' : ''} disabled={q.done || store.status === 'offline'} onClick={q.go}><i>{q.done ? <Check size={17} strokeWidth={3} /> : q.icon}</i><span><b>{q.title}</b><small>{q.text}</small></span></button>)}</div></section>
  )
}
