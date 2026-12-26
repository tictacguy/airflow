// Read-only view of a repository. Public ones work without an account, private ones need your token.
// The token is yours alone: it stays in the vault and is only ever sent to api.github.com.
import { t } from '../shared/i18n.ts'
import type { Vault } from './vault.ts'

export interface GhItem { number: number; title: string; url: string; author: string; avatar: string; at: string; state: string; draft: boolean; labels: { name: string; color: string }[]; comments: number }
export interface GhRun { id: number; name: string; title: string; url: string; branch: string; status: string; conclusion: string | null; at: string; author: string }
export interface GhRelease { name: string; tag: string; url: string; at: string; notes: string; draft: boolean; early: boolean; files: { name: string; size: number; url: string; count: number }[] }
export interface GhTalk { number: number; title: string; url: string; author: string; at: string; topic: string; comments: number; answered: boolean }
export interface GhProject { title: string; about: string; url: string; at: string; closed: boolean }
export interface GhAlert { number: number; name: string; title: string; severity: string; url: string; at: string; fix: string }
export const SECTIONS = ['code', 'issues', 'pulls', 'discussions', 'actions', 'projects', 'wiki', 'security', 'insights', 'releases', 'settings'] as const
export type Section = (typeof SECTIONS)[number]
/** `off`: the repository does not use it. `token`: your token may not read it. `none`: it takes an account. */
export type Access = 'ok' | 'off' | 'token' | 'none'
export interface GhRepo {
  repo: string; url: string; description: string; homepage: string; private: boolean; archived: boolean; stars: number; forks: number; branch: string; language: string; license: string; topics: string[]
  access: Record<Section, Access>; pulls: GhItem[]; issues: GhItem[]; runs: GhRun[]; releases: GhRelease[]; discussions: GhTalk[]; projects: GhProject[]; alerts: GhAlert[]; fetchedAt: number
}
export interface GhCommit { sha: string; title: string; author: string; avatar: string; at: string; url: string }
export interface GhFile { path: string; status: string; add: number; del: number; patch: string }
export interface GhEntry { name: string; path: string; dir: boolean; size: number }
/** What a page inside a repository shows. It is fetched when somebody opens it. */
export interface GhPages {
  tree: { entries: GhEntry[]; readme: { name: string; text: string } | null; last: GhCommit | null }
  file: { path: string; size: number; text: string | null; url: string }
  branches: string[]
  commits: GhCommit[]
  commit: { commit: GhCommit; text: string; files: GhFile[] }
  issue: { item: GhItem; body: string; comments: { id: number; author: string; avatar: string; at: string; body: string }[]; pull: { from: string; to: string; commits: number; add: number; del: number; files: GhFile[] } | null }
  run: { name: string; status: string; conclusion: string | null; url: string; steps: { name: string; status: string; conclusion: string | null }[] }[]
  insights: { people: { login: string; avatar: string; commits: number }[]; languages: { name: string; share: number }[]; commits: GhCommit[] }
}
export interface GhAsk { at?: string; path?: string; id?: string }
export interface GhMine { repo: string; private: boolean; description: string; at: string }
export interface DeviceCode { userCode: string; url: string }

// Public identifier of an OAuth app with device flow enabled. Not a secret. Empty until one is registered.
export const GITHUB_CLIENT_ID = process.env.AIRFLOW_GITHUB_CLIENT_ID ?? ''

type Json = Record<string, any> // GitHub's own shapes, read field by field below
class Refused extends Error { readonly access: Access; constructor(message: string, access: Access) { super(message); this.access = access } }
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const item = (i: Json): GhItem => ({
  number: i.number, title: i.title, url: i.html_url, author: i.user?.login ?? 'ghost', avatar: i.user?.avatar_url ?? '', at: i.updated_at,
  state: i.merged_at || i.pull_request?.merged_at ? 'merged' : i.state, draft: !!i.draft, labels: (i.labels ?? []).slice(0, 4).map((l: Json) => ({ name: l.name, color: l.color })), comments: i.comments ?? 0
})
const commit = (x: Json): GhCommit => ({ sha: x.sha, title: String(x.commit?.message ?? '').split('\n')[0], author: x.author?.login ?? x.commit?.author?.name ?? 'ghost', avatar: x.author?.avatar_url ?? '', at: x.commit?.committer?.date ?? '', url: x.html_url })
const file = (x: Json): GhFile => ({ path: x.filename, status: x.status, add: x.additions ?? 0, del: x.deletions ?? 0, patch: (x.patch ?? '').slice(0, 60_000) })
const decode = (x: Json): string | null => { if (x.encoding !== 'base64') return null; const b = Buffer.from(x.content, 'base64'); return b.subarray(0, 8000).includes(0) ? null : b.toString() }
const segments = (path: string): string => path.split('/').filter((x) => x && x !== '..' && x !== '.').map(encodeURIComponent).join('/')
export class GitHub {
  private etags = new Map<string, { etag: string; body: unknown }>()
  private repos = new Map<string, GhRepo>()
  private vault: Vault
  private api: string
  private web: string
  constructor(vault: Vault, api = 'https://api.github.com', web = 'https://github.com') { this.vault = vault; this.api = api; this.web = web }

  private async get(path: string): Promise<Json> {
    const token = this.vault.data!.githubToken
    const known = this.etags.get(path)
    const r = await fetch(this.api + path, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'airflow-desktop',
        ...(token ? { authorization: `Bearer ${token}` } : {}), ...(known ? { 'if-none-match': known.etag } : {})
      }
    })
    if (r.status === 304 && known) return known.body as Json
    if (r.status === 401) throw new Error('GitHub refused the token. Connect your account again in Settings.')
    if ((r.status === 403 || r.status === 429) && r.headers.get('x-ratelimit-remaining') === '0') {
      const at = new Date(Number(r.headers.get('x-ratelimit-reset')) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      throw new Error(token ? t('GitHub\'s hourly limit is used up until {at}.', { at }) : t('GitHub\'s hourly limit is used up until {at}. Connecting your account raises it.', { at }))
    }
    if (r.status === 404) throw new Refused(token ? 'Repository not found, or your token cannot see it.' : 'Repository not found. If it is private, connect GitHub in Settings.', 'token')
    if (!r.ok) {
      // A repository without any commit answers 409 to most questions.
      if (r.status === 409) return [] as unknown as Json
      const why = String(((await r.json().catch(() => ({}))) as Json).message ?? '')
      throw new Refused(r.status === 403 ? 'Your token is not allowed to read this.' : `GitHub answered ${r.status}`, r.status === 410 || /disabled/i.test(why) ? 'off' : 'token')
    }
    const body = (await r.json()) as Json
    const etag = r.headers.get('etag')
    if (etag) this.etags.set(path, { etag, body })
    return body
  }
  /** Your own repositories and those you were invited to, the last ones you worked on first. */
  async mine(): Promise<GhMine[]> {
    if (!this.vault.data!.githubToken) return []
    const out: GhMine[] = []
    for (let page = 1; page <= 5; page++) {
      const list = (await this.get(`/user/repos?per_page=100&sort=pushed&page=${page}`)) as unknown as Json[]
      out.push(...list.map((r) => ({ repo: r.full_name, private: r.private, description: r.description ?? '', at: r.pushed_at ?? r.updated_at })))
      if (list.length < 100) break
    }
    return out
  }
  /** Discussions and projects are only served this way, and only to who has an account. */
  private async ask(repo: string, what: string): Promise<{ list: Json[]; access: Access }> {
    const [owner, name] = repo.split('/'), key = what.match(/^\w+/)![0]
    const r = await fetch(`${this.api}/graphql`, {
      method: 'POST', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json', 'user-agent': 'airflow-desktop', authorization: `Bearer ${this.vault.data!.githubToken}` },
      body: JSON.stringify({ query: `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${what}}}`, variables: { owner, name } })
    }).then((x) => x.json() as Promise<Json>, () => ({}) as Json)
    const list = r.data?.repository?.[key]?.nodes as Json[] | undefined
    return list ? { list: list.filter(Boolean), access: 'ok' } : { list: [], access: 'token' }
  }
  async load(repo: string, force = false): Promise<GhRepo> {
    if (!REPO.test(repo)) throw new Error('write it as owner/name')
    const old = this.repos.get(repo), account = !!this.vault.data!.githubToken
    // Without an account GitHub allows 60 requests an hour, and a refresh takes five.
    const maxAge = force ? 10_000 : account ? 60_000 : 10 * 60_000
    if (old && Date.now() - old.fetchedAt < maxAge) return old
    const base = `/repos/${repo}`
    const r = await this.get(base)
    // Each part is asked on its own: a token may read one and not the other, and what it may not read is shown as such.
    const part = async (on: boolean, path: string): Promise<{ list: Json[]; access: Access }> => {
      if (!on) return { list: [], access: 'off' }
      try { const x = await this.get(base + path); return { list: x.workflow_runs ?? x, access: 'ok' } } catch (e) { if (e instanceof Refused) return { list: [], access: e.access }; throw e }
    }
    const nobody = { list: [] as Json[], access: 'none' as Access }
    const [pulls, issues, runs, releases, code, alerts, talks, projects] = await Promise.all([
      part(true, '/pulls?state=all&sort=updated&direction=desc&per_page=40'), part(r.has_issues !== false, '/issues?state=all&sort=updated&direction=desc&per_page=60'),
      part(true, '/actions/runs?per_page=40'), part(true, '/releases?per_page=15'),
      account ? part(true, '/contents') : { list: [], access: 'ok' as Access }, account ? part(true, '/dependabot/alerts?state=open&per_page=50') : nobody,
      r.has_discussions === false ? { list: [], access: 'off' as Access } : account ? this.ask(repo, 'discussions(first:30,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title url updatedAt isAnswered author{login} category{name} comments{totalCount}}}') : nobody,
      r.has_projects === false ? { list: [], access: 'off' as Access } : account ? this.ask(repo, 'projectsV2(first:20){nodes{title url updatedAt closed shortDescription}}') : nobody
    ])
    const out: GhRepo = {
      repo, url: `https://github.com/${repo}`, description: r.description ?? '', homepage: r.homepage ?? '', private: r.private, archived: !!r.archived, stars: r.stargazers_count, forks: r.forks_count ?? 0, branch: r.default_branch, language: r.language ?? '', license: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : '', topics: r.topics ?? [],
      access: {
        code: code.access, issues: issues.access, pulls: pulls.access, discussions: talks.access, actions: runs.access, projects: projects.access, wiki: r.has_wiki ? 'ok' : 'off', security: alerts.access,
        insights: code.access, releases: releases.access, settings: r.permissions?.admin ? 'ok' : account ? 'token' : 'none'
      },
      pulls: pulls.list.map(item), issues: issues.list.filter((i) => !i.pull_request).map(item),
      runs: runs.list.map((x) => ({ id: x.id, name: x.name ?? '', title: x.display_title ?? '', url: x.html_url, branch: x.head_branch ?? '', status: x.status, conclusion: x.conclusion, at: x.updated_at, author: x.actor?.login ?? '' })),
      releases: releases.list.map((x) => ({ name: x.name || x.tag_name, tag: x.tag_name, url: x.html_url, at: x.published_at ?? x.created_at, notes: (x.body ?? '').slice(0, 20_000), draft: !!x.draft, early: !!x.prerelease, files: (x.assets ?? []).map((a: Json) => ({ name: a.name, size: a.size, url: a.browser_download_url, count: a.download_count })) })),
      discussions: talks.list.map((x) => ({ number: x.number, title: x.title, url: x.url, author: x.author?.login ?? 'ghost', at: x.updatedAt, topic: x.category?.name ?? '', comments: x.comments?.totalCount ?? 0, answered: !!x.isAnswered })),
      projects: projects.list.map((x) => ({ title: x.title, about: x.shortDescription ?? '', url: x.url, at: x.updatedAt, closed: !!x.closed })),
      alerts: alerts.list.map((x) => ({ number: x.number, name: x.dependency?.package?.name ?? '', title: x.security_advisory?.summary ?? '', severity: x.security_vulnerability?.severity ?? 'low', url: x.html_url, at: x.created_at, fix: x.security_vulnerability?.first_patched_version?.identifier ?? '' })),
      fetchedAt: Date.now()
    }
    this.repos.set(repo, out)
    return out
  }
  /** One page inside a repository. */
  async page<K extends keyof GhPages>(repo: string, what: K, ask: GhAsk): Promise<GhPages[K]> {
    if (!REPO.test(repo)) throw new Error('write it as owner/name')
    const base = `/repos/${repo}`, at = ask.at ? encodeURIComponent(ask.at) : '', id = encodeURIComponent(ask.id ?? ''), list = async (path: string): Promise<Json[]> => (await this.get(base + path)) as unknown as Json[]
    const pages: { [P in keyof GhPages]: () => Promise<GhPages[P]> } = {
      tree: async () => {
        const path = segments(ask.path ?? ''), ref = at ? `?ref=${at}` : ''
        const [found, last] = await Promise.all([list(`/contents/${path}${ref}`), list(`/commits?per_page=1${at ? `&sha=${at}` : ''}${path ? `&path=${path}` : ''}`).catch(() => [])])
        const entries = found.map((x) => ({ name: x.name as string, path: x.path as string, dir: x.type === 'dir', size: x.size ?? 0 })).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
        const about = entries.find((x) => !x.dir && /^readme(\.(md|markdown|txt))?$/i.test(x.name))
        const text = about ? await this.get(`${base}/contents/${segments(about.path)}${ref}`).then(decode, () => null) : null
        return { entries, readme: about && text ? { name: about.name, text } : null, last: last[0] ? commit(last[0]) : null }
      },
      file: async () => { const x = await this.get(`${base}/contents/${segments(ask.path ?? '')}${at ? `?ref=${at}` : ''}`); return { path: x.path, size: x.size, text: decode(x), url: x.html_url } },
      branches: async () => (await list('/branches?per_page=100')).map((x) => x.name as string),
      commits: async () => (await list(`/commits?per_page=40${at ? `&sha=${at}` : ''}`)).map(commit),
      commit: async () => { const x = await this.get(`${base}/commits/${id}`); return { commit: commit(x), text: String(x.commit?.message ?? '').split('\n').slice(1).join('\n').trim(), files: (x.files ?? []).map(file) } },
      issue: async () => {
        const [x, notes] = await Promise.all([this.get(`${base}/issues/${id}`), list(`/issues/${id}/comments?per_page=60`)])
        const pull = x.pull_request ? await Promise.all([this.get(`${base}/pulls/${id}`), list(`/pulls/${id}/files?per_page=60`)]) : null
        return {
          item: item(pull ? { ...x, ...pull[0], comments: x.comments } : x), body: x.body ?? '', comments: notes.map((n) => ({ id: n.id, author: n.user?.login ?? 'ghost', avatar: n.user?.avatar_url ?? '', at: n.created_at, body: n.body ?? '' })),
          pull: pull && { from: pull[0].head?.ref ?? '', to: pull[0].base?.ref ?? '', commits: pull[0].commits ?? 0, add: pull[0].additions ?? 0, del: pull[0].deletions ?? 0, files: pull[1].map(file) }
        }
      },
      run: async () => ((await this.get(`${base}/actions/runs/${id}/jobs?per_page=50`)).jobs as Json[]).map((x) => ({ name: x.name, status: x.status, conclusion: x.conclusion, url: x.html_url, steps: (x.steps ?? []).map((y: Json) => ({ name: y.name, status: y.status, conclusion: y.conclusion })) })),
      insights: async () => {
        const [people, sizes, commits] = await Promise.all([list('/contributors?per_page=30'), this.get(`${base}/languages`), list('/commits?per_page=30')])
        const all = Object.values(sizes as Record<string, number>).reduce((n, x) => n + x, 0) || 1
        return { people: people.map((x) => ({ login: x.login ?? 'ghost', avatar: x.avatar_url ?? '', commits: x.contributions })), languages: Object.entries(sizes as Record<string, number>).map(([name, n]) => ({ name, share: (n / all) * 100 })), commits: commits.map(commit) }
      }
    }
    if (!Object.hasOwn(pages, what)) throw new Error('not found')
    return pages[what]()
  }
  async setToken(token: string | null): Promise<string | null> {
    const before = this.vault.data!.githubToken
    this.vault.data!.githubToken = token
    this.etags.clear(); this.repos.clear()
    try {
      const login = token ? ((await this.get('/user')).login as string) : null
      this.vault.save()
      return login
    } catch (e) { this.vault.data!.githubToken = before; throw e }
  }
  /** Device flow: shows a code to type on github.com, resolves with the login once it is approved. */
  async deviceLogin(show: (c: DeviceCode) => void, clientId = GITHUB_CLIENT_ID): Promise<string> {
    if (!clientId) throw new Error('this build has no GitHub app configured')
    const post = async (path: string, body: Json): Promise<Json> =>
      (await (await fetch(this.web + path, { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ client_id: clientId, ...body }) })).json()) as Json
    const d = await post('/login/device/code', { scope: 'repo' })
    if (!d.device_code) throw new Error(d.error_description ?? 'GitHub did not return a code')
    show({ userCode: d.user_code, url: d.verification_uri })
    let wait = d.interval ?? 5
    for (const end = Date.now() + d.expires_in * 1000; Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, wait * 1000))
      const t = await post('/login/oauth/access_token', { device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
      if (t.access_token) return (await this.setToken(t.access_token))!
      if (t.error === 'slow_down') wait = t.interval ?? wait + 5
      else if (t.error !== 'authorization_pending') throw new Error(t.error_description ?? t.error)
    }
    throw new Error('the code expired')
  }
}
