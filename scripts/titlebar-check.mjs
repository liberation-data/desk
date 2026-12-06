#!/usr/bin/env node
/*
 * A narrow title bar, measured in a real browser: jsdom does no layout. In every look, at widths from the
 * least a window may be to a wide one, with and without each of the note, the count, the actions and the
 * (i): the controls stay on the bar, nothing runs past its end, every bar reaches its end (unless what ends it
 * is centred), the (i) keeps to More, a GNOME heading never runs under either end of the bar, GNOME's end is
 * spaced evenly, nothing spills above or below it at 150% text, and folding never trips the browser's
 * ResizeObserver loop error.
 *
 *   npm run check:titlebar    # CHROME=/path/to/chrome to use another browser
 */
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const chrome =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')
const server = await createServer({ root: 'examples/titlebar', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))
await page.evaluateOnNewDocument(() => {
  window.loopErrors = 0
  addEventListener('error', event => String(event.message).includes('ResizeObserver') && window.loopErrors++)
})
await page.setViewport({ width: 1000, height: 400 })

const parts = ['note', 'count', 'actions', 'info']
const failures = []
let checked = 0
// Every combination at every width at the usual text size, and every combination at two widths at the largest.
const runs = [...[240, 300, 400, 520, 640, 900].map(width => [width, 1]), [300, 1.5], [900, 1.5]]
for (const look of ['mac', 'gnome', 'windows']) {
  for (const [width, scale] of runs) {
    for (let mask = 0; mask < 1 << parts.length; mask++) {
      const query = `${parts.map((part, i) => `${part}=${(mask >> i) & 1}`).join('&')}&scale=${scale}`
      await page.goto(`${url}?look=${look}&w=${width}&${query}`, { waitUntil: 'networkidle0' })
      await page.waitForSelector('.desk-titlebar')
      // A resize is checked at the next frame: let it.
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      const problems = await page.evaluate(() => {
        const bar = document.querySelector('.desk-titlebar')
        const box = selector => bar.querySelector(selector)?.getBoundingClientRect()
        const edge = bar.getBoundingClientRect()
        const found = []
        const controls = box('.desk-controls')
        if (controls.left < edge.left - 0.5 || controls.right > edge.right + 0.5) found.push(`controls at ${controls.left}–${controls.right} on a bar at ${edge.left}–${edge.right}`)
        if (bar.scrollWidth > bar.clientWidth) found.push(`runs ${bar.scrollWidth - bar.clientWidth}px past the bar`)
        // Whatever ends the bar reaches its end: the controls in the Windows look, More or the actions in the others.
        // Only what the look centres may stop short: a title with nothing after it, or a count held in the middle.
        const last = bar.lastElementChild
        const short = edge.right - parseFloat(getComputedStyle(bar).paddingRight) - last.getBoundingClientRect().right
        const centred = last.matches('.desk-title') || getComputedStyle(last).position === 'absolute'
        if (!centred && short > 0.5) found.push(`ends ${short}px short of the bar's end`)
        // The spare room is before More, as it was before the actions: the (i) after it keeps to it.
        const afterMore = bar.querySelector('.desk-popover-anchor:has(> .desk-window-more) + .desk-popover-anchor:has(> .desk-window-info)')
        const space = parseFloat(getComputedStyle(bar).getPropertyValue('--desk-space-2'))
        if (afterMore && parseFloat(getComputedStyle(afterMore).marginLeft) > space + 0.5) found.push('the (i) takes the spare room after More')
        for (const item of bar.querySelectorAll('.desk-title, .desk-window-note, .desk-controls')) {
          const b = item.getBoundingClientRect()
          if (b.height > 0 && (b.top < edge.top - 0.5 || b.bottom > edge.bottom + 0.5)) found.push(`.${item.classList[0]} spills above or below the bar`)
        }
        const heading = box('.desk-titlebar-heading')
        if (heading && heading.width > 0) {
          for (const item of bar.querySelectorAll('.desk-window-info, .desk-window-back, .desk-window-progress, .desk-window-actions, .desk-window-more, .desk-controls')) {
            const b = item.getBoundingClientRect()
            if (b.width > 1 && heading.left < b.right - 0.5 && b.left < heading.right - 0.5) found.push(`heading under .${item.classList[0]}`)
          }
        }
        // GNOME's end is spaced by its gap alone, whether the actions stand there or More does.
        const end = [...bar.querySelectorAll('.desk-titlebar-end > *')].map(item => item.getBoundingClientRect()).filter(b => b.width > 1)
        for (let i = 1; i < end.length; i++) {
          const gap = end[i].left - end[i - 1].right
          if (Math.abs(gap - parseFloat(getComputedStyle(bar.querySelector('.desk-titlebar-end')).columnGap)) > 0.5) found.push(`a gap of ${gap}px at the end of the bar`)
        }
        if (window.loopErrors) found.push('ResizeObserver loop error')
        return found
      })
      checked++
      if (problems.length) failures.push(`${look} ${width}px ${query}: ${problems.join('; ')}`)
    }
  }
}

await browser.close()
await server.close()
for (const failure of failures) console.log(failure)
console.log(`${checked - failures.length} of ${checked} title bars keep to the bar.`)
process.exit(failures.length ? 1 : 0)
