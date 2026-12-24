// What the agents of a team are working on, with GitHub next to it.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleCheck, CircleDot, CircleX, FolderOpen, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, LoaderCircle, Lock, Plus, RefreshCw, Search, Star, Tag, Trash2 } from 'lucide-react'
import type { GhItem, GhMine, GhRepo } from '../../../main/github.ts'
import type { Harness, SpaceState } from '../../../shared/reducer.ts'
import { can } from '../../../shared/reducer.ts'
import { plural, t } from '../../../shared/i18n.ts'
import { act, agentsOf, ago, call, folderName, isMine, liveOf, moodOf, nameIn, publish, show, store, toast, useStore } from '../store.ts'
import { say } from './activity.tsx'
import { Button, Dialog, Dot, Empty, GitHubMark, Logo } from './ui.tsx'
import { Scene } from './art.tsx'

const TABS = [['pulls', 'Pull requests'], ['issues', 'Issues'], ['runs', 'Actions'], ['releases', 'Releases']] as const
type Tab = (typeof TABS)[number][0]
/** The repo of an agent, or the name of its folder when the code is not on GitHub. Folders are only known for your own agents. */
function placeOf(h: Harness): { repo: string | null; folder: string } {
  const own = isMine(h.owner) ? store.me!.harnesses.find((x) => x.id === h.id) : undefined
  return { repo: h.repo ?? own?.repo ?? null, folder: folderName(own?.dir) }
}

function AtWorkOn({ s, h, on, onPick }: { s: SpaceState; h: Harness; on: boolean; onPick: (repo: string) => void }): ReactNode {
  const { repo, folder } = placeOf(h), l = liveOf(h.id), mood = moodOf(h.id), step = l?.steps.at(-1)
  const add = l?.files.reduce((n, f) => n + f.add, 0) ?? 0, del = l?.files.reduce((n, f) => n + f.del, 0) ?? 0
  return (
    <button className={`working-on ${mood.state} ${on ? 'on' : ''}`} disabled={!repo} title={repo ?? folder} onClick={() => onPick(repo!)}>
      <header><Logo kind={h.config.kind} size={34} /><span><b>{h.config.name}</b><small>{isMine(h.owner) ? t('yours') : t('with {name}', { name: nameIn(s, h.owner) })}</small></span><span className={`state ${mood.state}`} title={mood.hint}><Dot state={mood.state} />{mood.label}</span></header>
      <p>{repo ? <GitHubMark size={15} /> : <FolderOpen size={15} />}<b>{repo ?? folder}</b></p>
      <footer>{l?.branch ? <span><GitBranch size={13} />{l.branch}</span> : <span>{repo ? '' : t('Only on this computer, not on GitHub')}</span>}{!!l?.files.length && <em>{plural(l.files.length, '{n} file', '{n} files')} <b className="add">+{add}</b> <b className="del">-{del}</b></em>}</footer>
      {mood.state === 'working' && step && <small className="cut-line">{say(step)}</small>}
    </button>
  )
}
export function Repos({ s }: { s: SpaceState }): ReactNode {
  const { me } = useStore()
  const crew = agentsOf(s).filter((h) => { const p = placeOf(h); return p.repo || p.folder })
  // Those that agents work on come first, then those that people linked.
  const list = [...new Set([...crew.flatMap((h) => placeOf(h).repo ?? []), ...s.repos])]
  const [repo, setRepo] = useState(''), [tab, setTab] = useState<Tab>('pulls'), [adding, setAdding] = useState(false)
  const [data, setData] = useState<Record<string, GhRepo>>({}), [error, setError] = useState(''), [busy, setBusy] = useState(false), [closed, setClosed] = useState(false)
  const allowed = can(s, me!.id, 'linkRepos'), current = list.includes(repo) ? repo : list[0] ?? ''
  const load = useCallback((force = false) => {
    if (!current) return
    setBusy(true)
    call<GhRepo>('repo', current, force).then((r) => { setData((d) => ({ ...d, [current]: r })); setError('') }).catch((e: Error) => setError(e.message)).finally(() => setBusy(false))
  }, [current])
  useEffect(() => { setError(''); load(); const i = setInterval(load, 60_000); return () => clearInterval(i) }, [load, me!.github])
  const r = data[current]
  const open = (i: GhItem): boolean => closed || i.state === 'open'
  const count: Record<Tab, number> = r ? { pulls: r.pulls.filter((i) => i.state === 'open').length, issues: r.issues.filter((i) => i.state === 'open').length, runs: r.runs.filter((x) => x.status !== 'completed').length, releases: r.releases.length } : { pulls: 0, issues: 0, runs: 0, releases: 0 }
  return (
    <div className="page"><header className="top"><h1>{t('Repos')}</h1><span className="grow" />{current && <button className="icon" aria-label={t('Refresh')} title={t('Refresh')} disabled={busy} onClick={() => load(true)}><RefreshCw size={15} className={busy ? 'spin' : ''} /></button>}{allowed && (list.length > 0 || crew.length > 0) && <button className="button primary" onClick={() => setAdding(true)}><Plus size={15} />{t('Add one')}</button>}</header>
      {crew.length > 0 && <><h2 className="cap">{t('Your agents work here')}</h2><div className="crew-repos">{crew.map((h) => <AtWorkOn key={h.id} s={s} h={h} on={placeOf(h).repo === current} onPick={setRepo} />)}</div></>}
      {!list.length ? !crew.length && <Empty art={<Scene name="repo" width={270} />} title={t('No repos yet')}><p>{t('As soon as an agent works in a repo, it shows up here with its pull requests, issues, builds and releases. You can add others yourself.')}</p>{allowed && <button className="button primary big" onClick={() => setAdding(true)}><Plus size={16} />{t('Add a repo')}</button>}</Empty> : <>
        {list.length > 1 && <div className="repo-bar">{list.map((x) => <button key={x} className={x === current ? 'on' : ''} onClick={() => setRepo(x)}>{x}</button>)}</div>}
        {error && <div className="alert row"><span className="grow">{t(error)}</span>{!me!.github && <button className="button small" onClick={() => show({ settings: 'github' })}><GitHubMark size={14} />{t('Connect GitHub')}</button>}</div>}
        {r && <div className="repo"><div className="repo-head"><p>{r.private && <Lock size={13} />}{r.description || t('No description, very mysterious')}</p><span><Star size={13} />{r.stars}</span><time>{t('updated {ago}', { ago: ago(r.fetchedAt) })}</time>{allowed && s.repos.includes(current) && <button className="icon" aria-label={t('Remove this repo')} title={t('Remove this repo')} onClick={() => void publish(s.id, { type: 'repo.remove', repo: current })}><Trash2 size={14} /></button>}</div>
          <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(l)}<em>{count[k] || ''}</em></button>)}<span className="grow" />{(tab === 'pulls' || tab === 'issues') && <button className="link" onClick={() => setClosed(!closed)}>{closed ? t('Only open ones') : t('Show closed too')}</button>}</div>
          <div className="rows">
            {(tab === 'pulls' || tab === 'issues') && r[tab].filter(open).map((i) => <a key={i.number} href={i.url} target="_blank" rel="noreferrer"><span className={`gh ${i.state} ${i.draft ? 'draft' : ''}`}>{tab === 'issues' ? (i.state === 'open' ? <CircleDot size={16} /> : <CircleCheck size={16} />) : i.state === 'merged' ? <GitMerge size={16} /> : i.state === 'closed' ? <GitPullRequestClosed size={16} /> : i.draft ? <GitPullRequestDraft size={16} /> : <GitPullRequest size={16} />}</span><span className="t"><b>{i.title}</b>{i.labels.map((l) => <span className="tag" key={l.name}><i style={{ background: `#${l.color}` }} />{l.name}</span>)}<small>#{i.number}, {i.author}</small></span><time>{ago(Date.parse(i.at))}</time></a>)}
            {tab === 'runs' && r.runs.map((x) => <a key={x.id} href={x.url} target="_blank" rel="noreferrer"><span className={`gh ${x.status === 'completed' ? x.conclusion : 'running'}`}>{x.status !== 'completed' ? <LoaderCircle size={16} className="spin" /> : x.conclusion === 'success' ? <CircleCheck size={16} /> : <CircleX size={16} />}</span><span className="t"><b>{x.title || x.name}</b><small>{x.name}, {x.branch}</small></span><time>{ago(Date.parse(x.at))}</time></a>)}
            {tab === 'releases' && r.releases.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><span className="gh open"><Tag size={16} /></span><span className="t"><b>{x.name}</b><small>{x.tag}</small></span><time>{ago(Date.parse(x.at))}</time></a>)}
            {(tab === 'runs' ? r.runs : tab === 'releases' ? r.releases : r[tab].filter(open)).length === 0 && <Empty small art={<Scene name="mail" width={170} />} title={t('All quiet')}><p>{closed || tab === 'runs' || tab === 'releases' ? t('Nothing here yet.') : t('Nothing open right now.')}</p></Empty>}
          </div></div>}
        {!r && !error && <span className="loading center" />}</>}
      {adding && <Link s={s} known={list} onClose={() => setAdding(false)} done={setRepo} />}</div>
  )
}

/** Your own repos to pick from, or any other one by name. */
function Link({ s, known, onClose, done }: { s: SpaceState; known: string[]; onClose: () => void; done: (r: string) => void }): ReactNode {
  const { me } = useStore()
  const [q, setQ] = useState(''), [mine, setMine] = useState<GhMine[] | null>(null), [cli, setCli] = useState(false), [problem, setProblem] = useState('')
  useEffect(() => { if (me!.github) void call<GhMine[]>('myRepos').then(setMine, (e: Error) => { setMine([]); setProblem(e.message) }); else void call<boolean>('hasGithubCli').then(setCli, () => {}) }, [me!.github])
  const typed = q.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '').split('/').slice(0, 2).join('/'), words = typed.toLowerCase()
  const shown = (mine ?? []).filter((x) => !s.repos.includes(x.repo) && `${x.repo} ${x.description}`.toLowerCase().includes(words)).slice(0, 100)
  const other = /^[\w.-]+\/[\w.-]+$/.test(typed) && !mine?.some((x) => x.repo.toLowerCase() === words)
  const add = async (repo: string): Promise<void> => { await call('repo', repo); if (!s.repos.includes(repo)) await call('publish', s.id, { type: 'repo.add', repo }); done(repo); onClose() }
  const row = (repo: string, about: ReactNode, secret = false): ReactNode => <li key={repo}><GitHubMark size={20} /><span><b>{repo}{secret && <Lock size={12} />}</b><small className="cut-line">{about}</small></span>{known.includes(repo) && s.repos.includes(repo) ? <span className="muted">{t('Already here')}</span> : <Button kind="small" run={() => add(repo)}>{t('Add it')}</Button>}</li>
  return (
    <Dialog title={t('Add a repo')} size="steps" onClose={onClose}>
      <label className="searchbox big"><Search size={16} /><input autoFocus placeholder={me!.github ? t('Search your repos, or paste a GitHub link') : t('owner/name or a GitHub link')} aria-label={t('Which one?')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && other) void act(add(typed)) }} /></label>
      {!me!.github && <div className="launch"><GitHubMark size={34} /><div><b>{t('See your own repos here')}</b><p>{t('Connect GitHub once and pick from your list, private ones included.')}</p></div>{cli ? <Button kind="primary" run={() => call<string>('githubCli').then((l) => toast(t('Hey {name}, you\'re in', { name: l })))}>{t('Use my GitHub login')}</Button> : <button className="button primary" onClick={() => { onClose(); show({ settings: 'github' }) }}>{t('Connect GitHub')}</button>}</div>}
      {problem && <p className="alert">{t(problem)}</p>}
      {other && <ul className="pick-repo">{row(typed, t('Any public repo works, yours or not'))}</ul>}
      {me!.github && (mine === null ? <span className="loading center" /> : <ul className="pick-repo">{shown.map((x) => row(x.repo, x.description || t('updated {ago}', { ago: ago(Date.parse(x.at)) }), x.private))}</ul>)}
      {mine && !shown.length && !other && <Empty small art={<Scene name="search" width={170} />} title={t('Nope, nothing')}><p>{t('Not in your list. Write owner/name to add any public repo.')}</p></Empty>}
    </Dialog>
  )
}
