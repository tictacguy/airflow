// Three ways of looking back at a Space: every poll, every file, and everything that happened.
import { useState, type ReactNode } from 'react'
import { Bot, Download, KanbanSquare, MessageCircle, Search, Settings2, UserRound, Vote } from 'lucide-react'
import type { Change, FileRef, SpaceEvent } from '../../../shared/events.ts'
import type { Message, SpaceState } from '../../../shared/reducer.ts'
import { locale, plural, t } from '../../../shared/i18n.ts'
import { gist } from '../../../shared/gif.ts'
import { ago, bytes, clock, isMine, jumpTo, nameIn, store } from '../store.ts'
import { Touched } from './activity.tsx'
import { Scene } from './art.tsx'
import { PollCard } from './chat.tsx'
import { Avatar, Choice, Empty, ROLE } from './ui.tsx'
import { Sheet, sortOf, usePicture, viewFile, type Sort } from './viewer.tsx'

const where = (s: SpaceState, m: Message): string => `#${s.channels[m.channel]?.name ?? ''}`
export function Polls({ s }: { s: SpaceState }): ReactNode {
  const [show, setShow] = useState<'all' | 'open' | 'done'>('all'), [kind, setKind] = useState<'all' | 'polls' | 'asks'>('all'), [who, setWho] = useState('')
  const all = s.messages.filter((m) => m.poll && !m.deleted)
  const list = all.filter((m) => (show === 'all' || (m.poll!.status === 'open') === (show === 'open')) && (kind === 'all' || m.poll!.approval === (kind === 'asks')) && (!who || m.author === who)).reverse()
  const authors = [...new Set(all.map((m) => m.author))]
  return (
    <div className="page"><header className="top"><h1>{t('Polls')}</h1><span className="grow" />
      {all.length > 0 && <><select aria-label={t('Who asked')} value={who} onChange={(e) => setWho(e.target.value)}><option value="">{t('Everybody')}</option>{authors.map((a) => <option key={a} value={a}>{nameIn(s, a)}</option>)}</select>
        <Choice label={t('Kind')} value={kind} options={[['all', t('All')], ['polls', t('Polls')], ['asks', t('Permissions')]]} onChange={setKind} /><Choice label={t('State')} value={show} options={[['all', t('All')], ['open', t('Still open')], ['done', t('Decided')]]} onChange={setShow} /></>}</header>
      {list.length > 0 && <div className="poll-wall">{list.map((m) => <article key={m.id}><button className="from" onClick={() => jumpTo(s.id, m)}><Avatar s={s} id={m.author} size={26} /><b>{nameIn(s, m.author)}</b><small>{where(s, m)} · {ago(m.ts)}</small></button><PollCard s={s} m={m} /></article>)}</div>}
      {!list.length && <Empty art={<Scene name="vote" width={270} />} title={all.length ? t('Nothing matches') : t('No polls yet')}><p>{all.length ? t('Try other filters.') : t('When somebody asks everybody to choose, or an agent needs a yes, you find it here forever.')}</p></Empty>}</div>
  )
}

interface Thing { key: string; name: string; ts: number; author: string; m: Message; ref?: FileRef; change?: Change }
function things(s: SpaceState): Thing[] {
  const out = new Map<string, Thing>()
  for (const m of s.messages) {
    if (m.deleted) continue
    for (const f of m.files) out.set(m.id + f.blob, { key: m.id + f.blob, name: f.name, ts: m.ts, author: m.author, m, ref: f })
    // Only the last version of a file counts.
    for (const f of m.work?.files ?? []) { const key = m.author + f.path; out.delete(key); out.set(key, { key, name: f.path.split('/').at(-1)!, ts: m.ts, author: m.author, m, change: f }) }
  }
  return [...out.values()].reverse()
}
const Thumb = ({ f }: { f: FileRef }): ReactNode => { const { src } = usePicture(f); return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <Sheet name={f.name} size={58} /> }
export function Files({ s }: { s: SpaceState }): ReactNode {
  const [from, setFrom] = useState<'all' | 'shared' | 'made'>('all'), [sort, setSort] = useState<'' | Sort>(''), [who, setWho] = useState(''), [q, setQ] = useState(''), [limit, setLimit] = useState(60)
  const all = things(s), words = q.trim().toLowerCase()
  const list = all.filter((x) => (from === 'all' || !!x.ref === (from === 'shared')) && (!sort || sortOf(x.name) === sort) && (!who || x.author === who) && (!words || (x.change?.path ?? x.name).toLowerCase().includes(words)))
  return (
    <div className="page"><header className="top"><h1>{t('Files')}</h1>{all.length > 0 && <label className="searchbox slim"><Search size={14} /><input placeholder={t('Find a file')} aria-label={t('Find a file')} value={q} onChange={(e) => setQ(e.target.value)} /></label>}<span className="grow" />
      {all.length > 0 && <><select aria-label={t('Who')} value={who} onChange={(e) => setWho(e.target.value)}><option value="">{t('Everybody')}</option>{[...new Set(all.map((x) => x.author))].map((a) => <option key={a} value={a}>{nameIn(s, a)}</option>)}</select>
        <select aria-label={t('Kind')} value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="">{t('Every kind')}</option><option value="image">{t('Pictures')}</option><option value="page">{t('Web pages')}</option><option value="doc">{t('Documents')}</option><option value="table">{t('Tables')}</option><option value="code">{t('Code and text')}</option><option value="other">{t('Everything else')}</option></select>
        <Choice label={t('Where from')} value={from} options={[['all', t('All')], ['shared', t('Sent here')], ['made', t('Made by agents')]]} onChange={setFrom} /></>}</header>
      {list.length > 0 && <div className="wall">{list.slice(0, limit).map((x) => (
        <article key={x.key}>{x.ref ? <button className={`tile is-${sortOf(x.name)}`} title={x.name} onClick={() => viewFile(x.ref!)}><span className="look-at">{sortOf(x.name) === 'image' ? <Thumb f={x.ref} /> : <Sheet name={x.name} size={58} />}</span><b>{x.name}</b><small>{bytes(x.ref.size)}</small></button>
          : <div className="tile made"><Touched agent={x.author} f={x.change!} /></div>}
        <button className="from" onClick={() => jumpTo(s.id, x.m)} title={t('Show the message')}><Avatar s={s} id={x.author} size={20} /><span>{nameIn(s, x.author)}</span><time>{ago(x.ts)}</time></button></article>))}</div>}
      {list.length > limit && <button className="link more" onClick={() => setLimit(limit + 120)}>{t('Show more')}</button>}
      {!list.length && <Empty art={<Scene name="files" width={270} />} title={all.length ? t('Nothing matches') : t('No files yet')}><p>{all.length ? t('Try other filters.') : t('Everything that people and agents send or make ends up here, ready to open.')}</p></Empty>}</div>
  )
}

type Kind = 'talk' | 'agents' | 'choices' | 'board' | 'people' | 'rules'
const KINDS: [Kind, string, ReactNode][] = [['talk', 'Messages', <MessageCircle size={15} />], ['agents', 'Agents', <Bot size={15} />], ['choices', 'Decisions', <Vote size={15} />], ['board', 'Board', <KanbanSquare size={15} />], ['people', 'People', <UserRound size={15} />], ['rules', 'Settings', <Settings2 size={15} />]]
const COLUMN: Record<string, string> = { backlog: 'Someday', todo: 'Up next', doing: 'Cooking', review: 'Take a look', done: 'Done' }
/** One line about an event, in words. */
function tell(s: SpaceState, e: SpaceEvent): { kind: Kind; text: string; more?: string; message?: string } {
  const b = e.body, agent = !!s.harnesses[e.author], n = (id: string): string => nameIn(s, id)
  const talk = agent ? 'agents' as const : 'talk' as const
  const about = (id: string): string => { const m = s.index.get(id); return m && !m.deleted ? gist(m.text) : '' }
  switch (b.type) {
    case 'space.create': return { kind: 'rules', text: t('started this Space') }
    case 'space.update': return { kind: 'rules', text: b.settings && !b.name ? t('changed the rules of the Space') : t('changed the settings of the Space') }
    case 'member.join': return { kind: 'people', text: t('joined') }
    case 'member.update': return { kind: 'people', text: t('changed name or picture') }
    case 'member.leave': return { kind: 'people', text: t('left') }
    case 'member.remove': return { kind: 'people', text: t('removed {name}', { name: n(b.user) }) }
    case 'member.role': return { kind: 'people', text: t('made {name} {role}', { name: n(b.user), role: t(ROLE[b.role]) }) }
    case 'key.rotate': return { kind: 'rules', text: t('changed the encryption key') }
    case 'channel.create': return { kind: 'rules', text: t('opened #{name}', { name: b.name }) }
    case 'channel.update': return { kind: 'rules', text: b.archived ? t('archived #{name}', { name: s.channels[b.channel]?.name ?? '' }) : t('edited #{name}', { name: s.channels[b.channel]?.name ?? '' }) }
    case 'message.send': { const m = s.index.get(e.id), room = s.channels[b.channel]?.name ?? ''; return m?.deleted ? { kind: talk, text: t('wrote a message in #{room}, later deleted', { room }) } : { kind: talk, text: b.files.length ? plural(b.files.length, 'sent a file in #{room}', 'sent {n} files in #{room}', { room }) : t('wrote in #{room}', { room }), more: b.files.length ? b.files.map((f) => f.name).join(', ') : gist(b.text), message: e.id } }
    case 'message.edit': return { kind: talk, text: t('edited a message'), more: about(b.target), message: b.target }
    case 'message.delete': return { kind: talk, text: t('deleted a message') }
    case 'message.react': return { kind: talk, text: t('reacted {emoji}', { emoji: b.emoji }), more: about(b.target), message: b.target }
    case 'message.pin': return { kind: talk, text: b.on ? t('pinned a message') : t('unpinned a message'), more: about(b.target), message: b.target }
    case 'poll.create': return { kind: 'choices', text: b.approval ? t('asked for permission') : t('started a poll'), more: s.index.get(e.id)?.deleted ? '' : b.question, message: e.id }
    case 'poll.vote': { const p = s.index.get(b.poll)?.poll; return { kind: 'choices', text: t('voted {option}', { option: p?.approval ? t(p.options[b.option]) : p?.options[b.option] ?? '' }), more: about(b.poll), message: b.poll } }
    case 'poll.close': return { kind: 'choices', text: t('closed a poll'), more: about(b.poll), message: b.poll }
    case 'harness.add': return { kind: 'agents', text: t('plugged in {name}', { name: b.config.name }) }
    case 'harness.update': return { kind: 'agents', text: t('changed the rules of {name}', { name: b.config.name }) }
    case 'harness.remove': return { kind: 'agents', text: t('unplugged {name}', { name: n(b.harness) }) }
    case 'harness.repo': return { kind: 'agents', text: b.repo ? t('started working on {repo}', { repo: b.repo }) : t('stopped sharing its repo') }
    case 'task.create': return { kind: 'board', text: t('added a card'), more: b.title }
    case 'task.update': return { kind: 'board', text: b.patch.column ? t('moved a card to {column}', { column: t(COLUMN[b.patch.column]) }) : t('updated a card'), more: s.tasks[b.task]?.title }
    case 'task.delete': return { kind: 'board', text: t('removed a card') }
    case 'milestone.create': return { kind: 'board', text: t('set a goal'), more: b.title }
    case 'milestone.delete': return { kind: 'board', text: t('removed a goal') }
    case 'repo.add': return { kind: 'rules', text: t('added the repo {repo}', { repo: b.repo }) }
    case 'repo.remove': return { kind: 'rules', text: t('removed the repo {repo}', { repo: b.repo }) }
  }
}
export function Log({ s }: { s: SpaceState }): ReactNode {
  const [kind, setKind] = useState<Kind | ''>(''), [who, setWho] = useState(''), [q, setQ] = useState(''), [limit, setLimit] = useState(150)
  const words = q.trim().toLowerCase(), events = store.logs.get(s.id) ?? []
  const all = events.filter((e) => !who || e.author === who).map((e) => ({ e, x: tell(s, e) })).filter(({ e, x }) => (!kind || x.kind === kind) && (!words || `${nameIn(s, e.author)} ${x.text} ${x.more ?? ''}`.toLowerCase().includes(words))).reverse()
  const shown = all.slice(0, limit)
  const save = (): void => {
    const text = all.toReversed().map(({ e, x }) => `${new Date(e.ts).toISOString()}\t${nameIn(s, e.author)}\t${x.text}${x.more ? `\t${x.more.replace(/\s+/g, ' ')}` : ''}`).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = `${s.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-log.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }
  return (
    <div className="page"><header className="top"><h1>{t('Log')}</h1><label className="searchbox slim"><Search size={14} /><input placeholder={t('Search the log')} aria-label={t('Search the log')} value={q} onChange={(e) => setQ(e.target.value)} /></label><span className="grow" />
      <select aria-label={t('Who')} value={who} onChange={(e) => setWho(e.target.value)}><option value="">{t('Everybody')}</option>{[...new Set(events.map((e) => e.author))].map((a) => <option key={a} value={a}>{nameIn(s, a)}</option>)}</select><button className="button" onClick={save}><Download size={14} />{t('Save as text')}</button></header>
      <div className="chips" role="radiogroup" aria-label={t('Kind')}><button role="radio" aria-checked={!kind} onClick={() => setKind('')}>{t('Everything')}</button>{KINDS.map(([k, label, icon]) => <button key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{icon}{t(label)}</button>)}</div>
      <div className="log">{shown.map(({ e, x }, i) => {
        const day = new Date(e.ts).toDateString(), before = shown[i - 1] && new Date(shown[i - 1].e.ts).toDateString(), m = x.message ? s.index.get(x.message) : undefined
        return <div key={e.id}>{day !== before && <h2>{new Date(e.ts).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</h2>}
          <button className="entry" disabled={!m || m.deleted} onClick={() => m && jumpTo(s.id, m)}><time title={new Date(e.ts).toLocaleString(locale())}>{clock(e.ts)}</time><i className={`is-${x.kind}`}>{KINDS.find((k) => k[0] === x.kind)![2]}</i><Avatar s={s} id={e.author} size={22} /><span><b>{isMine(e.author) ? t('You') : nameIn(s, e.author)}</b> {x.text}{x.more && <em>{x.more}</em>}</span></button></div>
      })}</div>
      {all.length > limit && <button className="link more" onClick={() => setLimit(limit + 300)}>{t('Older')}</button>}
      {!all.length && <Empty art={<Scene name="search" width={240} />} title={t('Nothing matches')}><p>{t('Try other filters.')}</p></Empty>}</div>
  )
}
