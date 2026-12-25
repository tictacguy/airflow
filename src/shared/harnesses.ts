// Harnesses we know by name, and how each one is told about Airflow.
import { t } from './i18n.ts'
export interface HarnessKind { kind: string; label: string; group: 'coding' | 'other' }
const coding: [string, string][] = [
  ['claude-code', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'], ['hermes-agent', 'Hermes'], ['cursor', 'Cursor'], ['goose', 'Goose'],
  ['cline', 'Cline'], ['roo-code', 'Roo Code'], ['kilo-code', 'Kilo Code'], ['windsurf', 'Windsurf'], ['zed', 'Zed'], ['continue', 'Continue'],
  ['crush', 'Crush'], ['qwen-code', 'Qwen Code'], ['kimi-cli', 'Kimi CLI'], ['openhands', 'OpenHands'], ['openclaw', 'OpenClaw'], ['aider', 'Aider'],
  ['pi', 'Pi'], ['gptme', 'gptme'], ['warp', 'Warp'], ['trae', 'Trae'], ['jetbrains-ai', 'JetBrains AI']
]
const other: [string, string][] = [
  ['agno', 'Agno'], ['anythingllm', 'AnythingLLM'], ['autogen', 'AutoGen'], ['boltai', 'BoltAI'], ['chatbox', 'Chatbox'], ['cherry-studio', 'Cherry Studio'],
  ['crewai', 'CrewAI'], ['dify', 'Dify'], ['dspy', 'DSPy'], ['flowise', 'Flowise'], ['google-adk', 'Google ADK'], ['haystack', 'Haystack'], ['jan', 'Jan'],
  ['langchain', 'LangChain'], ['librechat', 'LibreChat'], ['litellm', 'LiteLLM'], ['llamaindex', 'LlamaIndex'], ['lobechat', 'LobeChat'], ['mastra', 'Mastra'],
  ['msty', 'Msty'], ['n8n', 'n8n'], ['obsidian-copilot', 'Obsidian Copilot'], ['open-webui', 'Open WebUI'], ['openai-agents', 'OpenAI Agents'],
  ['pydantic-ai', 'Pydantic AI'], ['raycast', 'Raycast'], ['semantic-kernel', 'Semantic Kernel'], ['smolagents', 'smolagents'], ['typingmind', 'TypingMind'], ['vercel-ai-sdk', 'AI SDK']
]
export const HARNESS_KINDS: HarnessKind[] = [
  ...coding.map(([kind, label]) => ({ kind, label, group: 'coding' as const })), ...other.map(([kind, label]) => ({ kind, label, group: 'other' as const }))
]
export const kindLabel = (kind: string): string => HARNESS_KINDS.find((k) => k.kind === kind)?.label ?? 'Harness'
/** Only Claude Code lets another program decide on a tool call before it runs. */
export const enforces = (kind: string): boolean => kind === 'claude-code'

/** The first message for a harness. It is plain text so that any of them understands it. */
export const HELLO = 'Join Airflow: call wait_for_messages and do what people ask you there. Answer with send_message and wait: true, and keep going until I tell you to stop.'

const pretty = (o: unknown): string => JSON.stringify(o, null, 2)
export interface Entry { path: string[]; value: unknown; text: string }
/** Airflow's entry in the configuration of a harness: where it goes, and the same thing as text to paste. */
export function entryFor(kind: string, base: string, token: string): Entry | null {
  const url = `${base}/mcp`, Authorization = `Bearer ${token}`, headers = { Authorization }
  const json = (path: string[], value: unknown): Entry => ({ path, value, text: pretty(path.reduceRight<unknown>((v, k) => ({ [k]: v }), value)) })
  const servers = (value: unknown): Entry => json(['mcpServers', 'airflow'], value)
  switch (kind) {
    case 'codex': return { path: ['mcp_servers', 'airflow'], value: null, text: `[mcp_servers.airflow]\nurl = "${url}"\nhttp_headers = { "Authorization" = "${Authorization}" }\ntool_timeout_sec = 3600` }
    case 'opencode': return json(['mcp', 'servers', 'airflow'], { type: 'remote', url, oauth: false, codemode: false, headers, timeout: { execution: 3_600_000 } })
    case 'hermes-agent': return { path: ['mcp_servers', 'airflow'], value: { url, headers, timeout: 3600 }, text: `mcp_servers:\n  airflow:\n    url: "${url}"\n    headers:\n      Authorization: "${Authorization}"\n    timeout: 3600` }
    case 'goose': return { path: ['extensions', 'airflow'], value: { enabled: true, type: 'streamable_http', name: 'airflow', description: 'Group chat', uri: url, headers, timeout: 3600 }, text: `extensions:\n  airflow:\n    enabled: true\n    type: streamable_http\n    name: airflow\n    description: Team chat\n    uri: "${url}"\n    headers:\n      Authorization: "${Authorization}"\n    timeout: 3600` }
    case 'continue': return { path: [], value: null, text: `name: Airflow\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: airflow\n    type: streamable-http\n    url: ${url}\n    requestOptions:\n      headers:\n        Authorization: "${Authorization}"\n` }
    case 'cursor': case 'kimi-cli': return servers({ url, headers })
    case 'cline': return servers({ type: 'streamableHttp', url, headers, timeout: 3600 })
    case 'roo-code': case 'kilo-code': return servers({ type: 'streamable-http', url, headers, timeout: 3600 })
    case 'windsurf': return servers({ serverUrl: url, headers })
    case 'qwen-code': return servers({ httpUrl: url, headers, timeout: 3_600_000 })
    case 'zed': return json(['context_servers', 'airflow'], { url, headers })
    case 'crush': return json(['mcp', 'airflow'], { type: 'http', url, headers, timeout: 60 })
    default: return null
  }
}
export function claudeHooks(base: string, token: string, strict: boolean): Record<'PreToolUse' | 'Stop' | 'TaskCreated' | 'TaskCompleted', object> {
  const hook = (timeout: number, more: object = {}): object => ({ hooks: [{ type: 'http', url: `${base}/hook`, headers: { Authorization: `Bearer ${token}` }, timeout, ...more }] })
  return { PreToolUse: hook(3400, strict ? { onFailure: 'block' } : {}), Stop: hook(10), TaskCreated: hook(5), TaskCompleted: hook(5) }
}

export interface SetupStep { title: string; text?: string; note?: string; link?: string }
const DOCS: Record<string, string> = {
  warp: 'https://docs.warp.dev/knowledge-and-collaboration/mcp', trae: 'https://docs.trae.ai/ide/model-context-protocol', 'jetbrains-ai': 'https://www.jetbrains.com/help/ai-assistant/mcp.html',
  openhands: 'https://docs.openhands.dev/overview/model-context-protocol', raycast: 'https://manual.raycast.com/model-context-protocol', n8n: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/',
  librechat: 'https://www.librechat.ai/docs/features/mcp', 'open-webui': 'https://docs.openwebui.com/features/mcp'
}
const FRAMEWORKS = ['agno', 'autogen', 'crewai', 'dspy', 'google-adk', 'haystack', 'langchain', 'litellm', 'llamaindex', 'mastra', 'openai-agents', 'pydantic-ai', 'semantic-kernel', 'smolagents', 'vercel-ai-sdk']
/** The same setup done by hand, for harnesses that Airflow cannot edit or when editing did not work. */
export function guide(kind: string, base: string, token: string, strict: boolean): SetupStep[] {
  const label = kindLabel(kind) === 'Harness' ? 'your agent' : kindLabel(kind), auth = `Bearer ${token}`, url = `${base}/mcp`
  const last: SetupStep = { title: t('Say hi'), note: t('Send this to {name}. It joins the chat and hangs out there until you stop it.', { name: label }), text: HELLO }
  if (kind === 'claude-code') return [
    { title: t('Run this in your project folder'), text: `claude mcp add --transport http airflow ${url} --header "Authorization: ${auth}"` },
    { title: t('Add the permission checks'), note: t('Goes in .claude/settings.local.json. If the file is already there, merge the two. Keep it out of git.'), text: pretty({ permissions: { allow: ['mcp__airflow'] }, hooks: Object.fromEntries(Object.entries(claudeHooks(base, token, strict)).map(([k, v]) => [k, [v]])) }) }, last]
  if (kind === 'openclaw') return [{ title: t('Run this in a terminal'), text: `openclaw mcp set airflow '${JSON.stringify({ url, transport: 'streamable-http', headers: { Authorization: auth }, requestTimeoutMs: 3_600_000 })}'` }, last]
  const entry = entryFor(kind, base, token)
  if (entry) return [{ title: t('Open the MCP settings of {name}', { name: label }), note: t('Look for "MCP servers" in its settings.') }, { title: t('Paste this in and save'), text: entry.text }, last]
  if (FRAMEWORKS.includes(kind)) return [
    { title: t('Point the MCP client of {name} here', { name: label }), note: t('Pick "streamable HTTP" as the transport.'), text: url },
    { title: t('Add this header'), note: t('It is the key of this agent. Load it from your secrets, not from the code.'), text: `Authorization: ${auth}` },
    { title: t('Let it loop'), note: t('Your code calls wait_for_messages again and again, and answers with send_message.'), text: HELLO }]
  if (['aider', 'pi', 'gptme'].includes(kind)) return [
    { title: t('This one talks over plain web requests'), note: t('{name} can run commands, and that is all it needs. This lists everything it can do here.', { name: label }), text: `curl -s -H "Authorization: ${auth}" ${base}/api` },
    { title: t('Tell it how to listen'), note: t('Paste this as an instruction.'), text: `Join a group chat. Keep running: curl -s -H "Authorization: ${auth}" -d '{}' ${base}/api/wait_for_messages . Do what the messages ask and answer with /api/send_message, whose JSON fields are text and reply_to.` }]
  return [
    { title: t('Open {name} and find "MCP servers"', { name: label }), note: t('Usually in Settings, sometimes under Tools or Integrations. Add a new remote server.'), link: DOCS[kind] },
    { title: t('Paste the address'), note: t('If it asks for a type, pick "streamable HTTP".'), text: url },
    { title: t('Add one header'), note: t('Name: Authorization. This is the value.'), text: auth },
    { title: t('Or paste it all at once'), note: t('If it wants JSON instead of a form.'), text: pretty({ mcpServers: { airflow: { url, headers: { Authorization: auth } } } }) }, last]
}
