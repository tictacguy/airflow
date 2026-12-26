// Looking at files without leaving the app: pictures, pages, documents, tables and code.
import { useEffect, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Download, FolderOpen } from 'lucide-react'
import type { FileRef } from '../../../shared/events.ts'
import { t } from '../../../shared/i18n.ts'
import { act, bytes, call, show, store } from '../store.ts'
import { Button, Choice, CodeBox, Dialog } from './ui.tsx'

export type Sort = 'image' | 'page' | 'doc' | 'table' | 'code' | 'other'
const extOf = (name: string): string => name.match(/\.([A-Za-z0-9]{1,8})$/)?.[1].toLowerCase() ?? ''
const SORTS: Record<string, Sort> = Object.fromEntries((Object.entries({
  image: 'png jpg jpeg gif webp svg', page: 'html htm', doc: 'md markdown mdx', table: 'csv tsv',
  code: 'txt log json jsonc yaml yml toml xml ini diff patch js jsx ts tsx mjs cjs css scss py rb go rs java kt swift c h cpp hpp cs php sh sql vue svelte astro lua dart gradle'
}) as [Sort, string][]).flatMap(([sort, list]) => list.split(' ').map((x) => [x, sort])))
export const sortOf = (name: string): Sort => SORTS[extOf(name)] ?? 'other'

/** A sheet of paper with the kind of file on it. */
export const Sheet = ({ name, size = 40 }: { name: string; size?: number }): ReactNode => <span className={`sheet-icon is-${sortOf(name)}`} style={{ height: size, width: size * 0.8, fontSize: size * (extOf(name).length > 3 ? 0.2 : 0.24) }} aria-hidden><b>{(extOf(name) || '?').slice(0, 4)}</b></span>

const urls = new Map<string, string>()
export const mimeFor = (f: FileRef): string => (extOf(f.name) === 'svg' ? 'image/svg+xml' : f.mime)
const bytesOf = (f: FileRef): Promise<Uint8Array<ArrayBuffer>> => call('file', f)
/** The address of a picture, once it is here. Pictures that you just picked are here already. */
export function usePicture(f: FileRef): { src: string | undefined; failed: boolean } {
  const wanted = sortOf(f.name) === 'image'
  const [src, setSrc] = useState(urls.get(f.blob)), [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!wanted || src || store.status !== 'online') return
    let live = true
    bytesOf(f).then((d) => { const u = URL.createObjectURL(new Blob([d], { type: mimeFor(f) })); urls.set(f.blob, u); if (live) setSrc(u) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [f.blob, wanted, src, store.status])
  return { src, failed }
}
export const keepPicture = (f: FileRef, url: string): void => { urls.set(f.blob, url) }

export type Viewing = { name: string; ref: FileRef } | { name: string; agent: string; path: string }
export const viewFile = (ref: FileRef): void => { if (sortOf(ref.name) === 'other') void act(call('saveFile', ref)); else show({ viewer: { name: ref.name, ref } }) }
export const viewLocal = (agent: string, path: string): void => show({ viewer: { name: path.split('/').at(-1)!, agent, path } })

/** Splits a table made of text. Quotes may hold commas and new lines. */
export function cells(text: string, by: string): string[][] {
  const out: string[][] = [[]]
  let cell = '', quoted = false
  const end = (): void => { out.at(-1)!.push(cell); cell = '' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++ } else quoted = false } else if (c === '"') quoted = true
    else if (c === by) end()
    else if (c === '\n') { end(); out.push([]) } else if (c !== '\r') cell += c
  }
  end()
  return out.filter((r) => r.length > 1 || r[0]).slice(0, 500)
}
function Page({ html }: { html: string }): ReactNode {
  const [src, setSrc] = useState('')
  useEffect(() => { void act(call<string>('page', html)).then((u) => { if (u) setSrc(u) }) }, [html])
  return src ? <iframe className="page-frame" src={src} sandbox="allow-scripts" title={t('Preview')} referrerPolicy="no-referrer" /> : <span className="loading center" />
}
/** A document, on paper. */
export const Doc = ({ text, small }: { text: string; small?: boolean }): ReactNode => <article className={`md ${small ? 'note-doc' : 'paper-doc'}`}><Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>, img: ({ alt }) => <em>{alt}</em>, pre: ({ children }) => <pre className="plain-pre">{children}</pre> }}>{text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?(?:p|div|img|a|br|h[1-6]|picture|source|sub|sup|details|summary|kbd|table|tr|td|th|tbody|thead|b|i|em|strong|span|center)\b[^>]*>/gi, '')}</Markdown></article>
export function Viewer({ v, onClose }: { v: Viewing; onClose: () => void }): ReactNode {
  const sort = sortOf(v.name), ref = 'ref' in v ? v.ref : null
  const [text, setText] = useState<string | null>(null), [problem, setProblem] = useState(''), [source, setSource] = useState(false)
  const picture = ref && sort === 'image'
  useEffect(() => {
    if (picture) return
    const got = ref ? bytesOf(ref).then((d) => new TextDecoder().decode(d)) : call<string>('peek', (v as { agent: string }).agent, (v as { path: string }).path)
    got.then(setText, (e: Error) => setProblem(e.message))
  }, [])
  const both = sort === 'page' || sort === 'doc' || sort === 'table'
  const foot = <>{both && <Choice label={t('Show')} value={source ? 'source' : 'nice'} options={[['nice', t('Preview')], ['source', t('Source')]]} onChange={(x) => setSource(x === 'source')} />}<span className="muted cut-line">{ref ? bytes(ref.size) : (v as { path: string }).path}</span><span className="grow" />
    {ref ? <Button run={() => call('saveFile', ref)}><Download size={14} />{t('Save')}</Button> : <Button run={() => call('reveal', (v as { agent: string }).agent, (v as { path: string }).path)}><FolderOpen size={14} />{t('Show in folder')}</Button>}</>
  return (
    <Dialog title={v.name} size="view" onClose={onClose} foot={foot}>
      {problem ? <p className="alert">{t(problem)}</p> : picture ? <Picture f={ref} /> : text === null ? <span className="loading center" />
        : source || !both ? <CodeBox text={text} open>{text.slice(0, 400_000)}</CodeBox>
          : sort === 'page' ? <Page html={text} />
            : sort === 'doc' ? <Doc text={text} />
              : <div className="table-wrap"><table>{cells(text, extOf(v.name) === 'tsv' ? '\t' : text.split('\n')[0].includes(';') && !text.split('\n')[0].includes(',') ? ';' : ',').map((r, i) => <tr key={i}>{r.map((c, k) => (i ? <td key={k}>{c}</td> : <th key={k}>{c}</th>))}</tr>)}</table></div>}
    </Dialog>
  )
}
function Picture({ f }: { f: FileRef }): ReactNode {
  const { src, failed } = usePicture(f)
  return failed ? <p className="alert">{t('This one is gone')}</p> : src ? <img className="full" src={src} alt={f.name} /> : <span className="loading center" />
}

/** A file in a message: pictures as they are, everything else as a card that opens. */
export function Attachment({ f }: { f: FileRef }): ReactNode {
  const { src, failed } = usePicture(f), sort = sortOf(f.name)
  if (sort === 'image' && !failed) return <button className="shot" onClick={() => viewFile(f)} aria-label={t('Open {name}', { name: f.name })}>{src ? <img src={src} alt={f.name} loading="lazy" decoding="async" /> : <span className="loading" />}</button>
  return <button className="file" onClick={() => viewFile(f)} title={f.name}><Sheet name={f.name} /><span><b>{f.name}</b><small>{failed ? t('This one is gone') : `${sort === 'other' ? t('Save') : t('Open')} · ${bytes(f.size)}`}</small></span></button>
}
