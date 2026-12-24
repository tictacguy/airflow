import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { ArrowUp, CornerUpLeft, File as FileIcon, FileText, PanelRight, Paperclip, Pencil, ShieldCheck, SmilePlus, Trash2, Vote, X } from 'lucide-react'
import { EMOJI, type FileRef } from '../../../shared/events.ts'
import { atLeast, can, eligibleVoters, inChannel, mayInstruct, votesNeeded, type Message, type SpaceState } from '../../../shared/reducer.ts'
import { findMentions, mentionables, splitMentions } from '../../../shared/mentions.ts'
import { act, bytes, call, changed, channelTitle, clock, isMine, isRequest, liveOf, nameIn, needsMe, peerOf, publish, spaceName, store, unread, useStore } from '../store.ts'
import { Avatar, Button, Dialog, Dot, Empty, Field } from './ui.tsx'
import { LivePanel } from './harness.tsx'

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
const Text = memo(function Text({ s, text }: { s: SpaceState; text: string }): ReactNode {
  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false }], rehypeMentions(s)]}
        components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>, img: ({ src, alt }) => <a href={String(src)} target="_blank" rel="noreferrer">{alt || 'image'}</a> }}>{text}</Markdown>
    </div>
  )
}, (a, b) => a.text === b.text)

const images = new Map<string, string>()
function Attachment({ f }: { f: FileRef }): ReactNode {
  const isImage = /^image\/(png|jpeg|gif|webp)$/.test(f.mime)
  const [src, setSrc] = useState(images.get(f.blob))
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(false)
  useEffect(() => {
    if (!isImage || src || store.status !== 'online') return
    let live = true
    call<Uint8Array<ArrayBuffer>>('file', f).then((d) => { const u = URL.createObjectURL(new Blob([d], { type: f.mime })); images.set(f.blob, u); if (live) setSrc(u) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [f, isImage, src, store.status])
  if (isImage && !failed) return (
    <>
      <button className="shot" onClick={() => setZoom(true)} aria-label={`Open ${f.name}`}>{src ? <img src={src} alt={f.name} /> : <span className="loading" />}</button>
      {zoom && src && <Dialog title={f.name} wide onClose={() => setZoom(false)} foot={<Button run={() => call('saveFile', f)}>Save</Button>}><img className="full" src={src} alt={f.name} /></Dialog>}
    </>
  )
  return (
    <button className="file" onClick={() => void act(call('saveFile', f))}>
      {/text|pdf|json/.test(f.mime) ? <FileText size={18} /> : <FileIcon size={18} />}<span><b>{f.name}</b><small>{failed ? 'Not available any more' : bytes(f.size)}</small></span>
    </button>
  )
}

export function PollCard({ s, m }: { s: SpaceState; m: Message }): ReactNode {
  const p = m.poll!, me = store.me!.id
  const voters = eligibleVoters(s, p, m.author)
  const need = votesNeeded(p.rule, voters.length)
  const open = p.status === 'open', allowed = open && voters.includes(me)
  const count = (o: number): number => voters.filter((v) => p.votes[v] === o).length
  const rule = p.rule.mode === 'first' ? 'First vote decides' : p.approval ? `${need} approvals needed` : `First option with ${need} votes wins`
  const who = p.rule.voters === 'harness-owner' ? `only ${voters.map((v) => (isMine(v) ? 'you' : nameIn(s, v))).join('') || 'the owner'} can answer` : { member: 'everyone can vote', admin: 'admins can vote', owner: 'the owner can vote' }[p.rule.voters]
  const outcome = p.status === 'closed' ? 'Closed without a decision' : p.result === null ? null : p.options[p.result]
  return (
    <section className={`poll ${p.approval ? 'approval' : ''} ${p.status} ${p.approval && p.result === 2 ? 'denied' : ''}`}>
      <div className="poll-top"><span className="tag">{p.approval ? 'Approval' : 'Poll'}{p.capability && ` · ${p.capability}`}</span><Dot state={open ? 'pending' : p.status === 'closed' ? 'offline' : 'done'} /></div>
      <h4>{p.question}</h4>
      {p.detail && (p.approval ? <pre className="detail">{p.detail}</pre> : <Text s={s} text={p.detail} />)}
      {p.approval
        ? open && allowed
          ? <div className="row">{p.options.map((o, i) => <Button key={o} kind={(i === 0 ? 'primary' : i === 2 ? 'danger' : '') + (p.votes[me] === i ? ' picked' : '')} run={() => call('publish', s.id, { type: 'poll.vote', poll: p.id, option: i })}>{o}</Button>)}</div>
          : outcome && <p className="outcome">{p.status === 'decided' ? ['Approved', 'Approved for 1 hour', 'Denied'][p.result!] : outcome}{p.status === 'decided' && ` by ${voters.filter((v) => (p.result === 2 ? p.votes[v] === 2 : v in p.votes)).map((v) => nameIn(s, v)).join(', ')}`}</p>
        : <div className="options">{p.options.map((o, i) => (
          <button key={i} disabled={!allowed} aria-pressed={p.votes[me] === i} className={(p.votes[me] === i ? 'mine ' : '') + (p.result === i ? 'won' : '')} onClick={() => void publish(s.id, { type: 'poll.vote', poll: p.id, option: i })}>
            <i style={{ width: `${(count(i) / Math.max(need, ...p.options.map((_, k) => count(k)), 1)) * 100}%` }} /><span>{o}</span><em>{count(i) || ''}</em>
          </button>))}</div>}
      <footer><span>{open ? `${rule}, ${who}` : p.approval ? '' : outcome && p.status === 'decided' ? `Decided: ${outcome}` : outcome}</span>
        {open && (isMine(m.author) || isMine(s.harnesses[m.author]?.owner ?? '') || atLeast(s, me, 'admin')) && <button className="link" onClick={() => void publish(s.id, { type: 'poll.close', poll: p.id })}>Close</button>}</footer>
    </section>
  )
}

function Bubble({ s, m, first, onReply, onJump }: { s: SpaceState; m: Message; first: boolean; onReply: () => void; onJump: (id: string) => void }): ReactNode {
  const mine = isMine(m.author), h = s.harnesses[m.author]
  const [editing, setEditing] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const quoted = m.replyTo ? s.index.get(m.replyTo) : null
  const deletable = mine || isMine(h?.owner ?? '') || atLeast(s, store.me!.id, 'admin')
  return (
    <article id={'m-' + m.id} className={`msg ${mine ? 'mine' : ''} ${h ? 'bot' : ''} ${first ? 'first' : ''}`}>
      {!mine && <div className="who">{first && <Avatar s={s} id={m.author} />}</div>}
      <div className="col">
        {first && !mine && <div className="by"><b>{nameIn(s, m.author)}</b>{h && <span className="tag">{h.owner === store.me!.id ? 'yours' : `by ${nameIn(s, h.owner)}`}</span>}</div>}
        {quoted && <button className="quote" onClick={() => onJump(quoted.id)}><b>{nameIn(s, quoted.author)}</b> {quoted.deleted ? 'Deleted message' : quoted.text.slice(0, 120) || quoted.files[0]?.name}</button>}
        <div className="line">
          {m.deleted ? <div className="bubble gone">Message deleted</div>
            : m.poll ? <PollCard s={s} m={m} />
              : editing !== null ? <form className="edit" onSubmit={(e) => { e.preventDefault(); if (editing.trim()) void publish(s.id, { type: 'message.edit', target: m.id, text: editing }); setEditing(null) }}>
                <textarea autoFocus value={editing} rows={Math.min(10, editing.split('\n').length + 1)} onChange={(e) => setEditing(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} /><small>Enter to save, Esc to cancel</small></form>
                : <div className="stack">{m.text && <div className="bubble"><Text s={s} text={m.text} /></div>}{m.files.length > 0 && <div className="files">{m.files.map((f) => <Attachment key={f.blob} f={f} />)}</div>}</div>}
          <time title={new Date(m.ts).toLocaleString()}>{clock(m.ts)}{m.edited && ', edited'}</time>
          {!m.deleted && <div className="tools">
            <button className="icon" title="React" aria-label="React" onClick={() => setPicker(!picker)}><SmilePlus size={15} /></button>
            <button className="icon" title="Reply" aria-label="Reply" onClick={onReply}><CornerUpLeft size={15} /></button>
            {mine && !m.poll && <button className="icon" title="Edit" aria-label="Edit" onClick={() => setEditing(m.text)}><Pencil size={14} /></button>}
            {deletable && <button className="icon" title="Delete" aria-label="Delete" onClick={() => void publish(s.id, { type: 'message.delete', target: m.id })}><Trash2 size={14} /></button>}
            {picker && <div className="picker">{EMOJI.map((e) => <button key={e} aria-label={`React with ${e}`} onClick={() => { setPicker(false); void publish(s.id, { type: 'message.react', target: m.id, emoji: e }) }}>{e}</button>)}</div>}
          </div>}
        </div>
        {Object.keys(m.reactions).length > 0 && <div className="reactions">{Object.entries(m.reactions).map(([e, who]) => <button key={e} className={who.includes(store.me!.id) ? 'on' : ''} title={who.map((w) => nameIn(s, w)).join(', ')} onClick={() => void publish(s.id, { type: 'message.react', target: m.id, emoji: e as (typeof EMOJI)[number] })}>{e} {who.length}</button>)}</div>}
      </div>
    </article>
  )
}

const drafts = new Map<string, string>()
function Composer({ s, channel, reply, setReply }: { s: SpaceState; channel: string; reply: Message | null; setReply: (m: Message | null) => void }): ReactNode {
  const [text, setText] = useState(drafts.get(channel) ?? '')
  const [files, setFiles] = useState<FileRef[]>([])
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ query: string; at: number; pick: number } | null>(null)
  const [polling, setPolling] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const typed = useRef(0)
  useEffect(() => { box.current?.focus() }, [channel, reply])
  useLayoutEffect(() => { const b = box.current!; b.style.height = '0'; b.style.height = Math.min(b.scrollHeight, 220) + 'px' }, [text])
  const options = menu ? mentionables(s).filter((p) => !isMine(p.id) && p.name.toLowerCase().includes(menu.query.toLowerCase())).filter((p) => !p.harness || inChannel(s.harnesses[p.id], channel)).slice(0, 8) : []

  const change = (v: string): void => {
    setText(v); drafts.set(channel, v)
    const at = box.current!.selectionStart, m = v.slice(0, at).match(/(^|\s)@([\p{L}\p{N}._ -]{0,24})$/u)
    setMenu(m ? { query: m[2], at: at - m[2].length, pick: 0 } : null)
    if (v && Date.now() - typed.current > 3000) { typed.current = Date.now(); void call('typing', s.id, channel).catch(() => {}) }
  }
  const choose = (name: string): void => {
    const next = text.slice(0, menu!.at) + name + ' ' + text.slice(menu!.at + menu!.query.length)
    const caret = menu!.at + name.length + 1
    setText(next); drafts.set(channel, next); setMenu(null)
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(caret, caret) })
  }
  const add = async (list: File[]): Promise<void> => {
    setBusy(true)
    for (const f of list.slice(0, 10 - files.length)) { const r = await act(f.arrayBuffer().then((d) => call<FileRef>('upload', s.id, f.name || 'image.png', d))); if (r) setFiles((x) => [...x, r]) }
    setBusy(false)
  }
  const send = async (): Promise<void> => {
    if (busy || (!text.trim() && !files.length)) return
    setBusy(true)
    const id = await publish(s.id, { type: 'message.send', channel, text: text.trim(), replyTo: reply?.id ?? null, mentions: findMentions(s, text), files })
    setBusy(false)
    if (id) { setText(''); drafts.delete(channel); setFiles([]); setReply(null) }
    requestAnimationFrame(() => box.current?.focus())
  }
  const mentioned = findMentions(s, text).filter((id) => s.harnesses[id]).map((id) => s.harnesses[id])
  const deaf = mentioned.find((h) => !mayInstruct(s, h, store.me!.id)), away = mentioned.find((h) => (liveOf(h.id)?.state ?? 'offline') === 'offline')
  const note = deaf ? `${deaf.config.name} takes instructions only from ${deaf.config.instruct === 'owner' ? nameIn(s, deaf.owner) : 'admins'}. It will not act on this.` : away ? `${away.config.name} is offline. It will read this when it is back.` : null
  return (
    <div className="composer" onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files]) }} onDragOver={(e) => e.preventDefault()}>
      {menu && options.length > 0 && <div className="menu" role="listbox">{options.map((o, i) => (
        <button key={o.id} role="option" aria-selected={i === menu.pick} className={i === menu.pick ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(o.name) }}><Avatar s={s} id={o.id} size={22} /><span>{o.name}</span>{o.harness && <Dot state={liveOf(o.id)?.state ?? 'offline'} />}</button>))}</div>}
      {reply && <div className="replying"><CornerUpLeft size={14} /><span>Replying to <b>{nameIn(s, reply.author)}</b> {reply.text.slice(0, 80)}</span><button className="icon" aria-label="Cancel reply" onClick={() => setReply(null)}><X size={14} /></button></div>}
      {note && <div className="note">{note}</div>}
      <textarea ref={box} rows={1} value={text} aria-label="Message" placeholder={s.kind === 'dm' ? `Write to ${spaceName(s)}…` : `Write in #${channelTitle(s, channel)}, @ to call a harness…`} onChange={(e) => change(e.target.value)}
        onPaste={(e) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void add(l) } }}
        onKeyDown={(e) => {
          if (menu && options.length) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMenu({ ...menu, pick: (menu.pick + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length }); return }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(options[menu.pick].name); return }
            if (e.key === 'Escape') { setMenu(null); return }
          }
          if (e.key === 'Escape') setReply(null)
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() }
        }} />
      {files.length > 0 && <div className="files">{files.map((f) => <span className="chip" key={f.blob}>{f.name}<button aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}><X size={12} /></button></span>)}</div>}
      <div className="bar">
        <button className="icon" title="Attach files" aria-label="Attach files" onClick={() => { setBusy(true); void act(call<FileRef[]>('pickFiles', s.id)).then((r) => { if (r) setFiles((x) => [...x, ...r].slice(0, 10)); setBusy(false) }) }}><Paperclip size={16} /></button>
        {can(s, store.me!.id, 'createPolls') && <button className="icon" title="New poll" aria-label="New poll" onClick={() => setPolling(true)}><Vote size={16} /></button>}
        <span className="grow" />{busy && <span className="loading" />}
        <button className="send" aria-label="Send" disabled={busy || (!text.trim() && !files.length)} onClick={() => void send()}><ArrowUp size={16} /></button>
      </div>
      {polling && <NewPoll s={s} channel={channel} onClose={() => setPolling(false)} />}
    </div>
  )
}
function NewPoll({ s, channel, onClose }: { s: SpaceState; channel: string; onClose: () => void }): ReactNode {
  const [q, setQ] = useState(''), [o, setO] = useState(['', ''])
  const options = o.map((x) => x.trim()).filter(Boolean)
  return (
    <Dialog title="New poll" onClose={onClose} foot={<Button kind="primary" disabled={!q.trim() || options.length < 2} run={() => call('publish', s.id, { type: 'poll.create', channel, question: q, options, detail: '', capability: null, approval: false }).then(onClose)}>Post poll</Button>}>
      <Field label="Question"><input autoFocus value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} /></Field>
      <Field label="Options">{o.map((x, i) => <input key={i} value={x} maxLength={80} aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} onChange={(e) => setO(o.map((y, k) => (k === i ? e.target.value : y)))} />)}</Field>
      {o.length < 8 && <button className="link" onClick={() => setO([...o, ''])}>Add option</button>}
    </Dialog>
  )
}

export const Chat = (p: { s: SpaceState; channel: string }): ReactNode => (isRequest(p.s) ? <Request {...p} /> : <Conversation {...p} />)

function Request({ s, channel }: { s: SpaceState; channel: string }): ReactNode {
  return <div className="chat"><Empty title={`${spaceName(s)} wants to talk to you`}><p>You can read the request below. Nothing is sent back until you accept.</p>{s.messages.filter((m) => m.channel === channel && !m.deleted).map((m) => <blockquote key={m.id}>{m.text}</blockquote>)}<div className="row"><Button kind="primary" run={() => call('acceptDirect', s.id)}>Accept</Button><Button run={() => call('leave', s.id)}>Ignore</Button></div></Empty></div>
}
function Conversation({ s, channel }: { s: SpaceState; channel: string }): ReactNode {
  useStore()
  const [reply, setReply] = useState<Message | null>(null)
  const [limit, setLimit] = useState(150)
  const [number, setNumber] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true), top = useRef(0)
  const all = s.messages.filter((m) => m.channel === channel)
  const shown = all.slice(-limit)
  const last = all.at(-1)
  const [from] = useState(() => store.me!.read[s.id]?.[channel] ?? 0)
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
  const typing = (store.typing[channel] ?? []).filter((t) => Date.now() - t.at < 6000 && !isMine(t.user)).map((t) => nameIn(s, t.user))
  const busy = Object.values(s.harnesses).filter((h) => h.active && inChannel(h, channel)).map((h) => ({ h, l: liveOf(h.id) })).filter((x) => x.l && (x.l.state === 'working' || x.l.state === 'waiting') && (!x.l.channel || x.l.channel === channel))
  const decisions = all.filter((m) => needsMe(s, m))
  const c = s.channels[channel]
  const rows = useMemo(() => shown.map((m, i) => {
    const p = shown[i - 1]
    const day = !p || new Date(p.ts).toDateString() !== new Date(m.ts).toDateString()
    const fresh = m.seq > from && (!p || p.seq <= from) && from > 0 && !isMine(m.author)
    return { m, day, fresh, first: day || fresh || p.author !== m.author || m.ts - p.ts > 5 * 60_000 || !!m.replyTo }
  }), [shown.length, shown[0]?.id, last?.id])
  return (
    <div className="with-panel">
      <div className="chat">
        <header className="top drag"><h1>{s.kind === 'dm' ? spaceName(s) : <><span className="hash">#</span>{c.name}</>}</h1>{c.topic && <p>{c.topic}</p>}<span className="grow" />
          {decisions.length > 0 && <button className="pill" onClick={() => jump(decisions[0].id)}><Dot state="pending" />{decisions.length} to decide</button>}
          {s.kind === 'dm' && <button className="icon" title="Verify this person" aria-label="Verify this person" onClick={() => void act(call<string>('safetyNumber', peerOf(s))).then((n) => { if (n) setNumber(n) })}><ShieldCheck size={16} /></button>}
          {s.kind === 'team' && <button className="icon" title="Live panel" aria-label="Live panel" aria-pressed={store.details} onClick={() => { store.details = !store.details; changed() }}><PanelRight size={16} /></button>}</header>
        <div className="list" ref={list} onScroll={(e) => {
          // New content also fires scroll events: only moving up means that the reader left the bottom.
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true; else if (el.scrollTop < top.current) stick.current = false
          top.current = el.scrollTop
        }}>
          <div className="inner">
            {all.length > limit && <button className="link more" onClick={() => setLimit(limit + 200)}>Show earlier messages</button>}
            {!all.length && <Empty title={s.kind === 'dm' ? `This is the start of your chat with ${spaceName(s)}` : `Welcome to #${c.name}`}><p>{Object.values(s.harnesses).some((h) => h.active) ? 'Type @ and pick a harness to give it something to do.' : s.kind === 'team' ? 'Connect a harness from the sidebar, then mention it here with @.' : 'Messages are encrypted on your device.'}</p></Empty>}
            {rows.map(({ m, day, fresh, first }) => <div key={m.id}>
              {day && <div className="day"><span>{new Date(m.ts).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>}
              {fresh && !day && <div className="day new"><span>New</span></div>}
              <Bubble s={s} m={m} first={first} onReply={() => setReply(m)} onJump={jump} /></div>)}
          </div>
        </div>
        <div className="bottom">
          <div className="activity" aria-live="polite">
            {busy.map(({ h, l }) => <span key={h.id}><Avatar s={s} id={h.id} size={16} /><b>{h.config.name}</b> {l!.state === 'waiting' ? 'is waiting for an answer' : l!.text || 'is working'}</span>)}
            {typing.length > 0 && <span>{typing.join(', ')} {typing.length > 1 ? 'are' : 'is'} typing…</span>}
          </div>
          <Composer key={channel} s={s} channel={channel} reply={reply} setReply={setReply} />
        </div>
      </div>
      {number && <Dialog title={`Verify ${spaceName(s)}`} onClose={() => setNumber('')}><p>Compare this number with {spaceName(s)} in person or on a call. If it is the same on both screens, nobody is in between.</p><p className="code number">{number}</p></Dialog>}
      {s.kind === 'team' && store.details && <LivePanel s={s} channel={channel} />}
    </div>
  )
}
