// Builds the square harness logos: the real glyph and the real brand colours, on the background each brand uses.
// Usage: node scripts/logo-tiles.mjs <@lobehub/icons-static-svg icons dir> <dir with the other originals> <target dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const [lobe, own, dst] = process.argv.slice(2)
// kind: [background, glyph colour or null to keep the original, size of the glyph, source]
const W = '#ffffff', K = '#000000'
const tiles = {
  'claude-code': [W, null, 0.72, 'claudecode-color'], codex: [W, null, 1, 'codex-color'], opencode: [K, W, 0.6, 'opencode'], 'hermes-agent': [W, K, 0.78, 'hermesagent'],
  cursor: [K, W, 0.62, 'cursor'], goose: [W, K, 0.68, 'goose'], cline: ['#18181B', W, 0.64, 'cline'], 'roo-code': [K, W, 0.72, 'roocode'], 'kilo-code': ['#F8F676', '#1A1A18', 0.72, 'kilocode'],
  windsurf: ['#0B100F', W, 0.66, 'windsurf'], zed: ['#084CCF', W, 0.58], continue: ['#F3F3F3', null, 1], crush: ['#6B50FF', '#FF60FF', 0.62], 'qwen-code': [W, null, 0.7, 'qwen-color'],
  'kimi-cli': [K, null, 0.58, 'kimi-color'], openhands: [W, null, 0.76, 'openhands-color'], openclaw: [W, null, 0.74, 'openclaw-color'], aider: ['#101010', '#14B014', 0.78], pi: [K, W, 0.6, 'pi'],
  gptme: [W, null, 0.74], warp: ['#01A4FF', W, 0.62], trae: ['#32F08C', K, 0.62, 'trae'], 'jetbrains-ai': [K, W, 0.6],
  agno: ['#FF4017', W, 0.6], anythingllm: ['#1B1B1E', null, 1.1], autogen: ['#2D2D2F', null, 0.86], boltai: [W, '#F5A623', 0.62], chatbox: ['#2F80ED', null, 0.94], 'cherry-studio': [W, null, 0.74, 'cherrystudio-color'],
  crewai: [W, null, 0.7, 'crewai-color'], dify: [W, null, 0.7, 'dify-color'], dspy: [W, null, 0.7], flowise: [W, null, 1], 'google-adk': [W, null, 0.7], haystack: [W, '#0EAF9C', 1], jan: [W, null, 0.7],
  langchain: ['#7FC8FF', K, 0.7, 'langchain'], librechat: [W, null, 0.74], litellm: [W, null, 1], llamaindex: [W, null, 0.7, 'llamaindex-color'], lobechat: [W, null, 0.8, 'lobehub-color'],
  mastra: [K, W, 0.68, 'mastra'], msty: [W, null, 0.72], n8n: [W, null, 0.76, 'n8n-color'], 'obsidian-copilot': [W, null, 0.7, 'obsidian-color'], 'open-webui': [W, K, 0.7, 'openwebui'],
  'openai-agents': [K, W, 0.64, 'openai'], 'pydantic-ai': [W, null, 0.72, 'pydanticai-color'], raycast: [W, '#FF6363', 0.66], 'semantic-kernel': [W, null, 0.7], smolagents: [W, null, 0.76],
  typingmind: [W, null, 1], 'vercel-ai-sdk': [K, W, 0.56, 'vercel']
}
mkdirSync(dst, { recursive: true })
for (const [kind, [background, color, size, from]] of Object.entries(tiles)) {
  let svg = readFileSync(from ? join(lobe, from + '.svg') : join(own, kind + '.svg'), 'utf8').replace(/<\?xml[^>]*>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<title>[^<]*<\/title>/g, '')
  const root = svg.match(/<svg[^>]*>/)[0], attr = (n) => root.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1]
  const box = attr('viewBox') ?? `0 0 ${parseFloat(attr('width'))} ${parseFloat(attr('height'))}`
  let inner = svg.slice(svg.indexOf(root) + root.length, svg.lastIndexOf('</svg>'))
  const paint = color ?? K
  if (color) inner = inner.replace(/(fill|stroke)="(?!none)[^"]*"/g, `$1="${color}"`).replace(/(fill|stroke):\s*(?!none)[^;"}]+/g, `$1:${color}`)
  if (kind === 'kimi-cli') inner = inner.replaceAll('currentColor', W)
  const side = 64 * size, at = (64 - side) / 2, rule = attr('fill-rule')
  writeFileSync(join(dst, kind + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><rect width="64" height="64" fill="${background}"/><svg x="${at}" y="${at}" width="${side}" height="${side}" viewBox="${box}" fill="${attr('fill') === 'none' ? 'none' : paint}" color="${paint}"${rule ? ` fill-rule="${rule}"` : ''}>${inner}</svg></svg>\n`)
}
