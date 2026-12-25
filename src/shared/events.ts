// Every change in a space is one signed, encrypted event. This file is the wire format.
// Events come from other people's machines, so nothing here is trusted before it parses.
import { z } from 'zod'

export const CAPABILITIES = ['edit', 'shell', 'network', 'git', 'push', 'destructive', 'deploy'] as const
export type Capability = (typeof CAPABILITIES)[number]

export const EMOJI = ['👍', '👀', '✅', '🎉', '🚀', '❤️', '😂', '🔥', '🤔', '👏', '🙏', '💯'] as const

export const id = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)
const short = z.string().trim().min(1).max(80)
const role = z.enum(['owner', 'admin', 'moderator', 'member', 'guest'])
/** The least that somebody has to be. Guests can only talk, so nothing is ever open to them on purpose. */
const least = z.enum(['owner', 'admin', 'moderator', 'member'])
const verdict = z.enum(['allow', 'ask', 'deny'])
const epochSchema = z.number().int().min(1).max(1_000_000)
const avatar = z.string().max(24_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).nullable()

export const policySchema = z.object({
  edit: verdict, shell: verdict, network: verdict, git: verdict, push: verdict, destructive: verdict, deploy: verdict
})
export const ruleSchema = z.object({
  mode: z.enum(['first', 'quorum', 'majority']),
  quorum: z.number().int().min(1).max(100),
  voters: z.enum(['member', 'moderator', 'admin', 'owner', 'harness-owner'])
})
export const settingsSchema = z.object({
  perms: z.object({ createChannels: least, invite: least, addHarness: least, manageTasks: least, linkRepos: least, createPolls: least }),
  harness: z.object({ tasks: z.boolean(), polls: z.boolean(), files: z.boolean(), policy: policySchema }),
  polls: ruleSchema,
  approvals: ruleSchema
})
export const harnessConfigSchema = z.object({
  name: z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}$/u),
  kind: z.string().max(40),
  instruct: z.enum(['owner', 'admins', 'moderators', 'members']),
  fromHarnesses: z.boolean(),
  listen: z.enum(['mentions', 'all']),
  channels: z.array(id).max(200).nullable(),
  policy: policySchema,
  // Off: only the owner of the harness can approve what it does on their machine.
  teamApprovals: z.boolean(),
  shareActivity: z.boolean(),
  shareUsage: z.boolean()
})
export const fileSchema = z.object({
  blob: id, key: z.string().max(64), name: z.string().min(1).max(200), mime: z.string().max(100),
  size: z.number().int().min(0).max(26_214_400), hash: z.string().max(64)
})
const change = z.object({ path: z.string().max(500), add: z.number(), del: z.number(), status: z.string().max(2) })
const step = z.object({ kind: z.enum(['read', 'search', 'edit', 'create', 'run', 'web', 'delegate', 'note']), label: z.string().max(200) })
/** What an agent did before it wrote a message. Names only, never what is inside a file. */
const work = z.object({ steps: z.array(step).max(40), files: z.array(change).max(50), ms: z.number().int().min(0) })
const column = z.enum(['backlog', 'todo', 'doing', 'review', 'done'])
const taskFields = {
  title: z.string().trim().min(1).max(200), notes: z.string().max(4000), column, channel: id.nullable(), assignee: id.nullable(),
  milestone: id.nullable(), progress: z.number().int().min(0).max(100)
}
const repo = z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/)

const bodies = [
  z.object({ type: z.literal('space.create'), kind: z.enum(['team', 'dm']), name: short, peers: z.array(id).max(2) }),
  z.object({ type: z.literal('space.update'), name: short.optional(), avatar: avatar.optional(), settings: settingsSchema.optional() }),
  z.object({ type: z.literal('member.join'), name: short, avatar, boxKey: id }),
  z.object({ type: z.literal('member.update'), name: short, avatar }),
  z.object({ type: z.literal('member.leave') }),
  z.object({ type: z.literal('member.remove'), user: id }),
  z.object({ type: z.literal('member.role'), user: id, role: role.exclude(['owner']) }),
  z.object({ type: z.literal('key.rotate'), epoch: epochSchema, keyHash: z.string().max(64) }),
  z.object({ type: z.literal('channel.create'), name: short, topic: z.string().max(300), /** Only agents write there. People read. */ agents: z.boolean().optional() }),
  z.object({ type: z.literal('channel.update'), channel: id, name: short.optional(), topic: z.string().max(300).optional(), archived: z.boolean().optional() }),
  z.object({ type: z.literal('message.send'), channel: id, text: z.string().max(20_000), replyTo: id.nullable(), mentions: z.array(id).max(50), files: z.array(fileSchema).max(10), work: work.optional() }),
  z.object({ type: z.literal('message.edit'), target: id, text: z.string().min(1).max(20_000) }),
  z.object({ type: z.literal('message.delete'), target: id }),
  z.object({ type: z.literal('message.react'), target: id, emoji: z.enum(EMOJI) }),
  z.object({ type: z.literal('message.pin'), target: id, on: z.boolean() }),
  z.object({ type: z.literal('poll.create'), channel: id, question: z.string().trim().min(1).max(500), options: z.array(short).min(2).max(8), detail: z.string().max(8000), capability: z.enum(CAPABILITIES).nullable(), approval: z.boolean() }),
  z.object({ type: z.literal('poll.vote'), poll: id, option: z.number().int().min(0).max(7) }),
  z.object({ type: z.literal('poll.close'), poll: id }),
  z.object({ type: z.literal('harness.add'), harness: id, config: harnessConfigSchema }),
  z.object({ type: z.literal('harness.update'), harness: id, config: harnessConfigSchema }),
  z.object({ type: z.literal('harness.remove'), harness: id }),
  z.object({ type: z.literal('harness.repo'), repo: repo.nullable() }),
  z.object({ type: z.literal('task.create'), ...taskFields }),
  z.object({ type: z.literal('task.update'), task: id, patch: z.object(taskFields).partial() }),
  z.object({ type: z.literal('task.delete'), task: id }),
  z.object({ type: z.literal('milestone.create'), title: short, due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  z.object({ type: z.literal('milestone.delete'), milestone: id }),
  z.object({ type: z.literal('repo.add'), repo }),
  z.object({ type: z.literal('repo.remove'), repo })
] as const

export const bodySchema = z.discriminatedUnion('type', bodies)
export type Body = z.infer<typeof bodySchema>

// `id` makes a replayed event a no-op; `space` and `epoch` are also bound by the signature.
export const eventSchema = z.object({ id, ts: z.number().int().positive(), body: bodySchema })
/** A verified event: signature checked, position assigned by the relay. */
export interface SpaceEvent { id: string; ts: number; seq: number; epoch: number; author: string; body: Body }

export type Role = z.infer<typeof role>
export type Verdict = z.infer<typeof verdict>
export type Policy = z.infer<typeof policySchema>
export type DecisionRule = z.infer<typeof ruleSchema>
export type Settings = z.infer<typeof settingsSchema>
export type HarnessConfig = z.infer<typeof harnessConfigSchema>
export type FileRef = z.infer<typeof fileSchema>
export type Work = z.infer<typeof work>
export type Step = z.infer<typeof step>
export type Change = z.infer<typeof change>
export type Column = z.infer<typeof column>
export interface SpacePlan { name: string; avatar: string | null; channels: { name: string; topic: string }[]; backstage: { name: string; topic: string }; settings: Settings | null }
export const spacePlanSchema: z.ZodType<SpacePlan> = z.object({
  name: short, avatar, channels: z.array(z.object({ name: short, topic: z.string().max(300) })).min(1).max(12),
  backstage: z.object({ name: short, topic: z.string().max(300) }), settings: settingsSchema.nullable()
})
export const COLUMNS: Column[] = ['backlog', 'todo', 'doing', 'review', 'done']

// Live state. Never stored: the relay only passes it to whoever is connected.
export const liveSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('typing'), channel: id }),
  z.object({
    type: z.literal('harness'), harness: id,
    state: z.enum(['offline', 'idle', 'listening', 'working', 'waiting']),
    text: z.string().max(300), channel: id.nullable(),
    branch: z.string().max(200).nullable(),
    files: z.array(change).max(200),
    // The last few things it did in this job, and when the job began.
    steps: z.array(step).max(8).default([]), since: z.number().nullable().default(null),
    usage: z.object({
      tokens: z.number(), model: z.string().max(80).nullable(), context: z.number().nullable(),
      limits: z.array(z.object({ label: z.string().max(40), used: z.number(), resetsAt: z.number().nullable() })).max(6)
    }).nullable()
  })
])
export type Live = z.infer<typeof liveSchema>
export type HarnessLive = Extract<Live, { type: 'harness' }>
export type Usage = NonNullable<HarnessLive['usage']>
