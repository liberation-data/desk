#!/usr/bin/env node
/*
 * A host's menu bar crowded by its front app, measured in a real browser: jsdom does no layout. Fifty app
 * menus with 1000-character titles, in every look, at a wide and a narrow window and at 150% text: the host's
 * menus, the rule, the search and every status menu stay whole inside the bar, the app's titles keep to their
 * room and to their cap, and an app's menu opened there is drawn whole, over the rest of the page, under its
 * title, even one the keyboard scrolled in from past the room. Then a front app, not the primary, with fifty
 * status menus with 1000-character titles: three of them show, each capped, and give way, so the primary's
 * status menus, the host's menus, the rule and the search all stay whole inside the bar.
 *
 *   npm run check:menubar    # CHROME=/path/to/chrome to use another browser
 */
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const chrome =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')
const server = await createServer({ root: 'test/pages/shell', configFile: 'test/pages/shell/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
let checked = 0
/** The test page's bar, crowded as `query` says, at `width` and the text at `scale`, laid out. */
const load = async (query, width, scale) => {
  await page.setViewport({ width, height: 500 })
  await page.goto(`${url}?menubar=1&search=1&${query}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-shell-menubar')
  if (scale !== 1) await page.evaluate(s => document.documentElement.style.setProperty('--desk-text-scale', String(s)), scale)
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
}
for (const look of ['mac', 'gnome', 'windows']) {
  for (const [width, scale] of [[1400, 1], [800, 1], [800, 1.5]]) {
    await load(`crowd=1&look=${look}`, width, scale)
    const problems = await page.evaluate(() => {
      const bar = document.querySelector('.desk-shell-menubar')
      const edge = bar.getBoundingClientRect()
      const found = []
      const region = bar.querySelector('.desk-menubar-yield').getBoundingClientRect()
      const keep = [
        ...[...bar.querySelectorAll(':scope > .desk-menubar-slot > .desk-menubar-title')].map(el => [el.getAttribute('aria-label') ?? el.textContent, el]),
        ['the rule', bar.querySelector('.desk-menubar-rule')],
        ['the search', bar.querySelector('.desk-menubar-search')],
      ]
      if (keep.filter(([, el]) => el?.matches('[data-align="end"] > *')).length < 2) found.push('fewer than two status menus')
      for (const [name, el] of keep) {
        if (!el) {
          found.push(`no ${name}`)
          continue
        }
        const box = el.getBoundingClientRect()
        if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5 || box.width < 1) found.push(`${name} at ${box.left}–${box.right} on a bar at ${edge.left}–${edge.right}`)
        if (el.scrollWidth > el.clientWidth + 1) found.push(`${name} cut short`)
        // Nothing of the app's drawn over it.
        const placed = !el.matches('.desk-menubar-rule, .desk-menubar-search') && el.closest('[data-align="end"]')
        if ((placed || el.matches('.desk-menubar-search')) && region.right > box.left + 0.5) found.push(`the app's menus run under ${name}`)
      }
      if (bar.scrollWidth > bar.clientWidth) found.push(`runs ${bar.scrollWidth - bar.clientWidth}px past the bar`)
      const first = bar.querySelector('.desk-menubar-yield .desk-menubar-title')
      const em = parseFloat(getComputedStyle(first).fontSize)
      const text = first.querySelector('.desk-menubar-text').getBoundingClientRect().width
      if (text > 12 * em + 0.5) found.push(`an app's title ${text}px wide, over 12em (${12 * em}px)`)
      if (first.title.length !== 1000) found.push(`an app's tooltip ${first.title.length} characters, not its whole title`)
      return found
    })
    // An app's menu opens whole, over the page: not cut by the row its title is in.
    await page.click('.desk-menubar-yield .desk-menubar-title')
    const menu = await page.evaluate(() => {
      const box = document.querySelector('.desk-menubar-yield .desk-menu')?.getBoundingClientRect()
      if (!box) return 'no menu'
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height - 4)
      return hit?.closest('.desk-menu') ? null : `the menu's foot shows ${hit?.className}`
    })
    if (menu) problems.push(menu)
    // The keyboard reaches titles past the room, scrolling them in, and each menu hangs under its own title.
    await page.keyboard.press('Escape')
    // The pointer out of the bar, or the titles scrolling under it would open the one it rests on.
    await page.mouse.move(width / 2, 400)
    await page.focus('.desk-menubar-yield .desk-menubar-title')
    await page.keyboard.press('ArrowDown')
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowRight')
      await page.evaluate(() => new Promise(done => requestAnimationFrame(done)))
    }
    const under = await page.evaluate(() => {
      const title = document.querySelector('.desk-menubar-yield [aria-expanded="true"]')
      const menu = title?.parentElement.querySelector('.desk-menu')
      if (!menu) return 'no menu after the keyboard moved along'
      const [t, m, r] = [title, menu, title.closest('.desk-menubar-yield')].map(el => el.getBoundingClientRect())
      if (!title.textContent.startsWith('Menu 9 ')) return `the keyboard reached ${title.textContent.slice(0, 8)}, not Menu 9`
      // As much of it as the row has room for.
      if (Math.min(t.right, r.right) - Math.max(t.left, r.left) < Math.min(t.width, r.width) - 1) return `the open title at ${t.left}–${t.right}, outside its row at ${r.left}–${r.right}`
      return Math.abs(m.left - t.left) > 1 ? `its menu at ${m.left}, its title at ${t.left}` : null
    })
    if (under) problems.push(under)
    checked++
    for (const problem of problems) failures.push(`${look} ${width}px ${scale * 100}%: ${problem}`)
  }
}

for (const look of ['mac', 'gnome', 'windows']) {
  for (const [width, scale] of [[1400, 1], [800, 1], [800, 1.5]]) {
    await load(`crowd=status&current=garage&look=${look}`, width, scale)
    const problems = await page.evaluate(() => {
      const bar = document.querySelector('.desk-shell-menubar')
      const edge = bar.getBoundingClientRect()
      const found = []
      const giving = [...bar.querySelectorAll('.desk-menubar-slot[data-yield] > .desk-menubar-title')]
      if (giving.length !== 3) found.push(`${giving.length} of the front app's status menus shown, not 3`)
      const primary = [...bar.querySelectorAll('.desk-menubar-slot[data-align="end"]:not([data-yield]) > .desk-menubar-title')]
      if (primary.length !== 2 || !primary.every(el => el.getAttribute('aria-label')?.startsWith('Notes: '))) found.push(`the primary's status menus: ${primary.map(el => el.getAttribute('aria-label'))}`)
      const search = bar.querySelector('.desk-menubar-search')
      const keep = [
        ...[...bar.querySelectorAll(':scope > .desk-menubar-slot:not([data-align]) > .desk-menubar-title')].map(el => [el.textContent, el]),
        ['the rule', bar.querySelector('.desk-menubar-rule')],
        ['the search', search],
        ...primary.map(el => [el.getAttribute('aria-label'), el]),
      ]
      for (const [name, el] of keep) {
        if (!el) {
          found.push(`no ${name}`)
          continue
        }
        const box = el.getBoundingClientRect()
        if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5 || box.width < 1) found.push(`${name} at ${box.left}–${box.right} on a bar at ${edge.left}–${edge.right}`)
        if (el.scrollWidth > el.clientWidth + 1) found.push(`${name} cut short`)
      }
      // The front app's give way between the search and the primary's, and run under neither.
      for (const el of giving) {
        const box = el.getBoundingClientRect()
        if (search && box.left < search.getBoundingClientRect().right - 0.5) found.push(`a front app's status menu runs under the search`)
        if (primary[0] && box.right > primary[0].getBoundingClientRect().left + 0.5) found.push(`a front app's status menu runs under the primary's`)
        const em = parseFloat(getComputedStyle(el).fontSize)
        const text = el.querySelector('.desk-menubar-text')?.getBoundingClientRect().width ?? Infinity
        if (text > 12 * em + 0.5) found.push(`a front app's status title ${text}px wide, over 12em (${12 * em}px)`)
        if (!el.title.startsWith('Garage: ')) found.push(`a front app's status tooltip "${el.title.slice(0, 20)}"`)
      }
      if (bar.scrollWidth > bar.clientWidth) found.push(`runs ${bar.scrollWidth - bar.clientWidth}px past the bar`)
      return found
    })
    // A front app's status menu opens whole, under its title.
    await page.click('.desk-menubar-slot[data-yield] > .desk-menubar-title')
    const menu = await page.evaluate(() => {
      const box = document.querySelector('.desk-menubar-slot[data-yield] .desk-menu')?.getBoundingClientRect()
      if (!box) return 'no menu from a front app\'s status menu'
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height - 4)
      return hit?.closest('.desk-menu') ? null : `the status menu's foot shows ${hit?.className}`
    })
    if (menu) problems.push(menu)
    checked++
    for (const problem of problems) failures.push(`${look} ${width}px ${scale * 100}% front status: ${problem}`)
  }
}

await browser.close()
await server.close()
for (const failure of failures) console.log(failure)
console.log(`${checked - new Set(failures.map(f => f.split(':')[0])).size}/${checked} crowded bars fine`)
process.exit(failures.length ? 1 : 0)
