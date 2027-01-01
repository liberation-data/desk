#!/usr/bin/env node
/*
 * A host's menu bar crowded by its front app, measured in a real browser: jsdom does no layout. Fifty app
 * menus with 1000-character titles, in every look, at a wide and a narrow window and at 150% text: the host's
 * menus, the rule, the search and every status menu stay whole inside the bar, the app's titles keep to their
 * room and to their cap, and an app's menu opened there is drawn whole, over the rest of the page, under its
 * title, even one the keyboard scrolled in from past the room. Then a front app, not the primary, with fifty
 * status menus with 1000-character titles: three of them show, each capped, and give way, so the primary's
 * status menus, the host's menus, the rule and the search all stay whole inside the bar, and, given the room,
 * the app's own menus and its short status title show whole: the long status titles give way first. In both,
 * no title is cut mid-letter: each shows whole, ends in an ellipsis that shows, or is hidden whole. Then, left to right
 * and right to left, an open menu hangs from its title's start and stays in the window (desk#605). Last, with a menu
 * open and the page lifted over the apps, the ground stays in the bar's and the dock's room and the apps show
 * through, in every look and in forced colours, and a row's shortcut sits on its label's baseline.
 *
 *   npm run check:menubar    # CHROME=/path/to/chrome to use another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/shell', configFile: 'test/pages/shell/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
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
/*
 * No title in the bar is cut mid-glyph: each shows whole, or ends in an ellipsis of its own that shows whole, or is
 * hidden whole by the row it is in.
 */
const cutTitles = () => {
  const found = []
  for (const title of document.querySelectorAll('.desk-shell-menubar .desk-menubar-title')) {
    const name = (title.getAttribute('aria-label') ?? title.textContent).slice(0, 24)
    const box = title.getBoundingClientRect()
    let [left, right, top, bottom] = [box.left, box.right, box.top, box.bottom]
    for (let el = title.parentElement; el && !el.matches('.desk-shell'); el = el.parentElement) {
      if (getComputedStyle(el).overflowX === 'visible') continue
      const clip = el.getBoundingClientRect()
      ;[left, right, top, bottom] = [Math.max(left, clip.left), Math.min(right, clip.right), Math.max(top, clip.top), Math.min(bottom, clip.bottom)]
    }
    // Hidden whole.
    if (right - left < 0.5 || bottom - top < 0.5) continue
    if (right - left < box.width - 0.5) found.push(`${name} cut at its row's edge, ${(box.width - (right - left)).toFixed(1)}px of it hidden`)
    for (const el of [title, ...title.querySelectorAll('*')]) {
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis') found.push(`${name} cut with no ellipsis`)
    }
  }
  return found
}

for (const look of ['mac', 'gnome', 'windows']) {
  for (const [width, scale] of [[1400, 1], [800, 1], [800, 1.5]]) {
    await load(`crowd=1&look=${look}`, width, scale)
    const cuts = await page.evaluate(cutTitles)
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
    problems.push(...cuts)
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
  for (const [width, scale] of [[1400, 1], [1000, 1], [800, 1], [800, 1.5]]) {
    await load(`crowd=status&current=garage&look=${look}`, width, scale)
    const problems = await page.evaluate(cutTitles)
    // Room for the app's own menus and for its short status title whole, the long ones at their least: none is cut.
    if (width >= 1000) {
      problems.push(...(await page.evaluate(() => {
        const bar = document.querySelector('.desk-shell-menubar')
        return [...bar.querySelectorAll('.desk-menubar-yield .desk-menubar-title, .desk-menubar-slot[data-yield] > .desk-menubar-title')]
          .filter(el => !el.textContent.startsWith('Status '))
          .flatMap(el => [el, ...el.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth).map(() => `${el.textContent} cut short with room for it`))
          .filter((problem, i, all) => all.indexOf(problem) === i)
      })))
    }
    problems.push(...await page.evaluate(() => {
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
    }))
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

/*
 * An open menu hangs from its title's start, the side the line reads from, and so is mirrored where the page reads
 * right to left (desk#605): the first title's menu, a status menu's from its title's end, and one the keyboard scrolled
 * in from past the room. Each stays inside the window. In left to right each sits where it always has.
 */
let mirrored = 0
const mirrorFailures = []
/** The open menu's box and its title's, or null with none open. */
const openBoxes = () => {
  const title = document.querySelector('.desk-shell-menubar [aria-expanded="true"]')
  const menu = title?.parentElement.querySelector('.desk-menu')
  if (!menu) return null
  const [t, m] = [title, menu].map(el => el.getBoundingClientRect())
  return { title: { left: t.left, right: t.right }, menu: { left: m.left, right: m.right }, width: innerWidth }
}
for (const look of ['mac', 'gnome', 'windows']) {
  for (const dir of ['ltr', 'rtl']) {
    const problems = []
    const rtl = dir === 'rtl'
    const judge = (name, boxes, edge) => {
      if (!boxes) return problems.push(`no ${name} menu open`)
      const { title, menu, width } = boxes
      if (menu.left < -0.5 || menu.right > width + 0.5) problems.push(`the ${name} menu at ${menu.left}–${menu.right}, past a window 0–${width}`)
      const side = (edge === 'start') !== rtl ? 'left' : 'right'
      if (Math.abs(menu[side] - title[side]) > 1) problems.push(`the ${name} menu's ${side} edge at ${menu[side]}, its title's at ${title[side]}`)
    }
    await load(`look=${look}&dir=${dir}`, 1200, 1)
    await page.click('.desk-menubar-slot:not([data-align]) > .desk-menubar-title')
    judge('first', await page.evaluate(openBoxes), 'start')
    await page.keyboard.press('Escape')
    // The status menu at the line's far end, at the window's edge.
    await page.click('.desk-menubar-slot[data-align="end"]:nth-last-child(1 of [data-align="end"]) > .desk-menubar-title')
    judge('status', await page.evaluate(openBoxes), 'end')
    await page.keyboard.press('Escape')
    // A title past the room, scrolled in by the keyboard, along the line: Left is its end in right to left.
    await load(`crowd=1&look=${look}&dir=${dir}`, 1200, 1)
    await page.mouse.move(600, 400)
    await page.focus('.desk-menubar-yield .desk-menubar-title')
    await page.keyboard.press('ArrowDown')
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight')
      await page.evaluate(() => new Promise(done => requestAnimationFrame(done)))
    }
    const reached = await page.evaluate(() => document.querySelector('.desk-menubar-yield [aria-expanded="true"]')?.textContent.slice(0, 7))
    if (reached !== 'Menu 9 ') problems.push(`the keyboard reached ${reached}, not Menu 9`)
    judge('scrolled-in', await page.evaluate(openBoxes), 'start')
    await page.keyboard.press('Escape')
    mirrored++
    for (const problem of problems) mirrorFailures.push(`${look} ${dir} placed: ${problem}`)
  }
}
failures.push(...mirrorFailures)

/*
 * The page lifted over the apps' views while a menu is open, as a host lifts its own: the ground stays in the
 * bar's and the dock's room, and the apps show through it, in every look, light and dark, and in forced colours,
 * where the open menu keeps its Canvas.
 */
/** The colour drawn at each point, from a screenshot of the page. */
const pixels = async points => {
  const shot = await page.screenshot({ encoding: 'base64' })
  return page.evaluate(
    async (shot, points) => {
      const img = new Image()
      img.src = `data:image/png;base64,${shot}`
      await img.decode()
      const canvas = new OffscreenCanvas(img.width, img.height)
      const g = canvas.getContext('2d')
      g.drawImage(img, 0, 0)
      const ratio = img.width / innerWidth
      return points.map(([x, y]) => [...g.getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data.slice(0, 3)].join(','))
    },
    shot,
    points,
  )
}
/** Two colours as one, within a screenshot's rounding. */
const near = (a, b) => a.split(',').every((v, i) => Math.abs(v - b.split(',')[i]) <= 2)
let grounds = 0
const groundFailures = []
// Puppeteer's own call refuses forced-colors; Chrome's protocol takes it, and draws with the forced palette.
const cdp = await page.createCDPSession()
for (const forced of [false, true]) {
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: forced ? 'active' : 'none' }] })
  for (const look of ['mac', 'gnome', 'windows']) {
    for (const theme of ['light', 'dark']) {
      await load(`look=${look}&theme=${theme}`, 1000, 1)
      const where = await page.evaluate(() => {
        const shell = document.querySelector('.desk-shell')
        const at = edge => parseFloat(getComputedStyle(shell).getPropertyValue(`--desk-shell-inset-${edge}`))
        const [top, left, right, bottom] = ['top', 'right', 'bottom', 'left'].map(at).map((v, i, a) => [a[0], a[3], a[1], a[2]][i])
        const probe = document.createElement('div')
        probe.style.background = 'var(--desk-ground)'
        shell.append(probe)
        const ground = getComputedStyle(probe).backgroundColor
        probe.remove()
        // The dock's strip with the dock hidden (its room kept), so its shadow doesn't tint the ground there.
        for (const dock of document.querySelectorAll('.desk-dock')) dock.style.visibility = 'hidden'
        let strip = null
        for (let y = innerHeight - 120; y > top && !strip; y -= 4) if (document.elementFromPoint(2, y) === shell) strip = [2, y]
        // Inside the apps' area, away from the menu; the bar, past its titles.
        return { top, left, right, bottom, ground, apps: [innerWidth - right - 20, innerHeight - bottom - 20], strip, bar: [innerWidth * 0.6, top / 2] }
      })
      const problems = []
      if (!(where.top > 0 && where.left > 0 && where.strip)) problems.push(`insets not set on the shell, or no bare strip: ${JSON.stringify(where)}`)
      const [appsBefore, barBefore, stripBefore] = await pixels([where.apps, where.bar, where.strip])
      await page.click('.desk-menubar-slot:not([data-align]) > .desk-menubar-title')
      await page.mouse.move(where.apps[0], where.apps[1])
      const open = await page.evaluate(() => ({
        marked: document.querySelector('.desk-shell').hasAttribute('data-menu-open'),
        menu: (() => {
          const menu = document.querySelector('.desk-shell .desk-menu')
          return menu && getComputedStyle(menu).backgroundColor
        })(),
        canvas: (() => {
          const probe = document.createElement('div')
          probe.style.background = 'Canvas'
          document.body.append(probe)
          const c = getComputedStyle(probe).backgroundColor
          probe.remove()
          return c
        })(),
      }))
      if (!open.marked) problems.push('no data-menu-open with a menu open')
      // A row's shortcut or detail, smaller than its label, sits on the label's baseline.
      const offBaseline = await page.evaluate(() => {
        const baseline = el => {
          const mark = document.createElement('i')
          mark.style.cssText = 'display: inline-block; width: 0; height: 0'
          el.append(mark)
          const y = mark.getBoundingClientRect().bottom
          mark.parentNode.removeChild(mark)
          return y
        }
        return [...document.querySelectorAll('.desk-shell .desk-menu-item')].flatMap(row => {
          const label = row.querySelector('.desk-menu-label')
          return [...row.querySelectorAll('.desk-menu-detail, .desk-menu-shortcut')]
            .map(el => baseline(el) - baseline(label))
            .filter(off => Math.abs(off) > 0.25)
            .map(off => `${row.textContent}: its ${off.toFixed(1)}px off the label's baseline`)
        })
      })
      problems.push(...offBaseline)
      if (!open.menu) problems.push('no menu open')
      else if (forced && open.menu !== open.canvas) problems.push(`the open menu on ${open.menu}, not Canvas (${open.canvas})`)
      const [apps, strip, bar] = await pixels([where.apps, where.strip, where.bar])
      const ground = (await page.evaluate(c => {
        const canvas = new OffscreenCanvas(1, 1)
        const g = canvas.getContext('2d')
        g.fillStyle = c
        g.fillRect(0, 0, 1, 1)
        return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',')
      }, where.ground))
      if (apps !== appsBefore) problems.push(`the apps' area ${apps} with a menu open, ${appsBefore} under no menu`)
      if (!near(strip, ground) || !near(stripBefore, ground)) problems.push(`the dock's strip ${strip} with a menu open, ${stripBefore} under none, not the ground ${ground}`)
      if (bar !== barBefore) problems.push(`the bar ${bar} with a menu open, ${barBefore} under no menu`)
      await page.keyboard.press('Escape')
      grounds++
      for (const problem of problems) groundFailures.push(`${forced ? 'forced ' : ''}${look} ${theme} ground: ${problem}`)
    }
  }
}
await cdp.send('Emulation.setEmulatedMedia', { features: [] })
failures.push(...groundFailures)

await browser.close()
await server.close()
for (const failure of failures) console.log(failure)
console.log(`${checked - new Set(failures.filter(f => !groundFailures.includes(f) && !mirrorFailures.includes(f)).map(f => f.split(':')[0])).size}/${checked} crowded bars fine`)
console.log(`${mirrored - new Set(mirrorFailures.map(f => f.split(':')[0])).size}/${mirrored} bars' menus placed from the line's start, inside the window`)
console.log(`${grounds - new Set(groundFailures.map(f => f.split(':')[0])).size}/${grounds} grounds clear over the apps with a menu open`)
process.exit(failures.length ? 1 : 0)
