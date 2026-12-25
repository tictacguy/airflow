// Draws the window that opens with the dmg, at both densities.
// Usage: node scripts/dmg-background.mjs (needs `npm install`, it draws with the Electron that is already here)
import { readFileSync, writeFileSync } from 'node:fs'
import { _electron } from 'playwright-core'
import electron from 'electron'
const W = 660, H = 440
const cloud = (x, y, s, o = 1) => `<path transform="translate(${x} ${y}) scale(${s})" opacity="${o}" fill="#fff" d="M30 72C15 72 6 63 6 51c0-11 8-19 19-20C28 17 40 8 55 8c16 0 28 10 31 24 13 0 23 8 23 20s-10 20-24 20Z"/>`
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><style>@font-face{font-family:I;font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync('site/inter.woff2').toString('base64')})}</style>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd9bd"/><stop offset=".55" stop-color="#ffeadb"/><stop offset="1" stop-color="#fff6ef"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
${cloud(28, 22, .75, .75)}${cloud(546, 44, .62, .7)}${cloud(498, 8, .36, .55)}
${cloud(-60, 318, 1.7)}${cloud(84, 352, 1.5)}${cloud(230, 338, 1.8)}${cloud(392, 356, 1.4)}${cloud(500, 316, 1.8)}
<text x="${W / 2}" y="78" text-anchor="middle" font-family="I" font-weight="700" font-size="25" letter-spacing="-.5" fill="#1f1f1f">Drag Airflow into Applications</text>
<g fill="none" stroke="#e85d10" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"><path d="M254 214c26-34 50-34 66-10s-6 42-18 28 6-42 34-42 42 10 62 24"/><path d="M399 194v21h-21"/></g>
</svg>`
const app = await _electron.launch({ executablePath: electron, args: ['scripts/blank.cjs'] })
const page = await app.firstWindow()
for (const k of [1, 2]) {
  const url = await page.evaluate(async ([svg, w, h]) => {
    const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await i.decode()
    // The font inside the picture needs a moment after the first drawing.
    const c = document.createElement('canvas'); c.width = w; c.height = h
    for (let n = 0; n < 3; n++) { c.getContext('2d').clearRect(0, 0, w, h); c.getContext('2d').drawImage(i, 0, 0, w, h); await new Promise((r) => setTimeout(r, 150)) }
    return c.toDataURL('image/png')
  }, [svg, W * k, H * k])
  writeFileSync(`build/background${k > 1 ? '@2x' : ''}.png`, Buffer.from(url.split(',')[1], 'base64'))
}
await app.close()
