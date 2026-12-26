import type { ReactNode } from 'react'
import { AtSign, Camera, Check, Plug, UserPlus, X } from 'lucide-react'
import { activeMembers, type SpaceState } from '../../../shared/reducer.ts'
import { t } from '../../../shared/i18n.ts'
import { agentsOf, isMine, openChannel, pref, setPref, show, store, spacesOf, useStore } from '../store.ts'

/** First things to do. Each one is ticked by what really happened, not by a click here. */
export function Quests({ onInvite, onPicture }: { onInvite: (s: SpaceState) => void; onPicture: (s: SpaceState) => void }): ReactNode {
  const { me, spaces } = useStore()
  const teams = spacesOf(), home = teams.find((s) => s.owner === me!.id)
  if (!home || pref('quests-hidden', false)) return null
  const agent = agentsOf(home).find((h) => isMine(h.owner))
  const list = [
    { icon: <Plug size={18} />, title: t('Plug in your first agent'), text: t('It takes a minute, test included'), done: me!.harnesses.some((h) => h.connectedAt), go: () => show({ connect: { space: home.id } }) },
    { icon: <AtSign size={18} />, title: t('Give it something to do'), text: agent ? t('Type @{name} and ask away', { name: agent.config.name }) : t('Type @ and pick it from the list'), done: teams.some((s) => s.messages.some((m) => isMine(m.author) && m.mentions.some((x) => s.harnesses[x]))), go: () => { openChannel(home.id, null); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(), 60) } },
    { icon: <UserPlus size={18} />, title: t('Bring a friend'), text: t('Send a link, they\'re in'), done: [...spaces.values()].some((s) => (s.kind === 'team' ? activeMembers(s).length > 1 : s.messages.length > 0)), go: () => onInvite(home) },
    { icon: <Camera size={18} />, title: t('Make this place yours'), text: t('Give your Hangar a picture'), done: !!home.avatar, go: () => onPicture(home) }
  ]
  const done = list.filter((q) => q.done).length
  if (done === list.length) return null
  return (
    <section className="quests" aria-label={t('First steps')}><header><b>{done ? t('{done} down, {left} to go', { done, left: list.length - done }) : t('Four quick wins to get going')}</b><i className="bar"><b style={{ width: `${(done / list.length) * 100}%` }} /></i><button className="icon" title={t('Hide these')} aria-label={t('Hide these')} onClick={() => setPref('quests-hidden', true)}><X size={15} /></button></header>
      <div>{list.map((q) => <button key={q.title} className={q.done ? 'done' : ''} disabled={q.done || store.status === 'offline'} onClick={q.go}><i>{q.done ? <Check size={17} strokeWidth={3} /> : q.icon}</i><span><b>{q.title}</b><small>{q.text}</small></span></button>)}</div></section>
  )
}
