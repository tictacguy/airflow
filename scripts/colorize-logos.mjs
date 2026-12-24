// Gives every harness logo a colour. Logos that already ship in colour are copied untouched.
// Usage: node scripts/colorize-logos.mjs <source dir> <target dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const [src, dst] = process.argv.slice(2)
const colors = {
  'agno': '#FF4017', 'aider': '#14B014', 'autogen': '#3B7DD8', 'boltai': '#F5A623', 'cherry-studio': '#F0475B',
  'claude-code': '#D97757', 'cline': '#7C5CFF', 'codex': '#4F6BFF', 'continue': '#2F6FEB', 'crewai': '#FF5A50',
  'crush': '#E0479E', 'cursor': '#F54E00', 'dspy': '#C0392B', 'flowise': '#4B7BEC', 'goose': '#0E9F6E',
  'haystack': '#1C9E8A', 'hermes-agent': '#E0A100', 'jan': '#F2B705', 'jetbrains-ai': '#A93BEA', 'kilo-code': '#C9A800',
  'kimi-cli': '#1783FF', 'langchain': '#1C8C74', 'litellm': '#2EA8E0', 'llamaindex': '#B45CF0', 'mastra': '#17A34A',
  'open-webui': '#3A86FF', 'openai-agents': '#10A37F', 'openclaw': '#E5383B', 'opencode': '#F2762E', 'openhands': '#E5A900',
  'pi': '#8250DF', 'pydantic-ai': '#E520E9', 'raycast': '#FF6363', 'roo-code': '#E8590C', 'typingmind': '#2563EB',
  'vercel-ai-sdk': '#0070F3', 'warp': '#01A4FF', 'windsurf': '#09B6A2', 'zed': '#084CCF', 'lobechat': '#F5588E',
  'obsidian-copilot': '#7C3AED',
}
const kept = ['anythingllm', 'chatbox', 'dify', 'google-adk', 'gptme', 'librechat', 'msty', 'n8n', 'qwen-code', 'semantic-kernel', 'smolagents', 'trae']
mkdirSync(dst, { recursive: true })
for (const name of [...Object.keys(colors), ...kept]) {
  let svg = readFileSync(join(src, name + '.svg'), 'utf8')
  const c = colors[name]
  if (c) {
    svg = svg.replaceAll('currentColor', c).replace(/#0{6}\b|#000\b|"black"|#2D2D2F|#33333B/gi, (m) => (m.startsWith('"') ? `"${c}"` : c))
    const root = svg.match(/<svg[^>]*>/)[0]
    if (!/\sfill=/.test(root)) svg = svg.replace(root, root.replace('<svg', `<svg fill="${c}"`))
  }
  if (name === 'chatbox') svg = svg.replaceAll('white', '#2F80ED')
  if (name === 'lobechat') svg = svg.replaceAll('#C8C8C8', '#FFC2D8').replaceAll('#838383', '#F5588E').replaceAll('#4F4F4F', '#6B2A4A')
  writeFileSync(join(dst, name + '.svg'), svg)
}
