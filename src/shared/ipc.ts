import type { Language } from './i18n.ts'
import type { HarnessLive, Live, SpaceEvent } from './events.ts'
export interface LocalHarnessInfo { id: string; name: string; kind: string; dir: string | null; connectedAt: number | null; auto: boolean; strict: boolean; model: string | null; repo: string | null }
export interface Me {
  id: string; name: string; avatar: string | null; relay: string; contactLink: string; harnesses: LocalHarnessInfo[]
  theme: 'system' | 'light' | 'dark'; notifications: boolean; port: number; hostError: string | null
  language: Language; /** What the computer speaks, best first. */ languages: string[]; giphy: boolean
  github: boolean; githubApp: boolean; read: Record<string, Record<string, number>>; version: string; platform: string
}
export interface SpaceDump { id: string; events: SpaceEvent[]; error: string | null }
/** Opening an agent: a new line for its service, the window, the agent starting, its first knock, and then it is in. `closed` and `quiet` are the ways it can go wrong. */
export type WakeStep = 'line' | 'window' | 'boot' | 'hello' | 'in' | 'closed' | 'quiet'
export type Push =
  | { t: 'me'; me: Me } | { t: 'space'; space: SpaceDump } | { t: 'gone'; space: string } | { t: 'event'; space: string; event: SpaceEvent }
  | { t: 'live'; space: string; author: string; live: Live } | { t: 'status'; status: string } | { t: 'link'; link: string }
  | { t: 'wake'; id: string; step: WakeStep }
  | { t: 'device'; userCode: string; url: string } | { t: 'show'; space: string; channel: string } | { t: 'update'; percent: number }
export interface Boot { me: Me | null; spaces: SpaceDump[]; status: string; live: Record<string, HarnessLive>; link: string | null }
