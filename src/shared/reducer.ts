// Turns the event log of a space into its current state.
// This is where authorization lives: the relay cannot read events, so every client applies
// the same rules to the same ordered log and drops whatever the author was not allowed to do.
import type { Body, Capability, Column, DecisionRule, FileRef, HarnessConfig, Policy, Role, Settings, SpaceEvent, Verdict, Work } from './events.ts'

export interface Member { id: string; name: string; avatar: string | null; boxKey: string; role: Role; active: boolean }
export interface Channel { id: string; name: string; topic: string; archived: boolean; /** A room where only agents write, so that they do not fill the chats of people. */ agents: boolean }
export interface Harness { id: string; owner: string; config: HarnessConfig; active: boolean; /** The repository it works on, as it says itself. */ repo: string | null }
export interface Poll {
  id: string; question: string; options: string[]; detail: string; capability: Capability | null; approval: boolean
  rule: DecisionRule; votes: Record<string, number>; status: 'open' | 'decided' | 'closed'; result: number | null; decidedSeq: number | null
}
export interface Message {
  id: string; seq: number; ts: number; author: string; channel: string; text: string; replyTo: string | null
  mentions: string[]; files: FileRef[]; edited: boolean; deleted: boolean; reactions: Record<string, string[]>; poll: Poll | null; work: Work | null
}
export interface Task {
  id: string; title: string; notes: string; column: Column; channel: string | null; assignee: string | null
  milestone: string | null; progress: number; createdBy: string; updatedBy: string; updatedAt: number
}
export interface Milestone { id: string; title: string; due: string | null }
export interface SpaceState {
  id: string; kind: 'team' | 'dm'; name: string; avatar: string | null; owner: string; peers: string[]; settings: Settings; seq: number; epoch: number
  rotations: Record<number, string[]>
  members: Record<string, Member>; channels: Record<string, Channel>; harnesses: Record<string, Harness>
  messages: Message[]; index: Map<string, Message>; tasks: Record<string, Task>; milestones: Record<string, Milestone>
  repos: string[]; /** Newest last. */ pins: string[]; seen: Set<string>
}

const RANK: Record<Role, number> = { guest: 0, member: 1, moderator: 2, admin: 3, owner: 4 }
const STRICT: Record<Verdict, number> = { allow: 0, ask: 1, deny: 2 }

export const DEFAULT_POLICY: Policy = { edit: 'allow', shell: 'allow', network: 'allow', git: 'allow', push: 'ask', destructive: 'ask', deploy: 'ask' }
export const DEFAULT_SETTINGS: Settings = {
  perms: { createChannels: 'admin', invite: 'admin', addHarness: 'member', manageTasks: 'member', linkRepos: 'admin', createPolls: 'member' },
  harness: { tasks: true, polls: true, files: true, policy: DEFAULT_POLICY },
  polls: { mode: 'first', quorum: 2, voters: 'member' },
  approvals: { mode: 'first', quorum: 1, voters: 'harness-owner' }
}

export const OWNER_APPROVES: DecisionRule = { mode: 'first', quorum: 1, voters: 'harness-owner' }

export function emptySpace(id: string): SpaceState {
  return {
    id, kind: 'team', name: '', avatar: null, owner: '', peers: [], settings: DEFAULT_SETTINGS, seq: 0, epoch: 1, rotations: {},
    members: {}, channels: {}, harnesses: {}, messages: [], index: new Map(), tasks: {}, milestones: {}, repos: [], pins: [], seen: new Set()
  }
}

export const atLeast = (s: SpaceState, user: string, role: Role): boolean => {
  const m = s.members[user]
  return !!m?.active && RANK[m.role] >= RANK[role]
}
export const can = (s: SpaceState, user: string, perm: keyof Settings['perms']): boolean => atLeast(s, user, s.settings.perms[perm])
export const activeMembers = (s: SpaceState): Member[] => Object.values(s.members).filter((m) => m.active)

/** The stricter of what the harness owner chose and what the space requires. */
export function effectivePolicy(s: SpaceState, h: Harness): Policy {
  const out = { ...h.config.policy }
  for (const k of Object.keys(out) as Capability[]) {
    const required = s.settings.harness.policy[k]
    if (STRICT[required] > STRICT[out[k]]) out[k] = required
  }
  return out
}

/** Whether a message from `author` may be delivered to the harness. In the rooms of the agents (`backstage`) they can always reach each other. */
export function mayInstruct(s: SpaceState, h: Harness, author: string, backstage = false): boolean {
  if (!h.active || author === h.id) return false
  const other = s.harnesses[author]
  if (other) return other.active && (h.config.fromHarnesses || backstage)
  if (author === h.owner) return true
  if (h.config.instruct === 'owner') return false
  return atLeast(s, author, ({ admins: 'admin', moderators: 'moderator', members: 'member' } as const)[h.config.instruct])
}
/** The rooms of the agents, those still open. */
export const backstages = (s: SpaceState): Channel[] => Object.values(s.channels).filter((c) => c.agents && !c.archived)
export const inChannel = (h: Harness, channel: string): boolean => h.config.channels === null || h.config.channels.includes(channel)

export function eligibleVoters(s: SpaceState, poll: Pick<Poll, 'rule'>, author: string): string[] {
  const owner = s.harnesses[author]?.owner ?? author
  if (poll.rule.voters === 'harness-owner') return s.members[owner]?.active ? [owner] : []
  const min = poll.rule.voters
  return activeMembers(s).filter((m) => RANK[m.role] >= RANK[min]).map((m) => m.id)
}
export function votesNeeded(rule: DecisionRule, eligible: number): number {
  if (rule.mode === 'first') return 1
  if (rule.mode === 'majority') return Math.floor(eligible / 2) + 1
  return Math.max(1, Math.min(rule.quorum, eligible))
}

/** Approvals always end with the "Deny" option. */
export const APPROVAL_OPTIONS = ['Approve', 'Approve for 1 hour', 'Deny']
export const approved = (p: Poll): boolean => p.approval && p.status === 'decided' && p.result !== null && p.result < 2

function settle(s: SpaceState, m: Message, seq: number): void {
  const p = m.poll!
  const eligible = eligibleVoters(s, p, m.author)
  const votes = eligible.filter((u) => u in p.votes).map((u) => p.votes[u])
  const need = votesNeeded(p.rule, eligible.length)
  const decide = (result: number): void => { p.status = 'decided'; p.result = result; p.decidedSeq = seq }
  if (p.approval) {
    // One "Deny" is a veto. The one-hour grant needs everyone who approved to have asked for it.
    if (votes.includes(2)) return decide(2)
    if (votes.length >= need) decide(votes.every((v) => v === 1) ? 1 : 0)
    return
  }
  for (let o = 0; o < p.options.length; o++) if (votes.filter((v) => v === o).length >= need) return decide(o)
}

type Handler<T extends Body['type']> = (s: SpaceState, e: SpaceEvent, b: Extract<Body, { type: T }>) => string | void

const DENIED = 'not allowed'
const actsInChannel = (s: SpaceState, author: string, channel: string): boolean => {
  const c = s.channels[channel]
  if (!c || c.archived) return false
  const h = s.harnesses[author]
  return h ? inChannel(h, channel) : !c.agents
}
const managesTasks = (s: SpaceState, author: string): boolean =>
  s.harnesses[author] ? s.settings.harness.tasks : can(s, author, 'manageTasks')
const ownsMessage = (s: SpaceState, m: Message, author: string): boolean => m.author === author || s.harnesses[m.author]?.owner === author
const nameTaken = (s: SpaceState, name: string, except?: string): boolean =>
  Object.values(s.harnesses).some((h) => h.active && h.id !== except && h.config.name.toLowerCase() === name.toLowerCase())

const handlers: { [T in Body['type']]: Handler<T> } = {
  'space.create': () => 'duplicate create',
  'space.update': (s, e, b) => {
    if (!atLeast(s, e.author, 'admin')) return DENIED
    if (b.name) s.name = b.name
    if (b.avatar !== undefined) s.avatar = b.avatar
    if (b.settings) s.settings = b.settings
  },
  'member.join': (s, e, b) => {
    if (s.kind === 'dm' && !s.peers.includes(e.author)) return DENIED
    if (s.harnesses[e.author]) return DENIED
    // In a direct chat both people are equals.
    // Leaving and coming back is not a way out of being a guest.
    const role: Role = e.author === s.owner || s.kind === 'dm' ? 'owner' : s.members[e.author]?.role === 'guest' ? 'guest' : 'member'
    s.members[e.author] = { id: e.author, name: b.name, avatar: b.avatar, boxKey: b.boxKey, role, active: true }
  },
  'member.update': (s, e, b) => { Object.assign(s.members[e.author], { name: b.name, avatar: b.avatar }) },
  'member.leave': (s, e) => drop(s, e.author),
  'member.remove': (s, e, b) => {
    const t = s.members[b.user]
    if (!t?.active || !atLeast(s, e.author, 'admin') || RANK[s.members[e.author].role] <= RANK[t.role]) return DENIED
    drop(s, b.user)
  },
  'member.role': (s, e, b) => {
    // Everybody hands out only what is below their own place.
    const t = s.members[b.user], mine = RANK[s.members[e.author].role]
    if (!t?.active || !atLeast(s, e.author, 'admin') || RANK[t.role] >= mine || RANK[b.role] >= mine) return DENIED
    t.role = b.role
  },
  'key.rotate': (s, e, b) => {
    if (!atLeast(s, e.author, 'admin') || b.epoch !== e.epoch + 1) return DENIED
    // Two admins can race; the relay accepts one of them, so both hashes are remembered.
    ;(s.rotations[b.epoch] ??= []).push(b.keyHash)
  },
  'channel.create': (s, e, b) => {
    if (!can(s, e.author, 'createChannels')) return DENIED
    s.channels[e.id] = { id: e.id, name: b.name, topic: b.topic, archived: false, agents: s.kind === 'team' && !!b.agents }
  },
  'channel.update': (s, e, b) => {
    const c = s.channels[b.channel]
    if (!c || !can(s, e.author, 'createChannels')) return DENIED
    // One room for people and one for agents always stay.
    if (b.archived && !c.archived && !Object.values(s.channels).some((x) => x !== c && !x.archived && x.agents === c.agents)) return 'the last one of its kind has to stay'
    if (b.name !== undefined) c.name = b.name
    if (b.topic !== undefined) c.topic = b.topic
    if (b.archived !== undefined) c.archived = b.archived
  },
  'message.send': (s, e, b) => {
    if (!actsInChannel(s, e.author, b.channel)) return DENIED
    if (!b.text.trim() && !b.files.length) return 'empty message'
    if (b.files.length && s.harnesses[e.author] && !s.settings.harness.files) return DENIED
    push(s, e, { channel: b.channel, text: b.text, replyTo: b.replyTo, mentions: b.mentions, files: b.files, poll: null, work: s.harnesses[e.author] ? b.work ?? null : null })
  },
  'message.edit': (s, e, b) => {
    const m = s.index.get(b.target)
    if (!m || m.author !== e.author || m.poll || m.deleted) return DENIED
    m.text = b.text; m.edited = true
  },
  'message.delete': (s, e, b) => {
    const m = s.index.get(b.target)
    if (!m || !(ownsMessage(s, m, e.author) || atLeast(s, e.author, 'moderator'))) return DENIED
    // A deleted request must not stay open and must never read as approved.
    if (m.poll) { m.poll.status = 'closed'; m.poll.result = null; m.poll.decidedSeq = e.seq; m.poll.detail = '' }
    m.deleted = true; m.text = ''; m.files = []; m.mentions = []; m.reactions = {}; m.work = null
    s.pins = s.pins.filter((x) => x !== m.id)
  },
  'message.pin': (s, e, b) => {
    const m = s.index.get(b.target)
    if (!m || m.deleted || !atLeast(s, e.author, 'member')) return DENIED
    s.pins = [...s.pins.filter((x) => x !== m.id), ...(b.on ? [m.id] : [])]
  },
  'message.react': (s, e, b) => {
    const m = s.index.get(b.target)
    if (!m || m.deleted) return DENIED
    const who = (m.reactions[b.emoji] ??= [])
    const i = who.indexOf(e.author)
    if (i < 0) who.push(e.author); else who.splice(i, 1)
    if (!who.length) delete m.reactions[b.emoji]
  },
  'poll.create': (s, e, b) => {
    // People cannot answer in a room of agents, so nothing is asked there.
    if (!actsInChannel(s, e.author, b.channel) || s.channels[b.channel].agents) return DENIED
    const h = s.harnesses[e.author]
    // Approvals are the safety path, so they work even where harness polls are switched off.
    if (b.approval ? !h : h ? !s.settings.harness.polls : !can(s, e.author, 'createPolls')) return DENIED
    push(s, e, {
      channel: b.channel, text: b.question, replyTo: null, mentions: [], files: [], work: null,
      poll: {
        id: e.id, question: b.question, options: b.approval ? APPROVAL_OPTIONS : b.options, detail: b.detail, capability: b.capability, approval: b.approval,
        // The rule is frozen here so that changing the settings never changes an open decision.
        rule: { ...(!b.approval ? s.settings.polls : h!.config.teamApprovals ? s.settings.approvals : OWNER_APPROVES) }, votes: {}, status: 'open', result: null, decidedSeq: null
      }
    })
  },
  'poll.vote': (s, e, b) => {
    const m = s.index.get(b.poll)
    if (!m?.poll || m.poll.status !== 'open' || b.option >= m.poll.options.length) return DENIED
    if (!eligibleVoters(s, m.poll, m.author).includes(e.author)) return DENIED
    m.poll.votes[e.author] = b.option
    settle(s, m, e.seq)
  },
  'poll.close': (s, e, b) => {
    const m = s.index.get(b.poll)
    if (!m?.poll || m.poll.status !== 'open' || !(ownsMessage(s, m, e.author) || atLeast(s, e.author, 'moderator'))) return DENIED
    m.poll.status = 'closed'; m.poll.decidedSeq = e.seq
  },
  'harness.add': (s, e, b) => {
    if (!can(s, e.author, 'addHarness') || s.members[b.harness]) return DENIED
    const known = s.harnesses[b.harness]
    if (known && known.owner !== e.author) return DENIED
    if (nameTaken(s, b.config.name, b.harness)) return 'name taken'
    s.harnesses[b.harness] = { id: b.harness, owner: e.author, config: b.config, active: true, repo: known?.repo ?? null }
  },
  'harness.update': (s, e, b) => {
    const h = s.harnesses[b.harness]
    if (!h?.active || h.owner !== e.author) return DENIED
    if (nameTaken(s, b.config.name, b.harness)) return 'name taken'
    h.config = b.config
  },
  'harness.remove': (s, e, b) => {
    const h = s.harnesses[b.harness]
    if (!h?.active || !(h.owner === e.author || atLeast(s, e.author, 'moderator'))) return DENIED
    h.active = false
  },
  'harness.repo': (s, e, b) => {
    if (!s.harnesses[e.author]) return DENIED
    s.harnesses[e.author].repo = b.repo
  },
  'task.create': (s, e, b) => {
    if (!managesTasks(s, e.author)) return DENIED
    const { type: _, ...fields } = b
    s.tasks[e.id] = { id: e.id, ...fields, createdBy: e.author, updatedBy: e.author, updatedAt: e.ts }
  },
  'task.update': (s, e, b) => {
    const t = s.tasks[b.task]
    if (!t || !managesTasks(s, e.author)) return DENIED
    Object.assign(t, b.patch, { updatedBy: e.author, updatedAt: e.ts })
  },
  'task.delete': (s, e, b) => {
    if (!s.tasks[b.task] || !managesTasks(s, e.author)) return DENIED
    delete s.tasks[b.task]
  },
  'milestone.create': (s, e, b) => {
    if (!managesTasks(s, e.author)) return DENIED
    s.milestones[e.id] = { id: e.id, title: b.title, due: b.due }
  },
  'milestone.delete': (s, e, b) => {
    if (!s.milestones[b.milestone] || !managesTasks(s, e.author)) return DENIED
    delete s.milestones[b.milestone]
    for (const t of Object.values(s.tasks)) if (t.milestone === b.milestone) t.milestone = null
  },
  'repo.add': (s, e, b) => {
    if (!can(s, e.author, 'linkRepos')) return DENIED
    if (!s.repos.includes(b.repo)) s.repos = [...s.repos, b.repo]
  },
  'repo.remove': (s, e, b) => {
    if (!can(s, e.author, 'linkRepos')) return DENIED
    s.repos = s.repos.filter((r) => r !== b.repo)
  }
}

const HARNESS_MAY = new Set<Body['type']>([
  'message.send', 'message.edit', 'message.delete', 'message.react', 'poll.create', 'poll.close', 'harness.repo',
  'task.create', 'task.update', 'task.delete', 'milestone.create', 'milestone.delete'
])

function drop(s: SpaceState, user: string): void {
  s.members[user].active = false
  if (s.members[user].role !== 'guest') s.members[user].role = 'member'
  for (const h of Object.values(s.harnesses)) if (h.owner === user) h.active = false
}
function push(s: SpaceState, e: SpaceEvent, m: Omit<Message, 'id' | 'seq' | 'ts' | 'author' | 'edited' | 'deleted' | 'reactions'>): void {
  const msg: Message = { id: e.id, seq: e.seq, ts: e.ts, author: e.author, edited: false, deleted: false, reactions: {}, ...m }
  s.messages.push(msg)
  s.index.set(msg.id, msg)
}

/** Applies one verified event in place. Returns why it was dropped, or null. */
export function apply(s: SpaceState, e: SpaceEvent): string | null {
  s.seq = Math.max(s.seq, e.seq)
  if (s.seen.has(e.id)) return 'replayed'
  s.seen.add(e.id)
  const b = e.body
  if (!s.owner) {
    if (b.type !== 'space.create') return 'space not created'
    Object.assign(s, { kind: b.kind, name: b.name, owner: e.author, peers: b.peers })
    return null
  }
  if (b.type !== 'member.join') {
    const h = s.harnesses[e.author]
    if (h ? !h.active || !HARNESS_MAY.has(b.type) : !s.members[e.author]?.active) return DENIED
  }
  return (handlers[b.type] as Handler<Body['type']>)(s, e, b as never) ?? null
}

export function progress(tasks: Task[]): number {
  if (!tasks.length) return 0
  return Math.round(tasks.reduce((n, t) => n + (t.column === 'done' ? 100 : t.progress), 0) / tasks.length)
}
