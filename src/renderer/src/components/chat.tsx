import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AtSign, Bot, CornerUpLeft, PanelRight, Pencil, Pin, PinOff, Plug, ShieldCheck, SmilePlus, Trash2 } from 'lucide-react'
import { EMOJI } from '../../../shared/events.ts'
import { atLeast, eligibleVoters, inChannel, mayInstruct, votesNeeded, type Message, type SpaceState } from '../../../shared/reducer.ts'
import { splitMentions } from '../../../shared/mentions.ts'
import { gifIn, gist } from '../../../shared/gif.ts'
import { language, locale, plural, t } from '../../../shared/i18n.ts'
import { act, agentsOf, call, changed, clock, go, isMine, isRequest, liveOf, nameIn, needsMe, peerOf, pref, prefill, publish, roomOf, setPref, show, spaceName, store, unread, useStore } from '../store.ts'
import { Avatar, Button, CodeBox, Dialog, Dot, Empty, ROLE } from './ui.tsx'
import { Crew, Scene } from './art.tsx'
import { LivePanel } from './harness.tsx'
import { AtWork, Trace, Typing } from './activity.tsx'
import { Attachment, sortOf } from './viewer.tsx'
import { Composer } from './compose.tsx'

/** Marks @names inside text, leaving code and links alone. */
const rehypeMentions = (s: SpaceState) => () => (tree: any): void => {
  const walk = (n: any): void => {
    if (!n.children || ['code', 'pre', 'a'].includes(n.tagName)) return
    n.children = n.children.flatMap((c: any) => {
      if (c.type !== 'text') { walk(c); return [c] }
      return splitMentions(s, c.value).map((p) => (typeof p === 'string' ? { type: 'text', value: p } : { type: 'element', tagName: 'span', properties: { className: ['mention', isMine(p.id) ? 'me' : ''] }, children: [{ type: 'text', value: '@' + p.name }] }))
    })
  }
  walk(tree)
}
// The highlighter knows many languages and weighs a lot, so it is loaded with the first piece of code.
let highlight: any = null
const plain = (n: any): string => (n.type === 'text' ? n.value : (n.children ?? []).map(plain).join(''))
/** `lang` is there because of the memo: without it the buttons would keep the old language. */
const Text = memo(function Text({ s, text }: { s: SpaceState; text: string; lang: string }): ReactNode {
  const code = text.includes('```')
  const [, ready] = useState(!!highlight)
  useEffect(() => { if (code && !highlight) void import('rehype-highlight').then((m) => { highlight = m.default; ready(true) }) }, [code])
  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[...(code && highlight ? [[highlight, { detect: false }] as [any, object]] : []), rehypeMentions(s)]}
        components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>, img: ({ src, alt }) => <a href={String(src)} target="_blank" rel="noreferrer">{alt || t('image')}</a>, pre: ({ children, node }) => <CodeBox text={plain(node).replace(/\n$/, '')}>{children}</CodeBox> }}>{text}</Markdown>
    </div>
  )
}, (a, b) => a.text === b.text && a.lang === b.lang)

/** The people who picked something, face first. */
const Faces = ({ s, who, size = 20 }: { s: SpaceState; who: string[]; size?: number }): ReactNode => (who.length ? <span className="voters" title={who.map((v) => (isMine(v) ? t('You') : nameIn(s, v))).join(', ')}>{who.slice(0, 6).map((v) => <Avatar key={v} s={s} id={v} size={size} />)}{who.length > 6 && <b>+{who.length - 6}</b>}</span> : null)

export function PollCard({ s, m }: { s: SpaceState; m: Message }): ReactNode {
  const p = m.poll!, me = store.me!.id
  const voters = eligibleVoters(s, p, m.author)
  const need = votesNeeded(p.rule, voters.length)
  const open = p.status === 'open', allowed = open && voters.includes(me)
  const pickers = (o: number): string[] => voters.filter((v) => p.votes[v] === o), count = (o: number): number => pickers(o).length
  const rule = p.rule.mode === 'first' ? t('First vote wins') : p.approval ? t('Needs {n} yeses', { n: need }) : t('First one to {n} votes wins', { n: need })
  const who = p.rule.voters === 'harness-owner' ? voters.some(isMine) ? t('it\'s your call') : t('{name} decides', { name: voters.map((v) => nameIn(s, v)).join('') || t('the owner') }) : t({ member: 'everybody votes', moderator: 'moderators vote', admin: 'admins vote', owner: 'the owner votes' }[p.rule.voters])
  const said = voters.filter((v) => (p.result === 2 ? p.votes[v] === 2 : v in p.votes && p.votes[v] !== 2))
  const outcome = p.status === 'closed' ? t('Closed, nobody decided') : p.result === null ? null : p.options[p.result]
  return (
    <section className={`poll ${p.approval ? 'approval' : ''} ${p.status} ${p.approval && p.result === 2 ? 'denied' : ''}`}>
      <div className="poll-top"><span className="tag">{p.approval ? `${t('Can I?')}${p.capability ? ` (${t(p.capability)})` : ''}` : t('Poll')}</span><Dot state={open ? 'pending' : p.status === 'closed' ? 'offline' : 'done'} /></div>
      <h4>{p.question}</h4>
      {p.detail && (p.approval ? <CodeBox text={p.detail} copy={false} limit={8} /> : <Text s={s} text={p.detail} lang={language()} />)}
      {p.approval
        ? open && allowed
          ? <div className="row">{p.options.map((o, i) => <Button key={o} kind={(i === 0 ? 'primary' : i === 2 ? 'danger' : '') + (p.votes[me] === i ? ' picked' : '')} run={() => call('publish', s.id, { type: 'poll.vote', poll: p.id, option: i })}>{t(o)}<Faces s={s} who={pickers(i)} size={18} /></Button>)}</div>
          : outcome ? <p className="outcome">{p.status === 'decided' ? t(['Approved', 'Approved for 1 hour', 'Denied'][p.result!]) : outcome}{p.status === 'decided' && <><Faces s={s} who={said} /><span className="cut-line">{said.map((v) => (isMine(v) ? t('You') : nameIn(s, v))).join(', ')}</span></>}</p> : <Faces s={s} who={voters.filter((v) => v in p.votes)} />
        : <div className="options">{p.options.map((o, i) => (
          <button key={i} disabled={!allowed} aria-pressed={p.votes[me] === i} className={(p.votes[me] === i ? 'mine ' : '') + (p.result === i ? 'won' : '')} onClick={() => void publish(s.id, { type: 'poll.vote', poll: p.id, option: i })}>
            <i style={{ width: `${(count(i) / Math.max(need, ...p.options.map((_, k) => count(k)), 1)) * 100}%` }} /><span>{o}</span><Faces s={s} who={pickers(i)} /><em>{count(i) || ''}</em>
          </button>))}</div>}
      <footer><span>{open ? `${rule}, ${who}` : p.approval ? '' : outcome && p.status === 'decided' ? t('It\'s {what}', { what: outcome }) : outcome}</span>
        {open && (isMine(m.author) || isMine(s.harnesses[m.author]?.owner ?? '') || atLeast(s, me, 'moderator')) && <button className="link" onClick={() => void publish(s.id, { type: 'poll.close', poll: p.id })}>{t('Close')}</button>}</footer>
    </section>
  )
}

/** The people who answered an agent. A face takes you to what they wrote last. */
function Repliers({ s, replies, onJump }: { s: SpaceState; replies: Message[]; onJump: (id: string) => void }): ReactNode {
  const people = [...new Map(replies.map((r) => [r.author, r])).values()].reverse()
  const names = people.map((r) => (isMine(r.author) ? t('You') : nameIn(s, r.author))), more = names.length - 2
  return (
    <div className="repliers"><span className="faces">{people.slice(0, 6).map((r) => <button key={r.author} title={isMine(r.author) ? t('See what you said') : t('See what {name} said', { name: nameIn(s, r.author) })} aria-label={isMine(r.author) ? t('See what you said') : t('See what {name} said', { name: nameIn(s, r.author) })} onClick={() => onJump(r.id)}><Avatar s={s} id={r.author} size={24} /></button>)}</span>
      <span title={names.join(', ')}>{more > 0 ? t('{names} and {n} more replied', { names: names.slice(0, 2).join(', '), n: more }) : names.length > 1 ? t('{a} and {b} replied', { a: names[0], b: names[1] }) : isMine(people[0].author) ? t('You replied') : t('{name} replied', { name: names[0] })}</span></div>
  )
}
function EditForm({ s, m, onDone }: { s: SpaceState; m: Message; onDone: () => void }): ReactNode {
  const [text, setText] = useState(m.text)
  return (
    <form className="edit" onSubmit={(e) => { e.preventDefault(); if (text.trim() && text !== m.text) void publish(s.id, { type: 'message.edit', target: m.id, text }); onDone() }}>
      <textarea autoFocus value={text} rows={Math.min(10, text.split('\n').length + 1)} onFocus={(e) => e.target.setSelectionRange(text.length, text.length)} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onDone(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} /><small>{t('Enter saves, Esc forgets it')}</small></form>
  )
}
function Bubble({ s, m, first, replies, editing, onEdit, onReply, onJump }: { s: SpaceState; m: Message; first: boolean; replies: Message[] | undefined; editing: boolean; onEdit: (on: boolean) => void; onReply: () => void; onJump: (id: string) => void }): ReactNode {
  const mine = isMine(m.author), h = s.harnesses[m.author], me = store.me!.id, role = s.members[m.author]?.role
  const [picker, setPicker] = useState<'' | 'above' | 'below'>('')
  const quoted = m.replyTo ? s.index.get(m.replyTo) : null, gif = gifIn(m.text), pinned = s.pins.includes(m.id)
  const deletable = mine || isMine(h?.owner ?? '') || atLeast(s, me, 'moderator')
  return (
    <article id={'m-' + m.id} onMouseLeave={() => setPicker('')} className={`msg ${mine ? 'mine' : ''} ${h ? 'bot' : ''} ${first ? 'first' : ''}`}>
      {!mine && <div className="who">{first && <Avatar s={s} id={m.author} size={34} />}</div>}
      <div className="col">
        {first && !mine && <div className="by"><b>{nameIn(s, m.author)}</b>{h ? <span className="tag">{h.owner === me ? t('your agent') : t('{name}\'s agent', { name: nameIn(s, h.owner) })}</span> : s.kind === 'team' && role && role !== 'member' && <span className={`role ${role}`}>{t(ROLE[role])}</span>}</div>}
        {pinned && <span className="pinned"><Pin size={12} />{t('Pinned')}</span>}
        {quoted && !quoted.deleted && <button className="quote" onClick={() => onJump(quoted.id)}><b>{nameIn(s, quoted.author)}</b> {gist(quoted.text) || quoted.files[0]?.name}</button>}
        <div className="line">
          {m.poll ? <PollCard s={s} m={m} /> : editing ? <EditForm s={s} m={m} onDone={() => onEdit(false)} />
            : <div className="stack">{gif ? <img className="gif" src={gif} alt="GIF" loading="lazy" decoding="async" /> : m.text && <div className="bubble"><Text s={s} text={m.text} lang={language()} /></div>}{[true, false].map((pic) => m.files.filter((f) => (sortOf(f.name) === 'image') === pic)).map((some, i) => some.length > 0 && <div key={i} className="files">{some.map((f) => <Attachment key={f.blob} f={f} />)}</div>)}</div>}
          <div className={`meta ${picker ? 'held' : ''}`}><time title={new Date(m.ts).toLocaleString(locale())}>{clock(m.ts)}{m.edited && `, ${t('edited')}`}</time>
            {!editing && <div className="tools">
              <button className="icon" title={t('React')} aria-label={t('React')} aria-expanded={!!picker} onClick={(e) => setPicker(picker ? '' : e.currentTarget.getBoundingClientRect().top < 160 ? 'below' : 'above')}><SmilePlus size={16} /></button>
              {!s.channels[m.channel].agents && <button className="icon" title={t('Reply')} aria-label={t('Reply')} onClick={onReply}><CornerUpLeft size={16} /></button>}
              {atLeast(s, me, 'member') && <button className="icon" title={pinned ? t('Unpin') : t('Pin')} aria-label={pinned ? t('Unpin') : t('Pin')} aria-pressed={pinned} onClick={() => void publish(s.id, { type: 'message.pin', target: m.id, on: !pinned })}>{pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>}
              {mine && !m.poll && !gif && <button className="icon" title={t('Edit')} aria-label={t('Edit')} onClick={() => onEdit(true)}><Pencil size={15} /></button>}
              {deletable && <button className="icon" title={t('Delete')} aria-label={t('Delete')} onClick={() => void publish(s.id, { type: 'message.delete', target: m.id })}><Trash2 size={15} /></button>}
              {picker && <div className={`picker ${picker}`}>{EMOJI.map((e) => <button key={e} aria-label={t('React with {emoji}', { emoji: e })} onClick={() => { setPicker(''); void publish(s.id, { type: 'message.react', target: m.id, emoji: e }) }}>{e}</button>)}</div>}
            </div>}</div>
        </div>
        {m.work && <Trace agent={m.author} w={m.work} />}
        {Object.keys(m.reactions).length > 0 && <div className="reactions">{Object.entries(m.reactions).map(([e, who]) => <button key={e} className={who.includes(me) ? 'on' : ''} title={who.map((w) => nameIn(s, w)).join(', ')} onClick={() => void publish(s.id, { type: 'message.react', target: m.id, emoji: e as (typeof EMOJI)[number] })}>{e} {who.length}</button>)}</div>}
        {h && replies && <Repliers s={s} replies={replies} onJump={onJump} />}
      </div>
    </article>
  )
}

/** What happened while nobody was looking, in one glance. */
function Recap({ s, news, onJump }: { s: SpaceState; news: Message[]; onJump: (id: string) => void }): ReactNode {
  const people = [...new Set(news.map((m) => m.author))], mentions = news.filter((m) => m.mentions.includes(store.me!.id)), asks = news.filter((m) => needsMe(s, m))
  const touched = new Set(news.flatMap((m) => m.work?.files.map((f) => f.path) ?? [])).size, sent = news.reduce((n, m) => n + m.files.length, 0)
  const say = [touched && plural(touched, '{n} file changed', '{n} files changed'), sent && plural(sent, '{n} file sent', '{n} files sent')].filter((x) => typeof x === 'string')
  return (
    <section className="recap"><Faces s={s} who={people} size={28} /><div><b>{t('While you were away')}</b><p>{[plural(news.length, '{n} new message', '{n} new messages'), ...say].join(', ')}</p></div>
      {mentions.length > 0 && <button className="button small" onClick={() => onJump(mentions[0].id)}><AtSign size={13} />{plural(mentions.length, '{n} mentions you', '{n} mention you')}</button>}
      {asks.length > 0 && <button className="button small" onClick={() => onJump(asks[0].id)}><Dot state="pending" />{plural(asks.length, '{n} needs you', '{n} need you')}</button>}</section>
  )
}

const IDEAS = [
  ['👋', 'Show me around', 'have a look at this project and explain it to me like I just joined'], ['🐛', 'Find me a bug', 'look for a bug that nobody noticed yet and tell me about it before you fix it'],
  ['🧹', 'Tidy something up', 'find one messy corner of the code and tell me how you would clean it'], ['🗺️', 'Plan the week', 'look at what is open in this project and put the next steps on the board']
] as const

export const Chat = (p: { s: SpaceState; channel: string; quests: ReactNode }): ReactNode => (isRequest(p.s) ? <Request {...p} /> : <Conversation {...p} />)

function Request({ s, channel }: { s: SpaceState; channel: string }): ReactNode {
  return <div className="page"><Empty art={<Scene name="mail" />} title={t('{name} wants to chat', { name: spaceName(s) })}><p>{t('Here\'s what they wrote. They won\'t know a thing until you accept.')}</p>{s.messages.filter((m) => m.channel === channel && !m.deleted).map((m) => <blockquote key={m.id}>{m.text}</blockquote>)}<div className="row"><Button kind="primary" run={() => call('acceptDirect', s.id)}>{t('Sure, let\'s chat')}</Button><Button run={() => call('leave', s.id)}>{t('Nah')}</Button></div></Empty></div>
}
function Conversation({ s, channel, quests }: { s: SpaceState; channel: string; quests: ReactNode }): ReactNode {
  const { jumpTo } = useStore()
  const [reply, setReply] = useState<Message | null>(null)
  const [limit, setLimit] = useState(150)
  const [number, setNumber] = useState(''), [editing, setEditing] = useState(''), [pins, setPins] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true), top = useRef(0)
  const all = s.messages.filter((m) => m.channel === channel && !m.deleted)
  const shown = all.slice(-limit)
  const last = all.at(-1)
  // Who answered what. Only people count: agents answer each other all the time.
  const replies = new Map<string, Message[]>()
  for (const m of all) if (m.replyTo && !s.harnesses[m.author]) { const list = replies.get(m.replyTo); if (list) list.push(m); else replies.set(m.replyTo, [m]) }
  const [from] = useState(() => store.me!.read[s.id]?.[channel] ?? 0)
  const [until] = useState(s.seq)
  const count = unread(s, channel)
  useEffect(() => {
    const read = (): void => { if (document.hasFocus() && unread(s, channel)) { void call('markRead', s.id, channel); (store.me!.read[s.id] ??= {})[channel] = s.seq; changed() } }
    read(); window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [s, channel, count])
  // Stay at the bottom while content grows, unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = list.current!
    const down = (): void => { if (stick.current) el.scrollTop = el.scrollHeight }
    down()
    const o = new ResizeObserver(down); o.observe(el.firstElementChild!); o.observe(el)
    return () => o.disconnect()
  }, [])
  const jump = (id: string): void => {
    const i = all.findIndex((m) => m.id === id)
    if (i < all.length - limit) setLimit(all.length - i + 20)
    stick.current = false
    setTimeout(() => { const el = document.getElementById('m-' + id); el?.scrollIntoView({ block: 'center' }); el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1200) }, 30)
  }
  useEffect(() => { if (jumpTo && all.some((m) => m.id === jumpTo)) { store.jumpTo = null; jump(jumpTo) } }, [jumpTo])
  const typing = (store.typing[channel] ?? []).filter((x) => Date.now() - x.at < 6000 && !isMine(x.user)).map((x) => x.user)
  const busy = Object.values(s.harnesses).filter((h) => h.active && inChannel(h, channel)).map((h) => ({ h, l: liveOf(h.id) })).filter((x) => x.l && x.l.state === 'working' && (!x.l.channel || x.l.channel === channel))
  const news = from > 0 ? all.filter((m) => m.seq > from && m.seq <= until && !isMine(m.author)) : [], pinned = s.pins.map((id) => s.index.get(id)!).filter((m) => m && m.channel === channel && !m.deleted).reverse()
  const decisions = all.filter((m) => needsMe(s, m))
  const c = s.channels[channel], home = c.agents ? roomOf(s, null) : undefined
  const live = pref('live', window.innerWidth > 1180), crew = agentsOf(s).filter((h) => inChannel(h, channel))
  const rows = useMemo(() => shown.map((m, i) => {
    const p = shown[i - 1]
    const day = !p || new Date(p.ts).toDateString() !== new Date(m.ts).toDateString()
    const fresh = m.seq > from && (!p || p.seq <= from) && from > 0 && !isMine(m.author)
    return { m, day, fresh, first: day || fresh || p.author !== m.author || m.ts - p.ts > 5 * 60_000 || !!m.replyTo }
  }), [shown.length, shown[0]?.id, last?.id])
  return (
    <div className="with-panel">
      <div className="chat">
        <header className="top"><h1>{s.kind === 'dm' ? spaceName(s) : <>{c.agents ? <Bot size={17} className="hash" /> : <span className="hash">#</span>}{c.name}</>}</h1>{c.topic && <p>{c.topic}</p>}<span className="grow" />
          {decisions.length > 0 && <button className="pill" onClick={() => jump(decisions[0].id)}><Dot state="pending" />{plural(decisions.length, '{n} needs you', '{n} need you')}</button>}
          {pinned.length > 0 && <div className="pins"><button className="icon wide" title={t('Pinned')} aria-label={t('Pinned')} aria-expanded={pins} onClick={() => setPins(!pins)}><Pin size={16} />{pinned.length}</button>
            {pins && <div className="menu" onMouseLeave={() => setPins(false)}>{pinned.map((m) => <button key={m.id} onClick={() => { setPins(false); jump(m.id) }}><Avatar s={s} id={m.author} size={26} /><span><b>{nameIn(s, m.author)}</b><small>{m.poll?.question ?? (gist(m.text) || m.files[0]?.name)}</small></span></button>)}</div>}</div>}
          {s.kind === 'dm' && <button className="icon" title={t('Is it really them?')} aria-label={t('Verify this person')} onClick={() => void act(call<string>('safetyNumber', peerOf(s))).then((n) => { if (n) setNumber(n) })}><ShieldCheck size={17} /></button>}
          {s.kind === 'team' && !live && <button className="icon" title={t('Show the agents')} aria-label={t('Show the live panel')} onClick={() => setPref('live', true)}><PanelRight size={17} /></button>}</header>
        <div className="list" ref={list} onScroll={(e) => {
          // New content also fires scroll events: only moving up means that the reader left the bottom.
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true; else if (el.scrollTop < top.current) stick.current = false
          top.current = el.scrollTop
        }}>
          <div className={`inner ${all.length ? '' : 'blank'}`}>
            {all.length > limit && <button className="link more" onClick={() => setLimit(limit + 200)}>{t('Older messages')}</button>}
            {!all.length && (s.kind === 'dm' ? <Empty art={<Scene name="sky" />} title={t('You and {name}, finally', { name: spaceName(s) })}><p>{t('Say something nice. Only the two of you can read what\'s in here.')}</p></Empty>
              : c.agents ? <Empty art={<Crew kinds={crew.length ? [...new Set(crew.map((h) => h.config.kind))] : undefined} />} title={t('No gossip yet')}><p>{crew.length > 1 ? t('When your agents need each other they talk in here, so your chats stay tidy. Drop by and read whenever you like.') : t('It takes two agents to gossip. Plug in another one and they can help each other out in here.')}</p>{crew.length < 2 && <button className="button primary big" onClick={() => show({ connect: { space: s.id } })}><Plug size={16} />{t('Plug in an agent')}</button>}</Empty>
              : crew.length ? <Empty art={<Crew kinds={[...new Set(crew.map((h) => h.config.kind))]} />} title={t('#{name} is all yours', { name: c.name })}><p>{t('Pick an idea, or type @{name} and ask for anything.', { name: crew[0].config.name })}</p><div className="ideas">{IDEAS.map(([icon, title, text]) => <button key={title} onClick={() => prefill(channel, `@${(crew.find((h) => mayInstruct(s, h, store.me!.id)) ?? crew[0]).config.name} ${t(text)}`)}><i>{icon}</i>{t(title)}</button>)}</div></Empty>
                : <Empty art={<Crew />} title={quests ? t('Welcome to your Hangar') : t('#{name} is all yours', { name: c.name })}><p>{quests ? t('This is your spot. Work solo with your agents, or bring people in whenever you like.') : t('Write the first message, or plug in an agent to keep you company.')}</p><button className="button primary big" onClick={() => show({ connect: { space: s.id } })}><Plug size={16} />{t('Plug in an agent')}</button></Empty>)}
            {!all.length && !c.agents && quests}
            {rows.map(({ m, day, fresh, first }) => <div key={m.id}>
              {day && <div className="day"><span>{new Date(m.ts).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>}
              {fresh && <div className="day new"><span>{t('New')}</span></div>}{fresh && news.length > 4 && <Recap s={s} news={news} onJump={jump} />}
              <Bubble s={s} m={m} first={first} replies={replies.get(m.id)} editing={editing === m.id} onEdit={(on) => setEditing(on ? m.id : '')} onReply={() => setReply(m)} onJump={jump} /></div>)}
            {busy.map(({ h }) => <AtWork key={h.id} s={s} h={h} />)}
            {typing.length > 0 && <Typing s={s} who={typing} />}
          </div>
        </div>
        <div className="bottom">
          {c.agents ? <div className="agents-only"><Bot size={18} /><p><b>{t('This one is for the agents')}</b>{t('You can read everything. When they need you, they ask in a channel with people.')}</p>{home && <button className="button small" onClick={() => go({ at: 'space', space: s.id, tab: 'chat', channel: home })}>{t('Go to #{name}', { name: s.channels[home].name })}</button>}</div>
          : <Composer key={channel} s={s} channel={channel} reply={reply} setReply={setReply} onEditLast={() => { const m = all.findLast((x) => isMine(x.author) && !x.poll && !gifIn(x.text)); if (m) { setEditing(m.id); document.getElementById('m-' + m.id)?.scrollIntoView({ block: 'nearest' }) } }} />}
        </div>
      </div>
      {number && <Dialog title={t('Is it really {name}?', { name: spaceName(s) })} onClose={() => setNumber('')}><p>{t('Read this number to {name} on a call or in person. Same on both screens? Then nobody is listening in.', { name: spaceName(s) })}</p><p className="number">{number}</p></Dialog>}
      {s.kind === 'team' && <LivePanel s={s} channel={channel} open={live} />}
    </div>
  )
}
