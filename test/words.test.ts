import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseSync } from 'vite'
import { LANGUAGES, language, plural, setLanguage, t } from '../src/shared/i18n.ts'
import { gifIn, gifUrl, gist } from '../src/shared/gif.ts'

const lists = await Promise.all(Object.keys(LANGUAGES).filter((l) => l !== 'en').map(async (l) => [l, (await import(`../src/shared/lang/${l}.ts`)).default] as [string, Record<string, string>]))
type Node = any
const holes = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join()

test('every text of the app is in every language', () => {
  const missing = new Set<string>()
  let count = 0
  for (const f of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x) && !x.includes('lang'))) {
    const look = (a: Node): void => {
      if (a.type === 'ConditionalExpression') { look(a.consequent); look(a.alternate) }
      const text = a.type === 'Literal' ? a.value : a.type === 'TemplateLiteral' && a.quasis.length === 1 ? a.quasis[0].value.cooked : null
      // Sample addresses and keys are the same everywhere.
      if (typeof text === 'string' && text && !/^\S+(:\/\/|_…)/.test(text)) { count++; for (const [l, w] of lists) if (!(text in w)) missing.add(`${l} ${f}: ${text}`) }
    }
    const walk = (n: Node): void => {
      if (n?.type === 'CallExpression') (n.callee.name === 't' ? n.arguments.slice(0, 1) : n.callee.name === 'plural' ? n.arguments.slice(1, 3) : []).forEach(look)
      if (n && typeof n === 'object') Object.values(n).forEach(walk)
    }
    walk(parseSync(f, readFileSync(join('src', f), 'utf8')).program)
  }
  assert.ok(count > 700, `found only ${count} texts`)
  assert.deepEqual([...missing], [])
})
test('the lists have the same texts, with the same blanks to fill', () => {
  const keys = Object.keys(lists[0][1])
  for (const [l, w] of lists) {
    assert.deepEqual(Object.keys(w), keys, l)
    for (const k of keys) { assert.ok(w[k].trim(), `${l}: ${k}`); assert.equal(holes(w[k]), holes(k), `${l}: ${k}`); assert.ok(!w[k].includes('—'), `${l}: ${k}`) }
  }
})
test('the language follows the computer until somebody picks one', () => {
  setLanguage('system', ['pt-BR', 'it-IT', 'en-US'])
  assert.deepEqual([language(), t('Settings'), plural(1, '{n} file', '{n} files')], ['it', 'Impostazioni', '1 file'])
  setLanguage('de', ['it-IT'])
  assert.equal(t('Settings'), 'Einstellungen')
  setLanguage('system', ['pt-BR'])
  assert.deepEqual([language(), t('never seen {x}', { x: 1 })], ['en', 'never seen 1'])
})
test('only a real Giphy address becomes a picture', () => {
  assert.equal(gifIn(gifUrl('abcDEF123')), gifUrl('abcDEF123'))
  for (const x of ['https://media.giphy.com.evil.net/media/abcDEF123/giphy.gif', 'look https://media.giphy.com/media/abcDEF123/giphy.gif', 'https://media.giphy.com/media/../giphy.gif']) assert.equal(gifIn(x), null)
})
test('a preview of a message is one plain line', () => {
  assert.equal(gist('## Found it\n`readSession` **never** looks at snake_case\n```ts\nconst a = 1\n```'), 'Found it readSession never looks at snake_case const a = 1')
  assert.equal(gist(gifUrl('abcDEF123')), 'GIF')
})
