// What the agents of a space are working on, with GitHub next to it.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ChevronsUpDown, ExternalLink, Lock, Plus, RefreshCw, Search, Trash2, Unplug } from 'lucide-react'
import type { GhMine, GhRepo, Section } from '../../../main/github.ts'
import type { Harness, SpaceState } from '../../../shared/reducer.ts'
import { can } from '../../../shared/reducer.ts'
import { t } from '../../../shared/i18n.ts'
import { act, agentsOf, ago, call, folderName, isMine, liveOf, moodOf, nameIn, show, store, toast, useStore } from '../store.ts'
import { say } from './activity.tsx'
import { countOf, Oops, PARTS, RepoView, whyNot } from './repo-view.tsx'
import { Button, Dialog, Dot, Empty, GitHubMark, Logo } from './ui.tsx'
import { Scene } from './art.tsx'

/** The repo of an agent, or the name of its folder when the code is not on GitHub. Folders are only known for your own agents. */
function placeOf(h: Harness): { repo: string | null; folder: string } {
  const own = isMine(h.owner) ? store.me!.harnesses.find((x) => x.id === h.id) : undefined
  return { repo: h.repo ?? own?.repo ?? null, folder: folderName(own?.dir) }
}

/** One line for an agent that works on what is open. */
function AtWork({ s, h }: { s: SpaceState; h: Harness }): ReactNode {
  const l = liveOf(h.id), mood = moodOf(h.id), { folder } = placeOf(h), step = l?.steps.at(-1)
  const add = l?.files.reduce((n, f) => n + f.add, 0) ?? 0, del = l?.files.reduce((n, f) => n + f.del, 0) ?? 0
  return <div className="at-repo" title={mood.hint}><Logo kind={h.config.kind} size={30} /><span><b>{h.config.name}</b><small className="cut-line">{mood.state === 'working' && step ? say(step) : l?.branch ? l.branch : isMine(h.owner) ? folder || mood.label : t('with {name}', { name: nameIn(s, h.owner) })}</small></span>{!!l?.files.length && <em><b className="add">+{add}</b> <b className="del">-{del}</b></em>}<Dot state={mood.state} /></div>
}
export function Repos({ s }: { s: SpaceState }): ReactNode {
  const { me } = useStore()
  const crew = agentsOf(s).filter((h) => { const p = placeOf(h); return p.repo || p.folder })
  // Those that agents work on come first, then those that people linked.
  const list = [...new Set([...crew.flatMap((h) => placeOf(h).repo ?? []), ...s.repos])]
  const [repo, setRepo] = useState(''), [part, setPart] = useState<Section>('code'), [adding, setAdding] = useState(false), [picking, setPicking] = useState(false)
  const [data, setData] = useState<Record<string, GhRepo>>({}), [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const allowed = can(s, me!.id, 'linkRepos'), current = list.includes(repo) ? repo : list[0] ?? ''
  const load = useCallback((force = false) => {
    if (!current) return
    setBusy(true)
    call<GhRepo>('repo', current, force).then((r) => { setData((d) => ({ ...d, [current]: r })); setErrors((e) => ({ ...e, [current]: '' })) }).catch((e: Error) => setErrors((x) => ({ ...x, [current]: e.message }))).finally(() => setBusy(false))
  }, [current])
  useEffect(() => { load(); const i = setInterval(load, 60_000); return () => clearInterval(i) }, [load, me!.github])
  const error = errors[current] ?? '', gone = error.startsWith('Repository not found'), r = gone ? undefined : data[current]
  const here = crew.filter((h) => placeOf(h).repo === current), local = crew.filter((h) => !placeOf(h).repo), linked = s.repos.includes(current)
  const drop = (): Promise<unknown> => call('publish', s.id, { type: 'repo.remove', repo: current })
  const pick = (x: string): void => { setRepo(x); setPicking(false); setPart('code') }
  const plus = allowed && <button className="button primary" onClick={() => setAdding(true)}><Plus size={15} />{t('Add one')}</button>
  if (!list.length) return (
    <div className="page"><header className="top"><h1>{t('Repos')}</h1><span className="grow" />{local.length > 0 && plus}</header>
      <Empty art={<Scene name="repo" width={270} />} title={local.length ? t('Your agents work off the grid') : t('No repos yet')}><p>{local.length ? t('Their folders are only on this computer, not on GitHub. Add a repo to see its code, issues and builds here.') : t('As soon as an agent works in a repo, it shows up here with its pull requests, issues, builds and releases. You can add others yourself.')}</p>{local.length > 0 && <div className="locals">{local.map((h) => <AtWork key={h.id} s={s} h={h} />)}</div>}{allowed && <button className="button primary big" onClick={() => setAdding(true)}><Plus size={16} />{t('Add a repo')}</button>}</Empty>
      {adding && <Link s={s} known={list} onClose={() => setAdding(false)} done={pick} />}</div>
  )
  const [owner, name] = current.split('/')
  return (
    <div className="repo-page">
      <aside className="repo-nav" aria-label={t('Repo')}>
        <div className="repo-switch"><button aria-expanded={picking} onClick={() => setPicking(!picking)} title={current}><GitHubMark size={20} /><span><small>{owner}</small><b>{name}</b></span><ChevronsUpDown size={15} /></button>
          {picking && <div className="menu" onMouseLeave={() => setPicking(false)}>{list.map((x) => <button key={x} className={x === current ? 'on' : ''} title={x} onClick={() => pick(x)}>{errors[x]?.startsWith('Repository not found') ? <Unplug size={16} /> : <GitHubMark size={16} />}<span>{x}</span>{crew.filter((h) => placeOf(h).repo === x).slice(0, 3).map((h) => <Logo key={h.id} kind={h.config.kind} size={20} />)}</button>)}{allowed && <button className="plus" onClick={() => { setPicking(false); setAdding(true) }}><Plus size={16} /><span>{t('Add a repo')}</span></button>}</div>}</div>
        <div className="scroll">
          <nav>{(Object.keys(PARTS) as Section[]).map((k) => {
            const access = r?.access[k] ?? 'ok', shut = !r || access !== 'ok', n = r && !shut ? countOf(r, k) : 0
            return <button key={k} className="item" aria-current={!gone && part === k} aria-disabled={shut} disabled={gone} title={r && shut ? whyNot(access, k) : undefined} onClick={() => setPart(k)}>{PARTS[k][1]}<span>{t(PARTS[k][0])}</span>{r && shut ? <Lock size={13} className="shut-mark" /> : n > 0 && <em>{n}</em>}</button>
          })}</nav>
          {here.length > 0 && <><h2>{t('Working on it')}</h2>{here.map((h) => <AtWork key={h.id} s={s} h={h} />)}</>}
          {local.length > 0 && <><h2>{t('Only on this computer')}</h2>{local.map((h) => <AtWork key={h.id} s={s} h={h} />)}</>}
        </div>
      </aside>
      <div className="page"><header className="top"><h1>{gone ? name : t(PARTS[part][0])}</h1>{r?.archived && <span className="role">{t('Archived')}</span>}<span className="grow" />{r && <small>{t('updated {ago}', { ago: ago(r.fetchedAt) })}</small>}<button className="icon" aria-label={t('Refresh')} title={t('Refresh')} disabled={busy} onClick={() => load(true)}><RefreshCw size={15} className={busy ? 'spin' : ''} /></button>{r && <a className="icon" href={r.url} target="_blank" rel="noreferrer" aria-label={t('Open on GitHub')} title={t('Open on GitHub')}><ExternalLink size={15} /></a>}{allowed && linked && !gone && <Button kind="quiet small" run={drop}><Trash2 size={14} />{t('Remove')}</Button>}</header>
        <div className="repo">{gone ? <div className="gone"><Scene name="search" width={210} /><h2>{t('This repo is nowhere to be found')}</h2><p className="who-gone" title={current}><GitHubMark size={15} /><span>{current}</span></p>
          <p>{me!.github ? t('It was deleted, renamed, or your token isn\'t allowed to see it.') : t('It was deleted or renamed, or it\'s private and GitHub isn\'t connected yet.')}{here.length > 0 && ` ${t('{names} can go on working in the folder on your computer, nothing changes there.', { names: here.map((h) => h.config.name).join(', ') })}`}</p>
          <div className="row center">{!me!.github && <button className="button primary" onClick={() => show({ settings: 'github' })}><GitHubMark size={14} />{t('Connect GitHub')}</button>}<button className={`button ${me!.github ? 'primary' : ''}`} disabled={busy} onClick={() => load(true)}><RefreshCw size={14} className={busy ? 'spin' : ''} />{t('Check again')}</button>{allowed && linked && <Button kind="danger" run={drop}>{t('Take it off the list')}</Button>}</div></div>
          : <>{error && <Oops error={error}>{!me!.github && <button className="button small" onClick={() => show({ settings: 'github' })}><GitHubMark size={14} />{t('Connect GitHub')}</button>}</Oops>}{r ? <RepoView key={current} r={r} part={part} refresh={() => load(true)} /> : !error && <span className="loading center" />}</>}</div></div>
      {adding && <Link s={s} known={list} onClose={() => setAdding(false)} done={pick} />}</div>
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
