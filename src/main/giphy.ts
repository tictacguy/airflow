// GIF search. It needs a free Giphy key, which stays in the vault. A GIF travels in the chat as its plain Giphy address.
import { gifUrl } from '../shared/gif.ts'
export interface Gif { id: string; title: string; preview: string; width: number; height: number; url: string }

export async function gifs(key: string, query: string, api = 'https://api.giphy.com'): Promise<Gif[]> {
  const q = query.trim().slice(0, 50)
  const url = `${api}/v1/gifs/${q ? 'search' : 'trending'}?${new URLSearchParams({ api_key: key, limit: '24', rating: 'pg-13', ...(q ? { q } : {}) })}`
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => { throw new Error('Giphy does not answer. Try again in a bit') })
  if (r.status === 401 || r.status === 403) throw new Error('Giphy refused the key. Check it in Settings')
  if (r.status === 429) throw new Error('That was a lot of GIFs. Giphy wants a break, try again later')
  if (!r.ok) throw new Error(`Giphy answered ${r.status}`)
  const { data } = (await r.json()) as { data: { id: string; title?: string; images: { fixed_width: { url: string; webp?: string; width: string; height: string } } }[] }
  return data.filter((g) => /^[A-Za-z0-9]{6,40}$/.test(g.id)).map((g) => ({ id: g.id, title: g.title ?? '', preview: g.images.fixed_width.webp || g.images.fixed_width.url, width: Number(g.images.fixed_width.width), height: Number(g.images.fixed_width.height), url: gifUrl(g.id) }))
}
