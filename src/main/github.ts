// Read-only view of a repository. Public ones work without an account, private ones need your token.
// The token is yours alone: it stays in the vault and is only ever sent to api.github.com.
import { t } from '../shared/i18n.ts'
import type { Vault } from './vault.ts'

export interface GhItem { number: number; title: string; url: string; author: string; avatar: string; at: string; state: string; draft: boolean; labels: { name: string; color: string }[]; comments: number }
export interface GhRun { id: number; name: string; title: string; url: string; branch: string; status: string; conclusion: string | null; at: string; author: string }
export interface GhRelease { name: string; tag: string; url: string; at: string }
export interface GhRepo { repo: string; description: string; private: boolean; stars: number; branch: string; pulls: GhItem[]; issues: GhItem[]; runs: GhRun[]; releases: GhRelease[]; fetchedAt: number }
export interface GhMine { repo: string; private: boolean; description: string; at: string }
export interface DeviceCode { userCode: string; url: string }

// Public identifier of an OAuth app with device flow enabled. Not a secret. Empty until one is registered.
export const GITHUB_CLIENT_ID = process.env.AIRFLOW_GITHUB_CLIENT_ID ?? ''

type Json = Record<string, any> // GitHub's own shapes, read field by field below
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
    if (r.status === 404) throw new Error(token ? 'Repository not found, or your token cannot see it.' : 'Repository not found. If it is private, connect GitHub in Settings.')
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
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
  async load(repo: string, force = false): Promise<GhRepo> {
    if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) throw new Error('write it as owner/name')
    const old = this.repos.get(repo)
    // Without an account GitHub allows 60 requests an hour, and a refresh takes five.
    const maxAge = force ? 10_000 : this.vault.data!.githubToken ? 60_000 : 10 * 60_000
    if (old && Date.now() - old.fetchedAt < maxAge) return old
    const base = `/repos/${repo}`
    const [r, pulls, issues, runs, releases] = await Promise.all([
      this.get(base), this.get(`${base}/pulls?state=all&sort=updated&direction=desc&per_page=40`),
      this.get(`${base}/issues?state=all&sort=updated&direction=desc&per_page=60`),
      this.get(`${base}/actions/runs?per_page=40`).catch(() => ({ workflow_runs: [] })), this.get(`${base}/releases?per_page=10`)
    ])
    const item = (i: Json): GhItem => ({
      number: i.number, title: i.title, url: i.html_url, author: i.user?.login ?? 'ghost', avatar: i.user?.avatar_url ?? '', at: i.updated_at,
      state: i.merged_at ? 'merged' : i.state, draft: !!i.draft, labels: (i.labels ?? []).slice(0, 4).map((l: Json) => ({ name: l.name, color: l.color })), comments: i.comments ?? 0
    })
    const out: GhRepo = {
      repo, description: r.description ?? '', private: r.private, stars: r.stargazers_count, branch: r.default_branch,
      pulls: pulls.map(item), issues: issues.filter((i: Json) => !i.pull_request).map(item),
      runs: runs.workflow_runs.map((x: Json) => ({ id: x.id, name: x.name ?? '', title: x.display_title ?? '', url: x.html_url, branch: x.head_branch ?? '', status: x.status, conclusion: x.conclusion, at: x.updated_at, author: x.actor?.login ?? '' })),
      releases: releases.map((x: Json) => ({ name: x.name || x.tag_name, tag: x.tag_name, url: x.html_url, at: x.published_at ?? x.created_at })), fetchedAt: Date.now()
    }
    this.repos.set(repo, out)
    return out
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
