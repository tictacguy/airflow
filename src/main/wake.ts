// Opening an agent and following it until it sits in the chat. Every step told to the window is something that really happened.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import type { WakeStep } from '../shared/ipc.ts'
import { newLine, serviceOf, type Machine } from './connect.ts'
import type { LocalHarness } from './vault.ts'

export interface Watch { seen: (id: string) => number; state: (id: string) => string }
export interface Wake { machine: Machine; base: string; watch: Watch; script: { file: string; mark: string }; open: (file: string) => Promise<void>; tell: (step: WakeStep) => void; signal: AbortSignal; /** Milliseconds, shorter in tests. */ pace?: { look: number; line: number; quiet: number; end: number } }

export async function wakeUp(h: LocalHarness, w: Wake): Promise<void> {
  const pace = w.pace ?? { look: 400, line: 100_000, quiet: 120_000, end: 900_000 }
  const until = async (ms: number, check: () => boolean): Promise<boolean> => {
    for (const end = Date.now() + ms; Date.now() < end && !w.signal.aborted; await new Promise((r) => setTimeout(r, pace.look))) if (check()) return true
    return false
  }
  // Its service stops trying after Airflow has been closed for a while, and then every new window opens without us.
  if (!w.watch.seen(h.id) && serviceOf(w.machine, h)) {
    w.tell('line')
    const asked = Date.now()
    newLine(w.machine, h, w.base)
    await until(pace.line, () => w.watch.seen(h.id) >= asked)
    if (w.signal.aborted) return
  }
  w.tell('window')
  rmSync(w.script.mark, { force: true })
  // Strictly later: the contact that ended the step before can fall in this same millisecond.
  const opened = Date.now()
  await w.open(w.script.file)
  const mark = (): string => (existsSync(w.script.mark) ? readFileSync(w.script.mark, 'utf8').trim() : '')
  let told: WakeStep = 'window'
  const tell = (s: WakeStep): void => { if (s !== told) { told = s; w.tell(s) } }
  await until(pace.end, () => {
    const inside = w.watch.seen(h.id) > opened && ['listening', 'working', 'waiting'].includes(w.watch.state(h.id)), late = Date.now() - opened > pace.quiet
    if (inside) { tell('in'); return true }
    if (mark().startsWith('closed')) { tell('closed'); return true }
    // Once we said that something looks wrong, only good news changes it.
    if (told === 'quiet') return false
    if (late) tell('quiet'); else if (w.watch.seen(h.id) > opened) tell('hello'); else if (mark() && told === 'window') tell('boot')
    return false
  })
}
