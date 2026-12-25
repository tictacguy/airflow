// Reads a tool call and says which permissions it needs.
// This is a guard rail for cooperative agents, not a sandbox: a script can hide anything from a pattern.
import type { Capability, Policy, Step, Verdict } from '../shared/events.ts'

const COMMANDS: [Capability, RegExp][] = [
  ['destructive', /\brm\s+(-\w*[rf]|--(recursive|force))|\bgit\b[^|;&]*(\breset\b[^|;&]*--hard|\bclean\b[^|;&]*-\w*f|\bbranch\b[^|;&]*\s-D|\bpush\b[^|;&]*(--force|\s-f\b|--delete|\s\+\S)|\bcheckout\b[^|;&]*\s--\s|\brestore\b|\bstash\s+(drop|clear))|\b(drop|truncate)\s+(table|database|schema)\b|\bdelete\s+from\b|\bmkfs|\bdd\b[^|;&]*\bof=|\bfind\b[^|;&]*-delete|\bsudo\b|\bdocker\b[^|;&]*(prune|volume\s+rm|down\s[^|;&]*-v)|\bRemove-Item\b|\b(rmdir|del)\s+\/s/i],
  ['deploy', /\b(npm|pnpm|yarn|bun|cargo|poetry|uv)\s+publish\b|\btwine\s+upload\b|\bdocker\s+(compose\s+)?push\b|\bkubectl\s+(apply|delete|rollout|scale|patch|replace|create)\b|\bterraform\s+(apply|destroy)\b|\bhelm\s+(install|upgrade|uninstall)\b|\b(vercel|netlify|wrangler|flyctl|fly|firebase|heroku|railway)\b|\b(ssh|scp|sftp)\s|\brsync\b[^|;&]*\S:|\b(aws|gcloud|az|ansible-playbook|pulumi)\s/i],
  ['push', /\bgit\b[^|;&]*\bpush\b|\bgh\s+(pr\s+(create|merge|close|edit|ready|review|comment)|issue\s+(create|close|edit|comment|delete)|release\s+(create|delete|edit|upload)|repo\s+(create|delete|edit|rename)|workflow\s+run|secret|api\b[^|;&]*(-X|--method|-f|-F|--field))/i],
  ['git', /\bgit\b[^|;&]*\b(commit|merge|rebase|tag|cherry-pick|revert|am|pull|switch|checkout|stash|reset)\b/i],
  ['network', /\b(curl|wget|http|nc|telnet)\s|\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b|\b(pip3?|uv|poetry|brew|apt|apt-get|gem|cargo|go)\s+(pip\s+)?(install|add|get)\b|\b(npx|bunx|uvx)\s|\bgit\b[^|;&]*\b(clone|fetch)\b/i]
]
/** Files that must never travel or show up on a screen by mistake. */
export const secret = (path: string): boolean => path.split(/[\\/]/).some((p) => p === '.git' || p === '.ssh' || (/^\.env(\.|$)/.test(p) && !p.endsWith('.example')))
const first = (s: unknown, n = 160): string => String(s ?? '').split('\n')[0].slice(0, n)
const tail = (p: unknown): string => String(p ?? '').split(/[\\/]/).slice(-2).join('/')

export function classifyCommand(command: string): Capability[] {
  return [...COMMANDS.filter(([, re]) => re.test(command)).map(([k]) => k), 'shell']
}
export function classify(tool: string, input: Record<string, unknown>): { needs: Capability[]; label: string; ask: string; detail: string; kind: Step['kind'] } {
  const r = describeCall(tool, input)
  return { ...r, kind: KINDS[tool] ?? 'note', ask: r.label.replace(/^(Running|Editing|Writing|Reading|Searching) /, (m) => ({ Writing: 'Write', Running: 'Run', Editing: 'Edit', Reading: 'Open', Searching: 'Search' })[m.trim()] + ' ') }
}
const KINDS: Record<string, Step['kind']> = {
  Bash: 'run', PowerShell: 'run', Monitor: 'run', Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Write: 'create', WebFetch: 'web', WebSearch: 'web',
  Read: 'read', Grep: 'search', Glob: 'search', Agent: 'delegate', Task: 'delegate'
}
function describeCall(tool: string, input: Record<string, unknown>): { needs: Capability[]; label: string; detail: string } {
  switch (tool) {
    case 'Bash': case 'PowerShell': case 'Monitor':
      return { needs: classifyCommand(String(input.command ?? '')), label: `Running ${first(input.command, 80)}`, detail: String(input.command ?? '') }
    case 'Edit': case 'Write': case 'MultiEdit': case 'NotebookEdit': {
      const path = input.file_path ?? input.notebook_path
      return { needs: ['edit'], label: `${tool === 'Write' ? 'Writing' : 'Editing'} ${tail(path)}`, detail: String(path ?? '') }
    }
    case 'WebFetch': return { needs: ['network'], label: `Reading ${first(input.url, 80)}`, detail: String(input.url ?? '') }
    case 'WebSearch': return { needs: ['network'], label: `Searching ${first(input.query, 80)}`, detail: String(input.query ?? '') }
    case 'Read': return { needs: [], label: `Reading ${tail(input.file_path)}`, detail: '' }
    case 'Grep': case 'Glob': return { needs: [], label: `Searching for ${first(input.pattern, 60)}`, detail: '' }
    case 'Agent': case 'Task': return { needs: [], label: `Delegating: ${first(input.description, 80)}`, detail: '' }
    default: return { needs: [], label: `Using ${tool}`, detail: '' }
  }
}
const ORDER: Verdict[] = ['allow', 'ask', 'deny']
/** The strictest answer among all the permissions a call needs. */
export function judge(policy: Policy, needs: Capability[]): { verdict: Verdict; capability: Capability | null } {
  let out: { verdict: Verdict; capability: Capability | null } = { verdict: 'allow', capability: null }
  for (const k of needs) if (ORDER.indexOf(policy[k]) > ORDER.indexOf(out.verdict)) out = { verdict: policy[k], capability: k }
  return out
}
