#!/usr/bin/env node
/*
 * A crowded dock, fitted in a real browser (desk#274). The unit tests fit the dock against costs written into
 * test/dockLayout.ts; this fits it against the real stylesheet: the shell's test page (test/pages/shell) at 1280×800,
 * at 100% and 150% text, its dock on the left and along the bottom, with more windows than fit. Every button must
 * stand inside the dock, the dock inside its panel, and none of it under the switcher or the Workspaces button.
 *
 *   npm run check:dock-fit   # CHROME=/path/to/chrome to use another browser
 */
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../test/pages/shell', import.meta.url))
const chrome =
  process.env.CHROME ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')

const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls?.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
const failures = []

try {
  for (const scale of [1, 1.5])
    for (const side of ['left', 'bottom'])
      for (const [current, crowd] of [['garage', 14], ['garage', 40], ['notes', 14]]) {
        const name = `${scale * 100}% text, ${side}, ${current} with ${crowd} more`
        const page = await browser.newPage()
        page.on('pageerror', e => failures.push(`${name}: page error ${e.message}`))
        await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
        // The text size as a person chooses it in Appearance, so the desk wears it as it mounts, before the first fit.
        // A size put on the root by hand is taken off again as the desk mounts with none chosen.
        await page.evaluateOnNewDocument(s => {
          if (s === 1) localStorage.removeItem('desk.textScale')
          else localStorage.setItem('desk.textScale', String(s))
        }, scale)
        await page.goto(`${url}?together=1&count=4&current=${current}&dock=${side}&many=${crowd}`, { waitUntil: 'networkidle0' })
        await page.waitForSelector('.desk-dock')
        await new Promise(resolve => setTimeout(resolve, 300))
        // The size the rows below were fitted at, from the page: a row that ran at another proves nothing.
        const worn = await page.evaluate(() => {
          const value = getComputedStyle(document.documentElement).getPropertyValue('--desk-text-scale').trim()
          return value === '' ? 1 : Number(value)
        })
        if (worn !== scale) {
          console.log(`FAIL ${name}: the page wore text at ${worn}, not ${scale}`)
          failures.push(`${name}: the page wore text at ${worn}, not ${scale}`)
          await page.close()
          continue
        }
        const found = await page.evaluate(() => {
          // Half a px either way: dockFit.ts lets a dock come out that much over its room, to forgive rounding.
          const slack = 1
          const inside = (a, b) => a.left >= b.left - slack && a.top >= b.top - slack && a.right <= b.right + slack && a.bottom <= b.bottom + slack
          const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
          const dock = document.querySelector('.desk-dock')
          const panel = dock.parentElement.getBoundingClientRect()
          const box = dock.getBoundingClientRect()
          const buttons = [...dock.querySelectorAll(':scope > .desk-dock-item, :scope > .desk-dock-slot > .desk-dock-item')]
          const switcher = [...document.querySelectorAll('.desk-shell-bar, .desk-shell-workspaces, .desk-menubar')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0)
          const wrong = []
          if (!inside(box, panel)) wrong.push(`the dock (${Math.round(box.top)}–${Math.round(box.bottom)}) runs past its panel (${Math.round(panel.top)}–${Math.round(panel.bottom)})`)
          for (const b of buttons) {
            const r = b.getBoundingClientRect()
            const label = b.getAttribute('aria-label')
            if (!inside(r, box)) wrong.push(`${label} stands outside the dock`)
            if (!inside(r, panel)) wrong.push(`${label} stands outside the panel`)
            if (switcher.some(s => meets(r, s))) wrong.push(`${label} is under the switcher`)
          }
          if (switcher.length === 0) wrong.push('no switcher drawn to stay clear of')
          if (switcher.some(s => meets(box, s))) wrong.push('the dock is under the switcher')
          const more = dock.querySelector(':scope > .desk-dock-slot > [data-more]')
          return { wrong, buttons: buttons.length, more: more?.getAttribute('aria-label') ?? null }
        })
        if (!found.more) found.wrong.push('nothing folded into More')
        console.log(`${found.wrong.length ? 'FAIL' : 'ok  '} ${name} (text scale ${worn}): ${found.buttons} buttons, ${found.more ?? 'no More'}`)
        failures.push(...found.wrong.map(w => `${name}: ${w}`))
        await page.close()
      }
} finally {
  await browser.close()
  await server.close()
}

if (failures.length) {
  console.log(failures.join('\n'))
  process.exit(1)
}
console.log('A crowded dock fits its panel, clear of the switcher, in a real browser.')
