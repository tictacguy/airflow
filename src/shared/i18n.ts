// The words of the app. English lives in the code, and each language is a list from the English text to its own.
import de from './lang/de.ts'
import es from './lang/es.ts'
import fr from './lang/fr.ts'
import it from './lang/it.ts'

export const LANGUAGES = { en: 'English', it: 'Italiano', es: 'Español', fr: 'Français', de: 'Deutsch' } as const
export type Lang = keyof typeof LANGUAGES
export type Language = 'system' | Lang
const words: Record<Lang, Record<string, string>> = { en: {}, it, es, fr, de }
let now: Lang = 'en', dates = 'en'

/** `system` is the list of languages that the computer prefers, best first. */
export function setLanguage(choice: Language, system: readonly string[]): void {
  const known = system.find((l) => l.slice(0, 2) in LANGUAGES)
  now = choice !== 'system' ? choice : known ? (known.slice(0, 2) as Lang) : 'en'
  // Dates follow the region of the computer when it speaks the same language.
  dates = system.find((l) => l.slice(0, 2) === now) ?? now
}
export const language = (): Lang => now
export const locale = (): string => dates
/** `{name}` in the text is replaced with the value of that name. */
export function t(text: string, values?: Record<string, string | number>): string {
  const out = words[now][text] ?? text
  return values ? out.replace(/\{(\w+)\}/g, (all, k: string) => (k in values ? String(values[k]) : all)) : out
}
/** Picks between two English texts by number. `{n}` is the number. */
export const plural = (n: number, one: string, many: string, values?: Record<string, string | number>): string => t(n === 1 ? one : many, { n, ...values })
