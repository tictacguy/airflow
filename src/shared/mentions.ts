import type { SpaceState } from './reducer.ts'

export function mentionables(s: SpaceState): { id: string; name: string; harness: boolean }[] {
  return [
    ...Object.values(s.harnesses).filter((h) => h.active).map((h) => ({ id: h.id, name: h.config.name, harness: true })),
    ...Object.values(s.members).filter((m) => m.active).map((m) => ({ id: m.id, name: m.name, harness: false }))
  ]
}
/** Longest names first, so "@Ann Lee" is not read as "@Ann". */
export function splitMentions(s: SpaceState, text: string): (string | { id: string; name: string; harness: boolean })[] {
  const people = mentionables(s).sort((a, b) => b.name.length - a.name.length)
  const out: (string | { id: string; name: string; harness: boolean })[] = []
  let plain = ''
  for (let i = 0; i < text.length; ) {
    const hit = text[i] === '@' && !/[\p{L}\p{N}]/u.test(text[i - 1] ?? '')
      ? people.find((p) => text.slice(i + 1, i + 1 + p.name.length).toLowerCase() === p.name.toLowerCase() && !/[\p{L}\p{N}_]/u.test(text[i + 1 + p.name.length] ?? ''))
      : undefined
    if (hit) { if (plain) out.push(plain); plain = ''; out.push(hit); i += hit.name.length + 1 } else plain += text[i++]
  }
  if (plain) out.push(plain)
  return out
}
export const findMentions = (s: SpaceState, text: string): string[] =>
  [...new Set(splitMentions(s, text).flatMap((p) => (typeof p === 'string' ? [] : [p.id])))]
