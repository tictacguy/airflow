// Command+K: type two letters and be there.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, Files, FolderGit2, Hash, Inbox, KanbanSquare, Moon, Plug, ScrollText, Search, Settings, UserPlus, Vote } from 'lucide-react'
import { t } from '../../../shared/i18n.ts'
import { act, agentsOf, call, channelsOf, go, moodOf, nameIn, openChannel, peerOf, show, spaceName, store, spacesOf } from '../store.ts'
import { Avatar, Dot, Logo, TeamMark } from './ui.tsx'
import { wake } from './harness.tsx'

interface Spot { key: string; icon: ReactNode; title: string; where: string; go: () => void }
function spots(): Spot[] {
  const teams = spacesOf(), dark = document.documentElement.dataset.theme === 'dark'
  return [
    ...teams.flatMap((s) => channelsOf(s).map((c) => ({ key: c.id, icon: c.agents ? <Bot size={18} /> : <Hash size={18} />, title: c.name, where: s.name, go: () => openChannel(s.id, c.id) }))),
    ...[...store.spaces.values()].filter((s) => s.kind === 'dm').map((s) => ({ key: s.id, icon: <Avatar s={s} id={peerOf(s)} size={24} />, title: spaceName(s), where: t('Chat'), go: () => openChannel(s.id, null) })),
    ...teams.flatMap((s) => agentsOf(s).map((h) => ({ key: s.id + h.id, icon: <Logo kind={h.config.kind} size={24} />, title: h.config.name, where: `${moodOf(h.id).label}, ${h.owner === store.me!.id ? '' : `${nameIn(s, h.owner)}, `}${s.name}`, go: () => go({ at: 'space', space: s.id, tab: 'harnesses', channel: null }) }))),
    ...store.me!.harnesses.filter((h) => moodOf(h.id).state === 'offline').map((h) => ({ key: 'wake' + h.id, icon: <Dot state="offline" />, title: t('Wake up {name}', { name: h.name }), where: t('Action'), go: () => void act(wake(h.id, h.kind)) })),
    ...teams.flatMap((s) => [
      { key: s.id + 'board', icon: <KanbanSquare size={18} />, title: t('Board'), where: s.name, go: () => go({ at: 'space' as const, space: s.id, tab: 'board' as const, channel: null }) },
      { key: s.id + 'repos', icon: <FolderGit2 size={18} />, title: t('Repos'), where: s.name, go: () => go({ at: 'space' as const, space: s.id, tab: 'repos' as const, channel: null }) },
      { key: s.id + 'polls', icon: <Vote size={18} />, title: t('Polls'), where: s.name, go: () => go({ at: 'space' as const, space: s.id, tab: 'polls' as const, channel: null }) },
      { key: s.id + 'files', icon: <Files size={18} />, title: t('Files'), where: s.name, go: () => go({ at: 'space' as const, space: s.id, tab: 'files' as const, channel: null }) },
      { key: s.id + 'log', icon: <ScrollText size={18} />, title: t('Log'), where: s.name, go: () => go({ at: 'space' as const, space: s.id, tab: 'log' as const, channel: null }) },
      { key: s.id + 'team', icon: <TeamMark name={s.name} id={s.id} avatar={s.avatar} size={24} />, title: s.name, where: t('Space'), go: () => openChannel(s.id, null) }
    ]),
    { key: 'inbox', icon: <Inbox size={18} />, title: t('Inbox'), where: t('All your chats'), go: () => go({ at: 'inbox', filter: 'all', open: null }) },
    { key: 'plug', icon: <Plug size={18} />, title: t('Plug in an agent'), where: t('Action'), go: () => show({ connect: { space: null } }) },
    { key: 'add', icon: <UserPlus size={18} />, title: t('Add friends or a Space'), where: t('Action'), go: () => show({ add: true }) },
    { key: 'theme', icon: <Moon size={18} />, title: dark ? t('Lights on') : t('Lights off'), where: t('Action'), go: () => void act(call('settings', { theme: dark ? 'light' : 'dark' })) },
    { key: 'settings', icon: <Settings size={18} />, title: t('Settings'), where: t('Action'), go: () => show({ settings: true }) }
  ]
}
export function Jump({ onClose }: { onClose: () => void }): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [all] = useState(spots)
  useEffect(() => { ref.current?.showModal() }, [])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  // What starts with the text comes before what only contains it.
  const list = all.filter((x) => words.every((w) => `${x.title} ${x.where}`.toLowerCase().includes(w))).sort((a, b) => Number(!a.title.toLowerCase().startsWith(words[0] ?? '')) - Number(!b.title.toLowerCase().startsWith(words[0] ?? ''))).slice(0, 9)
  const open = (x: Spot | undefined): void => { if (x) { onClose(); x.go() } }
  return (
    <dialog ref={ref} className="jump" aria-label={t('Go anywhere')} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="jump-in"><label><Search size={18} /><input autoFocus role="combobox" aria-expanded aria-controls="spots" aria-activedescendant={list[at] ? 'spot-' + at : undefined} placeholder={t('Where to?')} aria-label={t('Where to?')} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) setAt((at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length) }
        if (e.key === 'Enter') { e.preventDefault(); open(list[at]) }
      }} /></label>
        <div role="listbox" id="spots" aria-label={t('Places')}>{list.map((x, i) => <button key={x.key} id={'spot-' + i} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => open(x)}><i>{x.icon}</i><b>{x.title}</b><small>{x.where}</small></button>)}{!list.length && <p>{t('Nothing called "{q}" around here', { q })}</p>}</div></div>
    </dialog>
  )
}
