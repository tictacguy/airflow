// The inside of a repository, laid out the way people know it from GitHub.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, ChartNoAxesColumn, CircleCheck, CircleDot, CirclePlay, CircleX, CodeXml, Download, ExternalLink, File, Folder, GitBranch, GitCommitHorizontal, GitFork, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, History, LoaderCircle, Lock, MessagesSquare, Scale, Search, Settings2, ShieldCheck, Star, Table2, Tag } from 'lucide-react'
import type { Access, GhAsk, GhCommit, GhFile, GhItem, GhPages, GhRepo, Section } from '../../../main/github.ts'
import { plural, t } from '../../../shared/i18n.ts'
import { ago, bytes, call, show } from '../store.ts'
import { Scene } from './art.tsx'
import { Patch } from './harness.tsx'
import { Choice, CodeBox, Empty, Face, GitHubMark } from './ui.tsx'
import { Doc, sortOf } from './viewer.tsx'

/** Name on the bar, and the permission that GitHub asks for when a token is made. */
export const PARTS: Record<Section, [string, ReactNode, string]> = {
  code: ['Code', <CodeXml size={16} />, 'Contents'], issues: ['Issues', <CircleDot size={16} />, 'Issues'], pulls: ['Pull requests', <GitPullRequest size={16} />, 'Pull requests'], discussions: ['Discussions', <MessagesSquare size={16} />, 'Discussions'],
  actions: ['Actions', <CirclePlay size={16} />, 'Actions'], projects: ['Projects', <Table2 size={16} />, 'Projects'], wiki: ['Wiki', <BookOpen size={16} />, 'Contents'], security: ['Security', <ShieldCheck size={16} />, 'Dependabot alerts'],
  insights: ['Insights', <ChartNoAxesColumn size={16} />, 'Contents'], releases: ['Releases', <Tag size={16} />, 'Contents'], settings: ['Settings', <Settings2 size={16} />, 'Administration']
}
export const countOf = (r: GhRepo, k: Section): number => (k === 'issues' || k === 'pulls' ? r[k].filter((x) => x.state === 'open').length : k === 'actions' ? r.runs.filter((x) => x.status !== 'completed').length : k === 'security' ? r.alerts.length : k === 'releases' || k === 'discussions' ? r[k].length : k === 'projects' ? r.projects.filter((x) => !x.closed).length : 0)
export const whyNot = (a: Access, k: Section): string => { const name = t(PARTS[k][0]); return a === 'off' ? t('This repo doesn\'t use {name}', { name }) : a === 'none' ? t('Connect GitHub to see {name}', { name }) : k === 'settings' ? t('Only for admins of the repo') : t('Your token can\'t read {name}', { name }) }

const kept = new Map<string, unknown>()
/** Asks for a page once and shows the last copy while a new one is on its way. */
function usePage<K extends keyof GhPages>(r: GhRepo, what: K, ask: GhAsk): { data: GhPages[K] | undefined; error: string } {
  const key = JSON.stringify([r.repo, what, ask])
  const [, tick] = useState(0), [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setError('')
    call<GhPages[K]>('repoPage', r.repo, what, ask).then((x) => { if (kept.size > 200) kept.clear(); kept.set(key, x); if (live) tick((n) => n + 1) }, (e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [key, r.fetchedAt])
  return { data: kept.get(key) as GhPages[K] | undefined, error }
}
const Wait = ({ error }: { error: string }): ReactNode => (error ? <Oops error={error} /> : <span className="loading center" />)
/** What went wrong, in a card of a decent size. */
export const Oops = ({ error, children }: { error: string; children?: ReactNode }): ReactNode => <div className="oops"><Scene name="oops" width={150} /><div><h3>{t('GitHub didn\'t play along')}</h3><p>{t(error)}</p>{children}</div></div>
const when = (at: string): string => (at ? ago(Date.parse(at)) : '')
const Out = ({ href, children }: { href: string; children: ReactNode }): ReactNode => <a className="button small" href={href} target="_blank" rel="noreferrer">{children}<ExternalLink size={13} /></a>
const Back = ({ go, children }: { go: () => void; children: ReactNode }): ReactNode => <button className="link back" onClick={go}><ArrowLeft size={14} />{children}</button>
const Quiet = ({ text }: { text: string }): ReactNode => <Empty small art={<Scene name="mail" width={170} />} title={t('All quiet')}><p>{text}</p></Empty>

const Mark = ({ i, pull }: { i: GhItem; pull: boolean }): ReactNode => <span className={`gh ${i.state} ${i.draft ? 'draft' : ''}`}>{!pull ? (i.state === 'open' ? <CircleDot size={16} /> : <CircleCheck size={16} />) : i.state === 'merged' ? <GitMerge size={16} /> : i.state === 'closed' ? <GitPullRequestClosed size={16} /> : i.draft ? <GitPullRequestDraft size={16} /> : <GitPullRequest size={16} />}</span>
const Outcome = ({ x, size = 16 }: { x: { status: string; conclusion: string | null }; size?: number }): ReactNode => <span className={`gh ${x.status === 'completed' ? x.conclusion : 'running'}`}>{x.status !== 'completed' ? <LoaderCircle size={size} className="spin" /> : x.conclusion === 'success' ? <CircleCheck size={size} /> : <CircleX size={size} />}</span>
const Files = ({ list }: { list: GhFile[] }): ReactNode => <div className="patches">{list.map((f) => <details key={f.path} open={list.length < 4}><summary><span className={'st ' + (f.status === 'added' ? 'a' : f.status === 'removed' ? 'd' : 'm')}>{f.status === 'added' ? 'A' : f.status === 'removed' ? 'D' : f.status === 'renamed' ? 'R' : 'M'}</span><b title={f.path}>{f.path}</b><em><b className="add">+{f.add}</b> <b className="del">-{f.del}</b></em></summary>{f.patch ? <Patch text={f.patch} limit={24} /> : <p className="muted">{t('Nothing to show for this one')}</p>}</details>)}</div>

type Spot = { path?: string; id?: string; log?: boolean }
export function RepoView({ r, part, refresh }: { r: GhRepo; part: Section; refresh: () => void }): ReactNode {
  const [at, setAt] = useState(r.branch), [spot, setSpot] = useState<Spot>({})
  useEffect(() => { setSpot({}) }, [part])
  const access = r.access[part]
  if (access !== 'ok') return <Closed r={r} part={part} access={access} refresh={refresh} />
  if (part === 'code') return spot.id ? <Commit r={r} id={spot.id} go={() => setSpot({ log: true })} /> : spot.log ? <Log r={r} at={at} setAt={setAt} open={setSpot} /> : <Code r={r} at={at} setAt={(x) => { setAt(x); setSpot({}) }} path={spot.path ?? ''} open={setSpot} />
  if (part === 'issues' || part === 'pulls') return spot.id ? <Thread r={r} id={spot.id} pull={part === 'pulls'} go={() => setSpot({})} /> : <Items key={part} list={r[part]} pull={part === 'pulls'} open={(id) => setSpot({ id })} />
  if (part === 'actions') return spot.id ? <Run r={r} id={spot.id} go={() => setSpot({})} /> : <div className="rows">{r.runs.map((x) => <button key={x.id} onClick={() => setSpot({ id: x.id.toString() })}><Outcome x={x} /><span className="t"><b>{x.title || x.name}</b><small>{x.name}, {x.branch}{x.author && `, ${x.author}`}</small></span><time>{when(x.at)}</time></button>)}{!r.runs.length && <Quiet text={t('No workflow has run here yet.')} />}</div>
  if (part === 'releases') return <div className="releases">{r.releases.map((x, i) => <article key={x.url}><header><h3>{x.name}</h3>{i === 0 && !x.early && !x.draft && <span className="role moderator">{t('Latest')}</span>}{x.early && <span className="role">{t('Early')}</span>}{x.draft && <span className="role">{t('Draft')}</span>}<span className="grow" /><small>{x.tag}, {when(x.at)}</small><Out href={x.url}>{t('Open')}</Out></header>{x.notes && <Doc text={x.notes} small />}{x.files.length > 0 && <ul className="assets">{x.files.map((f) => <li key={f.url}><Download size={14} /><a href={f.url} target="_blank" rel="noreferrer" title={f.name}>{f.name}</a><small>{bytes(f.size)}, {plural(f.count, '{n} download', '{n} downloads')}</small></li>)}</ul>}</article>)}{!r.releases.length && <Quiet text={t('No releases yet.')} />}</div>
  if (part === 'discussions') return <div className="rows">{r.discussions.map((x) => <a key={x.number} href={x.url} target="_blank" rel="noreferrer"><span className={`gh ${x.answered ? 'open' : ''}`}><MessagesSquare size={16} /></span><span className="t"><b>{x.title}</b><small>{[x.topic, x.author, plural(x.comments, '{n} comment', '{n} comments')].filter(Boolean).join(', ')}</small></span><time>{when(x.at)}</time></a>)}{!r.discussions.length && <Quiet text={t('Nobody started a discussion yet.')} />}</div>
  if (part === 'projects') return <div className="rows">{r.projects.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><span className={`gh ${x.closed ? '' : 'open'}`}><Table2 size={16} /></span><span className="t"><b>{x.title}</b><small>{x.about || (x.closed ? t('Closed') : t('Open'))}</small></span><time>{when(x.at)}</time></a>)}{!r.projects.length && <Quiet text={t('No projects are linked to this repo.')} />}</div>
  if (part === 'security') return <div className="rows">{r.alerts.map((x) => <a key={x.number} href={x.url} target="_blank" rel="noreferrer"><span className={`severity ${x.severity}`}>{t({ low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }[x.severity] ?? 'Low')}</span><span className="t"><b>{x.title}</b><small>{x.name}{x.fix && `, ${t('fixed in {version}', { version: x.fix })}`}</small></span><time>{when(x.at)}</time></a>)}{!r.alerts.length && <Empty small art={<Scene name="party" width={170} />} title={t('Nothing to worry about')}><p>{t('GitHub knows of no weak spots in the packages of this repo.')}</p></Empty>}</div>
  if (part === 'insights') return <Insights r={r} open={(id) => setSpot({ id })} id={spot.id} go={() => setSpot({})} />
  return <Empty art={<Scene name={part === 'wiki' ? 'files' : 'board'} width={230} />} title={part === 'wiki' ? t('The wiki lives on GitHub') : t('Settings stay on GitHub')}><p>{part === 'wiki' ? t('GitHub doesn\'t let other apps read it, so this one opens in your browser.') : t('Airflow only looks, it never changes a repo.')}</p><a className="button primary" href={`${r.url}/${part}`} target="_blank" rel="noreferrer">{t('Open GitHub')}<ExternalLink size={14} /></a></Empty>
}

/** A part that cannot be opened says why, and what to do about it. */
function Closed({ r, part, access, refresh }: { r: GhRepo; part: Section; access: Access; refresh: () => void }): ReactNode {
  return (
    <Empty art={<Scene name={access === 'off' ? 'mail' : 'plug'} width={220} />} title={whyNot(access, part)}>
      {access === 'off' ? <p>{t('Whoever runs the repo can turn it on from its settings on GitHub.')}</p> : access === 'none' ? <><p>{t('GitHub shows this only to people with an account.')}</p><button className="button primary" onClick={() => show({ settings: 'github' })}><GitHubMark size={15} />{t('Connect GitHub')}</button></>
        : part === 'settings' ? <p>{t('You can read this repo, but somebody else runs it.')}</p> : <><p>{t('Edit the token on GitHub and give it "{permission}", read-only. Then check again here.', { permission: PARTS[part][2] })}</p><div className="row center"><a className="button primary" href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">{t('Open my tokens')}<ExternalLink size={14} /></a><button className="button" onClick={refresh}>{t('Check again')}</button></div></>}
      {access === 'off' && part !== 'settings' && <Out href={r.url}>{t('Open GitHub')}</Out>}
    </Empty>
  )
}

function Branches({ r, at, setAt }: { r: GhRepo; at: string; setAt: (x: string) => void }): ReactNode {
  const { data } = usePage(r, 'branches', {})
  return <label className="branch"><GitBranch size={14} /><select aria-label={t('Branch')} value={at} onChange={(e) => setAt(e.target.value)}>{[...new Set([r.branch, at, ...(data ?? [])])].map((b) => <option key={b}>{b}</option>)}</select></label>
}
const CommitRow = ({ c, open }: { c: GhCommit; open: (id: string) => void }): ReactNode => <button onClick={() => open(c.sha)}><Face id={c.author} size={26} /><span className="t"><b>{c.title}</b><small>{c.author}</small></span><code>{c.sha.slice(0, 7)}</code><time>{when(c.at)}</time></button>
function Log({ r, at, setAt, open }: { r: GhRepo; at: string; setAt: (x: string) => void; open: (s: Spot) => void }): ReactNode {
  const { data, error } = usePage(r, 'commits', { at })
  return <><div className="repo-tools"><Back go={() => open({})}>{t('Back to the files')}</Back><span className="grow" /><Branches r={r} at={at} setAt={setAt} /></div>{data ? <div className="rows">{data.map((c) => <CommitRow key={c.sha} c={c} open={(id) => open({ id, log: true })} />)}</div> : <Wait error={error} />}</>
}
function Commit({ r, id, go }: { r: GhRepo; id: string; go: () => void }): ReactNode {
  const { data, error } = usePage(r, 'commit', { id })
  return <><div className="repo-tools"><Back go={go}>{t('Back to the commits')}</Back><span className="grow" />{data && <Out href={data.commit.url}>{t('Open')}</Out>}</div>{data ? <div className="thread"><h2>{data.commit.title}</h2><p className="muted">{t('{name} committed {ago} ago', { name: data.commit.author, ago: when(data.commit.at) })}</p>{data.text && <Doc text={data.text} small />}<Files list={data.files} /></div> : <Wait error={error} />}</>
}
function Code({ r, at, setAt, path, open }: { r: GhRepo; at: string; setAt: (x: string) => void; path: string; open: (s: Spot) => void }): ReactNode {
  const [file, setFile] = useState(''), parts = (file || path).split('/').filter(Boolean)
  useEffect(() => { setFile('') }, [path, at])
  const { data, error } = usePage(r, 'tree', { at, path })
  const crumb = (i: number): void => { setFile(''); open({ path: parts.slice(0, i).join('/') }) }
  return (
    <div className={`code-view ${path || file ? 'inner' : ''}`}><div className="files-side">
      <div className="repo-tools"><Branches r={r} at={at} setAt={setAt} /><nav className="crumbs" aria-label={t('Folders')}><button onClick={() => crumb(0)}>{r.repo.split('/')[1]}</button>{parts.map((x, i) => <span key={i}>/{i === parts.length - 1 ? <b>{x}</b> : <button onClick={() => crumb(i + 1)}>{x}</button>}</span>)}</nav><span className="grow" /><button className="button small" onClick={() => open({ log: true })}><History size={14} />{t('Commits')}</button></div>
      {file ? <Source r={r} at={at} path={file} /> : !data ? <Wait error={error} /> : !data.entries.length ? <Quiet text={t('This repo is still empty.')} /> : <>
        <div className="tree-box">{data.last && <button className="last" onClick={() => open({ id: data.last!.sha })}><Face id={data.last.author} size={22} /><b>{data.last.author}</b><span className="cut-line">{data.last.title}</span><code>{data.last.sha.slice(0, 7)}</code><time>{when(data.last.at)}</time></button>}
          {path && <button onClick={() => open({ path: path.split('/').slice(0, -1).join('/') })}><Folder size={16} /><span>..</span></button>}
          {data.entries.map((x) => <button key={x.path} title={x.path} onClick={() => (x.dir ? open({ path: x.path }) : setFile(x.path))}>{x.dir ? <Folder size={16} className="dir" /> : <File size={16} />}<span className="cut-line">{x.name}</span>{!x.dir && <small>{bytes(x.size)}</small>}</button>)}</div>
        {data.readme && <section className="readme"><header><BookOpen size={15} />{data.readme.name}</header><Doc text={data.readme.text} /></section>}</>}
    </div>
      {!path && !file && <aside className="about"><h3>{t('About')}</h3><p>{r.description || t('No description, very mysterious')}</p>{/^https?:\/\//.test(r.homepage) && <a href={r.homepage} target="_blank" rel="noreferrer" className="cut-line">{r.homepage.replace(/^https?:\/\//, '')}</a>}
        {r.topics.length > 0 && <div className="topics">{r.topics.map((x) => <span key={x}>{x}</span>)}</div>}
        <ul><li><Star size={15} />{plural(r.stars, '{n} star', '{n} stars')}</li><li><GitFork size={15} />{plural(r.forks, '{n} fork', '{n} forks')}</li>{r.language && <li><CodeXml size={15} />{r.language}</li>}{r.license && <li><Scale size={15} />{r.license}</li>}{r.private && <li><Lock size={15} />{t('Private')}</li>}</ul>
        {r.releases[0] && <><h3>{t('Last release')}</h3><a href={r.releases[0].url} target="_blank" rel="noreferrer" className="last-release"><Tag size={15} /><span className="cut-line">{r.releases[0].name}</span><small>{when(r.releases[0].at)}</small></a></>}</aside>}
    </div>
  )
}
function Source({ r, at, path }: { r: GhRepo; at: string; path: string }): ReactNode {
  const { data, error } = usePage(r, 'file', { at, path }), [raw, setRaw] = useState(false), doc = sortOf(path) === 'doc'
  if (!data) return <Wait error={error} />
  return <div className="source"><header><small>{bytes(data.size)}{data.text !== null && `, ${plural(data.text.split('\n').length, '{n} line', '{n} lines')}`}</small><span className="grow" />{doc && data.text !== null && <Choice label={t('Show')} value={raw ? 'source' : 'nice'} options={[['nice', t('Preview')], ['source', t('Source')]]} onChange={(x) => setRaw(x === 'source')} />}<Out href={data.url}>{t('Open')}</Out></header>
    {data.text === null ? <Empty small art={<Scene name="files" width={170} />} title={t('Not something to read')}><p>{t('It\'s a picture, a program or a very big file. GitHub can show it to you.')}</p></Empty> : doc && !raw ? <Doc text={data.text} /> : <CodeBox text={data.text} open>{data.text.slice(0, 400_000)}</CodeBox>}</div>
}

function Items({ list, pull, open }: { list: GhItem[]; pull: boolean; open: (id: string) => void }): ReactNode {
  const [state, setState] = useState<'open' | 'closed'>('open'), [q, setQ] = useState(''), words = q.trim().toLowerCase()
  const of = (x: 'open' | 'closed'): GhItem[] => list.filter((i) => (i.state === 'open') === (x === 'open')), shown = of(state).filter((i) => !words || `${i.title} #${i.number} ${i.author} ${i.labels.map((l) => l.name).join(' ')}`.toLowerCase().includes(words))
  return <><div className="repo-tools"><label className="searchbox slim"><Search size={14} /><input placeholder={t('Search by title, person or label')} aria-label={t('Search by title, person or label')} value={q} onChange={(e) => setQ(e.target.value)} /></label><span className="grow" /><Choice label={t('State')} value={state} options={[['open', t('{n} open', { n: of('open').length })], ['closed', t('{n} closed', { n: of('closed').length })]]} onChange={setState} /></div>
    <div className="rows">{shown.map((i) => <button key={i.number} onClick={() => open(String(i.number))}><Mark i={i} pull={pull} /><span className="t"><b>{i.title}</b>{i.labels.map((l) => <span className="tag" key={l.name}><i style={{ background: `#${l.color}` }} />{l.name}</span>)}<small>#{i.number}, {i.author}{i.comments > 0 && `, ${plural(i.comments, '{n} comment', '{n} comments')}`}</small></span><time>{when(i.at)}</time></button>)}{!shown.length && <Quiet text={words ? t('Nothing matches') : state === 'open' ? t('Nothing open right now.') : t('Nothing here yet.')} />}</div></>
}
function Thread({ r, id, pull, go }: { r: GhRepo; id: string; pull: boolean; go: () => void }): ReactNode {
  const { data, error } = usePage(r, 'issue', { id }), [tab, setTab] = useState<'talk' | 'files'>('talk'), i = data?.item
  const note = (key: string | number, author: string, at: string, body: string): ReactNode => <article key={key} className="gh-note"><Face id={author} size={32} /><div><header><b>{author}</b><time>{when(at)}</time></header>{body.trim() ? <Doc text={body} small /> : <p className="muted">{t('No words, just vibes')}</p>}</div></article>
  return <><div className="repo-tools"><Back go={go}>{pull ? t('All pull requests') : t('All issues')}</Back><span className="grow" />{data?.pull && <Choice label={t('Show')} value={tab} options={[['talk', t('Conversation')], ['files', plural(data.pull.files.length, '{n} file', '{n} files')]]} onChange={setTab} />}{i && <Out href={i.url}>{t('Open')}</Out>}</div>
    {!data || !i ? <Wait error={error} /> : <div className="thread"><h2>{i.title} <span>#{i.number}</span></h2>
      <p className="facts-line"><span className={`badge-state ${i.state} ${i.draft ? 'draft' : ''}`}><Mark i={i} pull={pull} />{t({ open: i.draft ? 'Draft' : 'Open', closed: 'Closed', merged: 'Merged' }[i.state] ?? 'Open')}</span><span>{i.author}</span>{data.pull && <><span><GitBranch size={13} />{data.pull.from} → {data.pull.to}</span><span><GitCommitHorizontal size={14} />{plural(data.pull.commits, '{n} commit', '{n} commits')}</span><span><b className="add">+{data.pull.add}</b> <b className="del">-{data.pull.del}</b></span></>}{i.labels.map((l) => <span className="tag" key={l.name}><i style={{ background: `#${l.color}` }} />{l.name}</span>)}</p>
      {tab === 'files' && data.pull ? <Files list={data.pull.files} /> : <>{note('body', i.author, i.at, data.body)}{data.comments.map((c) => note(c.id, c.author, c.at, c.body))}</>}</div>}</>
}
function Run({ r, id, go }: { r: GhRepo; id: string; go: () => void }): ReactNode {
  const { data, error } = usePage(r, 'run', { id }), x = r.runs.find((y) => y.id.toString() === id)
  return <><div className="repo-tools"><Back go={go}>{t('All runs')}</Back><span className="grow" />{x && <Out href={x.url}>{t('Open')}</Out>}</div>{!data ? <Wait error={error} /> : <div className="thread"><h2>{x?.title || x?.name}</h2>{x && <p className="facts-line"><span>{x.name}</span><span><GitBranch size={13} />{x.branch}</span><span>{when(x.at)}</span></p>}
    <div className="jobs">{data.map((j) => <details key={j.name + j.url} open={j.conclusion !== 'success'}><summary><Outcome x={j} /><b>{j.name}</b></summary><ol>{j.steps.map((y, i) => <li key={i}><Outcome x={y.conclusion === 'skipped' ? { status: 'completed', conclusion: 'success' } : y} size={14} />{y.name}</li>)}</ol></details>)}</div></div>}</>
}
const HUES = ['#3b82f6', '#f0800a', '#23a55a', '#e64980', '#8b5cf6', '#f2b705', '#1c8f7a']
function Insights({ r, id, open, go }: { r: GhRepo; id?: string; open: (id: string) => void; go: () => void }): ReactNode {
  const { data, error } = usePage(r, 'insights', {})
  if (id) return <Commit r={r} id={id} go={go} />
  if (!data) return <Wait error={error} />
  const top = Math.max(1, ...data.people.map((p) => p.commits)), main = data.languages.slice(0, 6), rest = data.languages.slice(6).reduce((n, x) => n + x.share, 0), all = rest > 0.1 ? [...main, { name: t('Others'), share: rest }] : main
  return <div className="insights">
    {all.length > 0 && <section><h3>{t('What it\'s made of')}</h3><div className="mix" aria-hidden>{all.map((x, i) => <i key={x.name} style={{ width: `${x.share}%`, background: HUES[i] }} />)}</div><ul className="legend">{all.map((x, i) => <li key={x.name}><i style={{ background: HUES[i] }} />{x.name}<b>{x.share < 0.1 ? '<0.1' : x.share.toFixed(1)}%</b></li>)}</ul></section>}
    {data.people.length > 0 && <section><h3>{t('Who made it')}</h3><ul className="makers">{data.people.map((p) => <li key={p.login}><Face id={p.login} size={26} /><span className="cut-line">{p.login}</span><i><b style={{ width: `${(p.commits / top) * 100}%` }} /></i><em>{plural(p.commits, '{n} commit', '{n} commits')}</em></li>)}</ul></section>}
    <section><h3>{t('Latest commits')}</h3><div className="rows">{data.commits.slice(0, 12).map((c) => <CommitRow key={c.sha} c={c} open={open} />)}</div></section></div>
}
