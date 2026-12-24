import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleDot, CircleCheck, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, LoaderCircle, Lock, Plus, RefreshCw, Star, Tag, Trash2 } from 'lucide-react'
import type { GhItem, GhRepo } from '../../../main/github.ts'
import { can, type SpaceState } from '../../../shared/reducer.ts'
import { ago, call, publish, store } from '../store.ts'
import { Button, Dialog, Empty, Field } from './ui.tsx'

const TABS = [['pulls', 'Pull requests'], ['issues', 'Issues'], ['runs', 'Actions'], ['releases', 'Releases']] as const
type Tab = (typeof TABS)[number][0]

export function Repos({ s }: { s: SpaceState }): ReactNode {
  const [repo, setRepo] = useState(s.repos[0] ?? ''), [tab, setTab] = useState<Tab>('pulls'), [adding, setAdding] = useState(false)
  const [data, setData] = useState<Record<string, GhRepo>>({}), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [closed, setClosed] = useState(false)
  const allowed = can(s, store.me!.id, 'linkRepos')
  const current = s.repos.includes(repo) ? repo : s.repos[0] ?? ''
  const load = useCallback((force = false) => {
    if (!current) return
    setBusy(true)
    call<GhRepo>('repo', current, force).then((r) => { setData((d) => ({ ...d, [current]: r })); setError('') }).catch((e: Error) => setError(e.message)).finally(() => setBusy(false))
  }, [current])
  useEffect(() => { setError(''); load(); const t = setInterval(load, 60_000); return () => clearInterval(t) }, [load, store.me!.github])
  const r = data[current]
  const open = (i: GhItem): boolean => closed || i.state === 'open'
  const count: Record<Tab, number> = r ? { pulls: r.pulls.filter((i) => i.state === 'open').length, issues: r.issues.filter((i) => i.state === 'open').length, runs: r.runs.filter((x) => x.status !== 'completed').length, releases: r.releases.length } : { pulls: 0, issues: 0, runs: 0, releases: 0 }
  return (
    <div className="page"><header className="top drag"><h1>Repositories</h1><span className="grow" />{current && <button className="icon" aria-label="Refresh" title="Refresh" disabled={busy} onClick={() => load(true)}><RefreshCw size={15} className={busy ? 'spin' : ''} /></button>}{allowed && <button className="button primary" onClick={() => setAdding(true)}><Plus size={14} />Link</button>}</header>
      {!s.repos.length ? <Empty title="No repository linked"><p>Public repositories work right away. For private ones, connect GitHub in Settings: everyone sees them with their own access.</p></Empty> : <>
        <div className="repo-bar">{s.repos.map((x) => <button key={x} className={x === current ? 'on' : ''} onClick={() => setRepo(x)}>{x}</button>)}</div>
        {error && <p className="alert">{error}</p>}
        {r && <div className="repo"><div className="repo-head"><p>{r.private && <Lock size={13} />}{r.description || 'No description'}</p><span><Star size={13} />{r.stars}</span><time>updated {ago(r.fetchedAt)}</time>{allowed && <button className="icon" aria-label="Unlink" title="Unlink" onClick={() => void publish(s.id, { type: 'repo.remove', repo: current })}><Trash2 size={14} /></button>}</div>
          <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}<em>{count[k] || ''}</em></button>)}<span className="grow" />{(tab === 'pulls' || tab === 'issues') && <button className="link" onClick={() => setClosed(!closed)}>{closed ? 'Only open' : 'Show closed'}</button>}</div>
          <div className="rows">
            {(tab === 'pulls' || tab === 'issues') && r[tab].filter(open).map((i) => <a key={i.number} href={i.url} target="_blank" rel="noreferrer"><span className={`gh ${i.state} ${i.draft ? 'draft' : ''}`}>{tab === 'issues' ? (i.state === 'open' ? <CircleDot size={16} /> : <CircleCheck size={16} />) : i.state === 'merged' ? <GitMerge size={16} /> : i.state === 'closed' ? <GitPullRequestClosed size={16} /> : i.draft ? <GitPullRequestDraft size={16} /> : <GitPullRequest size={16} />}</span><span className="t"><b>{i.title}</b>{i.labels.map((l) => <span className="tag" key={l.name}><i style={{ background: `#${l.color}` }} />{l.name}</span>)}<small>#{i.number} by {i.author}</small></span><time>{ago(Date.parse(i.at))}</time></a>)}
            {tab === 'runs' && r.runs.map((x) => <a key={x.id} href={x.url} target="_blank" rel="noreferrer"><span className={`gh ${x.status === 'completed' ? x.conclusion : 'running'}`}>{x.status !== 'completed' ? <LoaderCircle size={16} className="spin" /> : x.conclusion === 'success' ? <CircleCheck size={16} /> : <CircleX size={16} />}</span><span className="t"><b>{x.title || x.name}</b><small>{x.name} on {x.branch}, {x.status === 'completed' ? x.conclusion?.replace('_', ' ') : x.status.replace('_', ' ')}</small></span><time>{ago(Date.parse(x.at))}</time></a>)}
            {tab === 'releases' && r.releases.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><span className="gh open"><Tag size={16} /></span><span className="t"><b>{x.name}</b><small>{x.tag}</small></span><time>{ago(Date.parse(x.at))}</time></a>)}
            {(tab === 'runs' ? r.runs : tab === 'releases' ? r.releases : r[tab].filter(open)).length === 0 && <p className="muted pad">Nothing here.</p>}
          </div></div>}
        {!r && !error && <div className="pad"><span className="loading" /></div>}</>}
      {adding && <Link s={s} onClose={() => setAdding(false)} done={setRepo} />}</div>
  )
}
function Link({ s, onClose, done }: { s: SpaceState; onClose: () => void; done: (r: string) => void }): ReactNode {
  const [v, setV] = useState('')
  const name = v.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '').split('/').slice(0, 2).join('/')
  return <Dialog title="Link a repository" onClose={onClose} foot={<Button kind="primary" disabled={!name.includes('/')} run={async () => { await call('repo', name); await call('publish', s.id, { type: 'repo.add', repo: name }); done(name); onClose() }}>Link</Button>}><Field label="Repository" hint={store.me!.github ? 'Public or private' : 'Public. Connect GitHub in Settings to add private ones.'}><input autoFocus placeholder="owner/name or GitHub link" value={v} onChange={(e) => setV(e.target.value)} /></Field></Dialog>
}
