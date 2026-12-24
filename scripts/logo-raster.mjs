// Turns the harness logos into small pictures. The app shows dozens of them at once, and drawing vectors on every frame made windows stutter.
// Usage: node scripts/logo-raster.mjs (needs `npm install`, it draws with the Electron that is already here)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import electron from 'electron'
const dir = 'src/renderer/src/assets/harness', SIDE = 144
const app = await _electron.launch({ executablePath: electron, args: ['scripts/blank.cjs'] })
const page = await app.firstWindow()
for (const f of readdirSync(dir).filter((x) => x.endsWith('.svg'))) {
  const svg = readFileSync(join(dir, f), 'utf8').replace('<svg ', `<svg width="${SIDE}" height="${SIDE}" `)
  const url = await page.evaluate(async ([svg, side]) => {
    const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await i.decode()
    const c = document.createElement('canvas'); c.width = c.height = side
    c.getContext('2d').drawImage(i, 0, 0, side, side)
    return c.toDataURL('image/webp', 0.92)
  }, [svg, SIDE])
  writeFileSync(join(dir, f.replace('.svg', '.webp')), Buffer.from(url.split(',')[1], 'base64'))
}
// The app icon comes from the same place.
const png = await page.evaluate(async (svg) => { const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1024; c.getContext('2d').drawImage(i, 0, 0, 1024, 1024); return c.toDataURL('image/png') }, readFileSync('build/icon.svg', 'utf8').replace('<svg ', '<svg width="1024" height="1024" '))
writeFileSync('build/icon.png', Buffer.from(png.split(',')[1], 'base64'))
await app.close()
