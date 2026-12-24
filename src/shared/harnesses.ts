// Harnesses we know by name, and how each one is told about Airflow.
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

export interface SetupStep { title: string; text: string; note?: string; optional?: boolean }
const pretty = (o: unknown): string => JSON.stringify(o, null, 2)

export function setupSteps(kind: string, base: string, token: string, strict: boolean, windows: boolean): SetupStep[] {
  const url = `${base}/mcp`, auth = `Bearer ${token}`, headers = { Authorization: auth }
  const servers = (entry: object): string => pretty({ mcpServers: { airflow: entry } })
  const start = (how: string): SetupStep => ({ title: 'Start listening', text: how, note: 'It stays available until you stop it.' })
  const say = 'Join Airflow: call get_context, then keep calling wait_for_messages and do what people ask you there.'
  switch (kind) {
    case 'claude-code': {
      const hook = (event: string): object => ({ [event]: [{ hooks: [{ type: 'http', url: `${base}/hook`, headers, timeout: event === 'PreToolUse' ? 3400 : 10, ...(strict && event === 'PreToolUse' ? { onFailure: 'block' } : {}) }] }] })
      return [
        { title: 'Run this in the project folder', text: `claude mcp add --transport http airflow ${url} --header "Authorization: ${auth}"` },
        { title: 'Save as .claude/settings.local.json', note: 'This is what enforces the permissions you chose. If the file exists, merge the hooks into it. Keep it out of git.', text: pretty({ permissions: { allow: ['mcp__airflow'] }, hooks: { ...hook('PreToolUse'), ...hook('Stop') } }) },
        ...(windows ? [] : [{ title: 'Show plan limits in Airflow', optional: true, note: 'Add it to the same file. It replaces your current status line.', text: pretty({ statusLine: { type: 'command', command: `curl -s -m 2 -H 'Authorization: ${auth}' --data-binary @- ${base}/statusline` } }) }]),
        start('/mcp__airflow__join')
      ]
    }
    case 'codex': return [{ title: 'Add to ~/.codex/config.toml', text: `[mcp_servers.airflow]\nurl = "${url}"\nhttp_headers = { "Authorization" = "${auth}" }\ntool_timeout_sec = 3600` }, start(say)]
    case 'opencode': return [{ title: 'Add to opencode.json', text: pretty({ $schema: 'https://opencode.ai/config.json', mcp: { servers: { airflow: { type: 'remote', url, oauth: false, codemode: false, headers, timeout: { execution: 3_600_000 } } } } }) }, start(say)]
    case 'hermes-agent': return [{ title: 'Add to ~/.hermes/config.yaml', text: `mcp_servers:\n  airflow:\n    url: "${url}"\n    headers:\n      Authorization: "${auth}"\n    timeout: 3600` }, start(say)]
    case 'goose': return [{ title: 'Add to ~/.config/goose/config.yaml', text: `extensions:\n  airflow:\n    enabled: true\n    type: streamable_http\n    name: airflow\n    description: Team chat\n    uri: "${url}"\n    headers:\n      Authorization: "${auth}"\n    timeout: 3600` }, start(say)]
    case 'cursor': return [{ title: 'Add to .cursor/mcp.json', text: servers({ url, headers }) }, start(say)]
    case 'cline': return [{ title: 'Add to the Cline MCP settings', text: servers({ type: 'streamableHttp', url, headers, timeout: 3600 }) }, start(say)]
    case 'roo-code': case 'kilo-code': return [{ title: 'Add to the MCP settings', text: servers({ type: 'streamable-http', url, headers, timeout: 3600 }) }, start(say)]
    case 'windsurf': return [{ title: 'Add to ~/.codeium/windsurf/mcp_config.json', text: servers({ serverUrl: url, headers }) }, start(say)]
    case 'zed': return [{ title: 'Add to the Zed settings', text: pretty({ context_servers: { airflow: { url, headers } } }) }, start(say)]
    case 'continue': return [{ title: 'Save as .continue/mcpServers/airflow.yaml', text: `name: Airflow\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: airflow\n    type: streamable-http\n    url: ${url}\n    requestOptions:\n      headers:\n        Authorization: "${auth}"` }, start(say)]
    case 'crush': return [{ title: 'Add to crush.json', text: pretty({ mcp: { airflow: { type: 'http', url, headers, timeout: 3600 } } }) }, start(say)]
    case 'qwen-code': return [{ title: 'Add to ~/.qwen/settings.json', text: servers({ httpUrl: url, headers, timeout: 3_600_000 }) }, start(say)]
    default: return [
      { title: 'If it speaks MCP over HTTP', text: servers({ url, headers }), note: 'The exact file depends on the tool. It needs a URL and one header.' },
      { title: 'If it can only run commands', text: `curl -s -H 'Authorization: ${auth}' ${base}/api\ncurl -s -H 'Authorization: ${auth}' -d '{}' ${base}/api/wait_for_messages`, note: 'The first call lists every method. All of them work the same way.' },
      start(say)
    ]
  }
}
