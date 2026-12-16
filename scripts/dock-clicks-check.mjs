#!/usr/bin/env node
/*
 * Every press and release on a dock icon is one click on what was pressed, in a real browser (desk#297). The shell's
 * test page (test/pages/shell) with one dock for every workspace, on the left as a host draws it. A matrix, each case
 * counting what the dock asked for (a switch, or one of the front workspace's items) and asserting exactly one, on the
 * right icon, or none where none is right:
 *
 *   1. the dock changing under a held press: a switch landing, the overview opening or closing, items coming or going,
 *      a workspace starting;
 *   2. click timing: double and triple clicks, a tap-to-click, a press moved under and over the drag threshold;
 *   3. input types: mouse, touch and pen; a release the browser makes no click of; a click with no press before it;
 *   4. scaling: every icon edge, 1 and 0.5 px inside and outside, at 1, 1.25, 1.5, 1.75 and 2 device pixels per px,
 *      with the hover magnification growing the icon between press and release, and with it off;
 *   5. other ways in: Enter and Space, a right-click, a long press, the Workspaces folder.
 *
 *   npm run check:dock-clicks   # CHROME=/path/to/chrome to use another browser; ONLY=<text> runs the cases named so
 */
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../test/pages/shell', import.meta.url))
const chrome =
  process.env.CHROME ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')
const only = process.env.ONLY

const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls?.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
const failures = []
const results = []
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
// The shell's slide (SLIDE_MS, 350 ms) and then some: a switch has landed.
const LANDED = 700

/** Each part's name, in order, with its cases' results under it, for the summary. */
let part = ''

/**
 * A page of the shell, Notes in front with two windows of its own under its icon and the other workspaces' icons after
 * them. `asked` collects what the dock asked for: a workspace's id for a switch, `dock:<id>` for a front item.
 */
async function open(name, { query = '', dpr = 1, magnify = true, page: reuse } = {}) {
  const page = reuse ?? (await browser.newPage())
  const asked = []
  page.removeAllListeners('console')
  page.removeAllListeners('pageerror')
  page.on('console', m => {
    const [what, a, b, c] = m.text().split(' ')
    if (what === 'switch') asked.push(a)
    if (what === 'command' && b === 'dock') asked.push(`dock:${c}`)
  })
  page.on('pageerror', e => failures.push(`${name}: page error ${e.message}`))
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: dpr })
  // A case's own query over these.
  const params = new URLSearchParams('together=1&count=4&current=notes&many=2&switcher=0&button=dots')
  for (const [key, value] of new URLSearchParams(query)) params.set(key, value)
  await page.goto(`${url}?${params}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-dock')
  if (!magnify)
    await page.addStyleTag({ content: '.desk-dock .desk-dock-item:hover:not(:disabled) { transform: none !important; margin: 0 !important; }' })
  // The pointer starts off the dock, as a person's comes to it.
  await page.mouse.move(900, 450)
  await pause(300)
  return { page, asked }
}

/** Where a dock icon is drawn now. */
const icon = (page, label) =>
  page.evaluate(label => {
    const box = document.querySelector(`.desk-dock .desk-dock-item[aria-label="${label}"]`)?.getBoundingClientRect()
    return box && { x: box.x, y: box.y, width: box.width, height: box.height }
  }, label)

const middle = box => [box.x + box.width / 2, box.y + box.height / 2]

async function click(page, x, y, { hold = 60 } = {}) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await pause(hold)
  await page.mouse.up()
}

/** A CDP session for input a page's mouse cannot give: a finger, a pen. */
const sessions = new WeakMap()
async function cdp(page) {
  if (!sessions.has(page)) sessions.set(page, await page.createCDPSession())
  return sessions.get(page)
}

async function touch(page, x, y, { hold = 60, during } = {}) {
  const session = await cdp(page)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
  await (during ? during() : pause(hold))
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function pen(page, x, y, { hold = 60, during } = {}) {
  const session = await cdp(page)
  const at = { x, y, pointerType: 'pen' }
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1, clickCount: 1, force: 0.5 })
  await (during ? during() : pause(hold))
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount: 1 })
}

function expect(name, asked, wanted, extra = '') {
  const ok = asked.length === wanted.length && asked.every((id, i) => id === wanted[i])
  const got = asked.length ? asked.join(', ') : 'nothing'
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: asked for ${got}${extra}`)
  results.push({ part, name, ok, got })
  if (!ok) failures.push(`${name}: asked for [${asked.join(', ')}], not [${wanted.join(', ')}]`)
}

function check(name, ok, said) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${said}`)
  results.push({ part, name, ok, got: said })
  if (!ok) failures.push(`${name}: ${said}`)
}

/** Runs a case unless ONLY names others; a fresh page, closed after. */
async function test(name, options, body) {
  if (only && !name.includes(only) && !part.includes(only)) return
  const { page, asked } = await open(name, options)
  try {
    await body(page, asked, name)
  } catch (e) {
    check(name, false, `threw ${e.message}`)
  } finally {
    await page.close()
  }
}

/** Fails a case that proves nothing: the dock was to move the icon under the held press, and did not. */
async function mustHaveMoved(page, name, label, before) {
  const after = await icon(page, label)
  if (after && Math.abs(after.y - before.y) < 2) failures.push(`${name}: ${label} did not move under the press; the case proves nothing`)
}

/** Presses [label]'s middle, does [during] while it is held, and lets go where the pointer still is. */
async function holdWhile(page, label, during, { name, moves = true } = {}) {
  const box = await icon(page, label)
  if (!box) {
    const labels = await page.evaluate(() => [...document.querySelectorAll('.desk-dock .desk-dock-item')].map(b => b.getAttribute('aria-label')))
    throw new Error(`no ${label} in the dock, which holds ${labels.join(', ')}`)
  }
  await page.mouse.move(...middle(box))
  await page.mouse.down()
  await during()
  if (moves) await mustHaveMoved(page, name, label, box)
  await page.mouse.up()
  await pause(100)
}

/** The overview's key on Linux, where the checks run: Super+Ctrl+↑, as GNOME's (keys.ts, `switchKeys`). */
async function showOverview(page) {
  await page.keyboard.down('Meta')
  await page.keyboard.down('Control')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.up('Control')
  await page.keyboard.up('Meta')
}

/** Suppresses every click the browser makes of a press and release, as WebKitGTK and Electron sometimes give none. */
const dropClicks = page =>
  page.evaluate(() => addEventListener('click', event => event.isTrusted && event.detail > 0 && event.stopImmediatePropagation(), true))

try {
  part = '1. The dock changes under a held press'

  await test('Music, held as the switch to Mail lands', {}, async (page, asked, name) => {
    // Mail's slide ends during the press: Notes' items leave the dock and Mail's come under its icon, so Music moves.
    const mail = await icon(page, 'Mail')
    await click(page, ...middle(mail), { hold: 30 })
    await holdWhile(page, 'Music', () => pause(LANDED), { name })
    expect(name, asked, ['mail', 'music'])
  })

  await test('Music, held as the switch to Garage lands, let go over the icon that came under it', {}, async (page, asked, name) => {
    // Garage's items (three added to its own) come in above Music in place of Notes', and outnumber them: Music moves
    // down, and the release falls on whatever came under the pointer, which was not pressed and asks nothing.
    await page.evaluate(() => window.shellPage.add('garage', 3))
    await pause(100)
    const garage = await icon(page, 'Garage')
    const music = await icon(page, 'Music')
    await click(page, ...middle(garage), { hold: 30 })
    await page.mouse.move(...middle(music))
    await page.mouse.down()
    await pause(LANDED)
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.desk-dock-item')?.getAttribute('aria-label'), middle(music))
    await mustHaveMoved(page, name, 'Music', music)
    await page.mouse.up()
    await pause(100)
    expect(name, asked, ['garage', 'music'], `; let go over ${under ?? 'no item'}`)
  })

  await test('Music, held as the overview opens', {}, async (page, asked, name) => {
    await holdWhile(
      page,
      'Music',
      async () => {
        await showOverview(page)
        await pause(LANDED)
        const showing = await page.evaluate(() => Boolean(document.querySelector('.desk-overview')))
        if (!showing) failures.push(`${name}: the overview did not open; the case proves nothing`)
      },
      { name, moves: false },
    )
    expect(name, asked, ['music'])
  })

  await test('Music, held as the overview closes', {}, async (page, asked, name) => {
    await showOverview(page)
    await pause(LANDED)
    const showing = await page.evaluate(() => Boolean(document.querySelector('.desk-overview')))
    if (!showing) failures.push(`${name}: the overview did not open; the case proves nothing`)
    await holdWhile(
      page,
      'Music',
      async () => {
        // The key again, as a person closes it: the focus is on the pressed icon, so Escape is the dock's, not the overview's.
        await showOverview(page)
        await pause(LANDED)
      },
      { name, moves: false },
    )
    const still = await page.evaluate(() => Boolean(document.querySelector('.desk-overview')))
    if (still) failures.push(`${name}: the overview did not close; the case proves nothing`)
    expect(name, asked, ['music'])
  })

  await test('Music, held as three items arrive above it', {}, async (page, asked, name) => {
    await holdWhile(page, 'Music', async () => {
      await page.evaluate(() => window.shellPage.add('notes', 3))
      await pause(200)
    }, { name })
    expect(name, asked, ['music'])
  })

  await test('Music, held as two items above it go', {}, async (page, asked, name) => {
    await holdWhile(page, 'Music', async () => {
      await page.evaluate(() => window.shellPage.remove('notes', 2))
      await pause(200)
    }, { name })
    expect(name, asked, ['music'])
  })

  await test('Maps, held as Photos below it starts and its items arrive', { query: '&count=6&current=photos' }, async (page, asked, name) => {
    await holdWhile(page, 'Maps', async () => {
      await page.evaluate(() => window.shellPage.start('photos', 3))
      await pause(200)
    }, { name, moves: false })
    expect(name, asked, ['maps'])
  })

  await test('Photos, held as Maps above it starts and its items arrive', { query: '&count=6&current=maps' }, async (page, asked, name) => {
    await holdWhile(page, 'Photos', async () => {
      await page.evaluate(() => window.shellPage.start('maps', 3))
      await pause(200)
    }, { name })
    expect(name, asked, ['photos'])
  })

  await test('Note 2, held as it goes from the dock', {}, async (page, asked, name) => {
    // The pressed item is gone at the release: nothing is chosen, and not what came under the pointer.
    await holdWhile(page, 'Note 2', async () => {
      await page.evaluate(() => window.shellPage.remove('notes', 4))
      await pause(200)
    }, { name, moves: false })
    expect(name, asked, [])
  })

  part = '2. Click timing'

  await test('Music, clicked twice quickly', {}, async (page, asked, name) => {
    // Each click asks, as the slide is still under way and Music not yet in front: two presses and releases, the
    // second with a click count of 2, as a double-click comes.
    await page.mouse.click(...middle(await icon(page, 'Music')), { count: 2 })
    await pause(100)
    expect(name, asked, ['music', 'music'])
  })

  await test('Music, clicked three times quickly', {}, async (page, asked, name) => {
    await page.mouse.click(...middle(await icon(page, 'Music')), { count: 3 })
    await pause(100)
    expect(name, asked, ['music', 'music', 'music'])
  })

  await test('Music, clicked twice once its switch landed', {}, async (page, asked, name) => {
    // In front by then: a click on the front workspace asks for nothing more.
    const box = await icon(page, 'Music')
    await click(page, ...middle(box))
    await pause(LANDED)
    await page.mouse.click(...middle(await icon(page, 'Music')), { count: 2 })
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, clicked straight after Garage', {}, async (page, asked, name) => {
    // Before Garage's switch lands: the icons are still where they were.
    const garage = await icon(page, 'Garage')
    const music = await icon(page, 'Music')
    await click(page, ...middle(garage), { hold: 30 })
    await click(page, ...middle(music), { hold: 30 })
    await pause(100)
    expect(name, asked, ['garage', 'music'])
  })

  await test('Music, tapped on a touchpad (pressed and let go at once)', {}, async (page, asked, name) => {
    await click(page, ...middle(await icon(page, 'Music')), { hold: 0 })
    await pause(100)
    expect(name, asked, ['music'])
  })

  for (const [distance, wanted] of [[3, ['music']], [4.9, ['music']], [6, []], [12, []]])
    await test(`Music, pressed, moved ${distance} px and let go over it`, {}, async (page, asked, name) => {
      // The drag threshold is 5 px: under it a shaking hand still clicks; past it the press is a drag, never a click.
      const [x, y] = middle(await icon(page, 'Music'))
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + distance, { steps: 3 })
      await page.mouse.up()
      await pause(100)
      expect(name, asked, wanted)
    })

  await test('Music, carried 20 px away and back before it is let go', {}, async (page, asked, name) => {
    const [x, y] = middle(await icon(page, 'Music'))
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 20, y, { steps: 3 })
    await page.mouse.move(x, y, { steps: 3 })
    await page.mouse.up()
    await pause(100)
    expect(name, asked, [])
  })

  await test('Music, pressed and carried away', {}, async (page, asked, name) => {
    const box = await icon(page, 'Music')
    await page.mouse.move(...middle(box))
    await page.mouse.down()
    await page.mouse.move(box.x + box.width + 200, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    await pause(100)
    expect(name, asked, [])
  })

  part = '3. Input types'

  await test('Music, tapped with a finger', {}, async (page, asked, name) => {
    await touch(page, ...middle(await icon(page, 'Music')))
    await pause(200)
    expect(name, asked, ['music'])
  })

  await test('Music, touched as the switch to Mail lands', {}, async (page, asked, name) => {
    // Held under the long press (500 ms), which would open the menu.
    const mail = await icon(page, 'Mail')
    const music = await icon(page, 'Music')
    await touch(page, ...middle(mail))
    await touch(page, ...middle(music), { during: () => pause(450) })
    await mustHaveMoved(page, name, 'Music', music)
    await pause(200)
    expect(name, asked, ['mail', 'music'])
  })

  await test('Garage, held with a finger until its menu opens', {}, async (page, asked, name) => {
    // Garage has windows running, so a menu: the long press (500 ms) opens it and is no click.
    await touch(page, ...middle(await icon(page, 'Garage')), { hold: 800 })
    await pause(200)
    const menu = await page.evaluate(() => Boolean(document.querySelector('[role="menu"]')))
    expect(name, asked, [], menu ? '; its menu opened' : '; NO MENU')
    if (!menu) failures.push(`${name}: the menu did not open`)
  })

  await test('Music, held with a finger, with no menu to open', {}, async (page, asked, name) => {
    // A workspace with no windows and no settings has no menu: the item is still a tap away, held or not.
    await touch(page, ...middle(await icon(page, 'Music')), { hold: 800 })
    await pause(200)
    const menu = await page.evaluate(() => Boolean(document.querySelector('[role="menu"]')))
    expect(name, asked, ['music'], menu ? '; a MENU opened' : '')
    if (menu) failures.push(`${name}: a menu opened`)
  })

  await test('Music, tapped with a pen', {}, async (page, asked, name) => {
    await pen(page, ...middle(await icon(page, 'Music')))
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, pressed with a pen as the switch to Mail lands', {}, async (page, asked, name) => {
    const mail = await icon(page, 'Mail')
    const music = await icon(page, 'Music')
    await click(page, ...middle(mail), { hold: 30 })
    await page.mouse.move(900, 450)
    await pen(page, ...middle(music), { during: () => pause(LANDED) })
    await pause(100)
    expect(name, asked, ['mail', 'music'])
  })

  await test('Music, its release reported with no buttons held', {}, async (page, asked, name) => {
    // Every release a browser reports has buttons = 0; this reads it back from the page, so the case says so.
    const buttons = []
    await page.exposeFunction('sawUp', b => buttons.push(b))
    await page.evaluate(() => addEventListener('pointerup', e => window.sawUp(e.buttons), true))
    await click(page, ...middle(await icon(page, 'Music')))
    await pause(100)
    expect(name, asked, ['music'], `; buttons ${buttons.join(', ')}`)
    if (buttons.join() !== '0') failures.push(`${name}: the release said buttons ${buttons.join(', ')}`)
  })

  await test('Music, let go over it with no click from the browser', {}, async (page, asked, name) => {
    await dropClicks(page)
    await click(page, ...middle(await icon(page, 'Music')))
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, tapped with a finger and no click from the browser', {}, async (page, asked, name) => {
    await dropClicks(page)
    await touch(page, ...middle(await icon(page, 'Music')))
    await pause(200)
    expect(name, asked, ['music'])
  })

  await test('Music, clicked twice quickly with no click from the browser', {}, async (page, asked, name) => {
    await dropClicks(page)
    await page.mouse.click(...middle(await icon(page, 'Music')), { count: 2 })
    await pause(100)
    expect(name, asked, ['music', 'music'])
  })

  await test('Music, a click with no press before it (a pointer click, as an assistive tool sends)', {}, async (page, asked, name) => {
    await page.evaluate(() =>
      document.querySelector('.desk-dock-item[aria-label="Music"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })),
    )
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, a click with no press before it (element.click())', {}, async (page, asked, name) => {
    await page.evaluate(() => document.querySelector('.desk-dock-item[aria-label="Music"]').click())
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, a click with no press before it, a second after a press whose click never came', {}, async (page, asked, name) => {
    // The press on Mail is let go with no click (dropped); then a plain click on Music, with nothing before it. Within
    // a second of the release it would be taken for Mail's late click (CLICK_AFTER_RELEASE_MS), as a finger's can be.
    await dropClicks(page)
    await click(page, ...middle(await icon(page, 'Mail')))
    await pause(1200)
    await page.evaluate(() =>
      document.querySelector('.desk-dock-item[aria-label="Music"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })),
    )
    await pause(100)
    expect(name, asked, ['mail', 'music'])
  })

  part = '4. Scaling and edges'
  {
    // Each icon's edges, 1 and 0.5 px inside and outside, and its corners 1 px in: at each scale, with the magnification
    // growing the icon between the press and the release (pressed at once, let go once it has grown), and with it off.
    // Inside, the icon is chosen; outside, whatever the pointer is over when pressed (nothing, or its neighbour) is.
    const points = []
    for (const d of [1, 0.5, -0.5, -1]) {
      const side = d > 0 ? `${d} px inside` : `${-d} px outside`
      points.push([`left edge, ${side}`, b => [b.x + d, b.y + b.height / 2], d > 0])
      points.push([`right edge, ${side}`, b => [b.x + b.width - d, b.y + b.height / 2], d > 0])
      points.push([`top edge, ${side}`, b => [b.x + b.width / 2, b.y + d], d > 0])
      points.push([`bottom edge, ${side}`, b => [b.x + b.width / 2, b.y + b.height - d], d > 0])
    }
    points.push(['middle', middle, true])
    for (const [corner, at] of [
      ['top-left corner', b => [b.x + 1, b.y + 1]],
      ['top-right corner', b => [b.x + b.width - 1, b.y + 1]],
      ['bottom-left corner', b => [b.x + 1, b.y + b.height - 1]],
      ['bottom-right corner', b => [b.x + b.width - 1, b.y + b.height - 1]],
    ])
      // Inside the box, but a rounded icon's drawn shape, which is what the browser hits, may not reach it: whatever the
      // pointer is over is chosen, once, as outside.
      points.push([`${corner}, 1 px in`, at, false])

    const page = await browser.newPage()
    const wanted = { Garage: 'garage', Mail: 'mail', Music: 'music' }
    for (const dpr of [1, 1.25, 1.5, 1.75, 2])
      for (const magnify of [true, false])
        for (const label of ['Mail', 'Music']) {
          let passed = 0
          let total = 0
          const missed = []
          const corners = []
          for (const [where, at, inside] of points) {
            const name = `${label} at ×${dpr}, magnification ${magnify ? 'on' : 'off'}, ${where}`
            if (only && !name.includes(only) && !part.includes(only)) continue
            const { asked } = await open(name, { dpr, magnify, page })
            const box = await icon(page, label)
            const [x, y] = at(box)
            await page.mouse.move(x, y)
            // What the pointer is over as it presses, by the page's own hit test.
            const over = await page.evaluate(() => [...document.querySelectorAll('.desk-dock-item:hover')].at(-1)?.getAttribute('aria-label') ?? null)
            await page.mouse.down()
            // Long enough for the magnification (180 ms) to finish under the press.
            await pause(magnify ? 260 : 40)
            await page.mouse.up()
            await pause(80)
            const should = inside ? [wanted[label]] : over && wanted[over] ? [wanted[over]] : over ? [`dock:${over}`] : []
            const ok = asked.length === should.length && asked.every((id, i) => id === should[i]) && (!inside || over === label)
            total++
            if (where.includes('corner')) corners.push(`${where.split(',')[0]} over ${over ?? 'nothing'}`)
            if (ok) passed++
            else missed.push(`${where} (over ${over ?? 'nothing'}, asked ${asked.join(', ') || 'nothing'})`)
            if (!ok) failures.push(`${name}: over ${over ?? 'nothing'} at the press, asked for [${asked.join(', ')}], not [${should.join(', ')}]`)
          }
          if (!total) continue
          const name = `${label} at ×${dpr}, magnification ${magnify ? 'on' : 'off'}: ${total} points`
          console.log(`${missed.length ? 'FAIL' : 'ok  '} ${name}${missed.length ? `: ${missed.join('; ')}` : ''} (corners: ${corners.join(', ')})`)
          results.push({ part, name, ok: missed.length === 0, got: `${passed} of ${total}` })
        }
    await page.close()
  }

  part = '5. Other ways in'

  for (const key of ['Enter', 'Space'])
    await test(`Music, focused and ${key} pressed`, {}, async (page, asked, name) => {
      await page.evaluate(() => document.querySelector('.desk-dock-item[aria-label="Music"]').focus())
      await page.keyboard.press(key === 'Space' ? ' ' : key)
      await pause(100)
      expect(name, asked, ['music'])
    })

  await test('Garage, right-clicked', {}, async (page, asked, name) => {
    const [x, y] = middle(await icon(page, 'Garage'))
    await page.mouse.click(x, y, { button: 'right' })
    await pause(150)
    const menu = await page.evaluate(() => Boolean(document.querySelector('[role="menu"]')))
    expect(name, asked, [], menu ? '; its menu opened' : '; NO MENU')
    if (!menu) failures.push(`${name}: the menu did not open`)
  })

  await test('Music, Ctrl-clicked (a right-click on a Mac)', {}, async (page, asked, name) => {
    // Only a Mac makes a menu of it; elsewhere it is a click. Either way, at most one.
    const [x, y] = middle(await icon(page, 'Music'))
    await page.keyboard.down('Control')
    await click(page, x, y)
    await page.keyboard.up('Control')
    await pause(100)
    expect(name, asked, ['music'])
  })

  const folderOpen = page => page.evaluate(() => document.querySelector('.desk-dock-item[data-folder]')?.getAttribute('aria-expanded'))

  await test('Workspaces folder, clicked', { query: '&indock=1' }, async (page, asked, name) => {
    await click(page, ...middle(await icon(page, 'Workspaces')))
    await pause(150)
    const open = await folderOpen(page)
    check(name, open === 'true' && asked.length === 0, `opened ${open === 'true' ? 'once' : 'not, or twice'}; asked for ${asked.join(', ') || 'nothing'}`)
  })

  await test('Workspaces folder, let go over it with no click from the browser', { query: '&indock=1' }, async (page, asked, name) => {
    await dropClicks(page)
    await click(page, ...middle(await icon(page, 'Workspaces')))
    await pause(150)
    const open = await folderOpen(page)
    check(name, open === 'true', `opened ${open === 'true' ? 'once' : 'not, or twice'}`)
  })

  await test('Workspaces folder, held as the switch to Garage lands', { query: '&indock=1' }, async (page, asked, name) => {
    // Garage's items (three added to its own) outnumber Notes', so the folder after them moves as the switch lands.
    await page.evaluate(() => window.shellPage.add('garage', 3))
    await pause(100)
    await click(page, ...middle(await icon(page, 'Garage')), { hold: 30 })
    await holdWhile(page, 'Workspaces', () => pause(LANDED), { name })
    await pause(100)
    const open = await folderOpen(page)
    check(name, open === 'true' && asked.join() === 'garage', `opened ${open === 'true' ? 'once' : 'not, or twice'}; asked for ${asked.join(', ') || 'nothing'}`)
  })

  await test('Workspaces folder, clicked twice quickly', { query: '&indock=1' }, async (page, asked, name) => {
    // Two clicks open it and close it again, as each click on a stack toggles it.
    await page.mouse.click(...middle(await icon(page, 'Workspaces')), { count: 2 })
    await pause(150)
    const open = await folderOpen(page)
    check(name, open === 'false', `open after two clicks: ${open}`)
  })

  await test('Workspaces folder, focused and Enter pressed', { query: '&indock=1' }, async (page, asked, name) => {
    await page.evaluate(() => document.querySelector('.desk-dock-item[data-folder]').focus())
    await page.keyboard.press('Enter')
    await pause(150)
    const open = await folderOpen(page)
    check(name, open === 'true', `opened ${open === 'true' ? 'once' : 'not, or twice'}`)
  })

  await test('Music, chosen in the Workspaces folder', { query: '&indock=1' }, async (page, asked, name) => {
    await click(page, ...middle(await icon(page, 'Workspaces')))
    await pause(250)
    const box = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.desk-stack-item')].find(b => b.textContent.includes('Music'))?.getBoundingClientRect()
      return r && { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    await click(page, ...middle(box))
    await pause(100)
    expect(name, asked, ['music'])
  })

  await test('Music, tapped with a finger in the Workspaces folder', { query: '&indock=1' }, async (page, asked, name) => {
    await touch(page, ...middle(await icon(page, 'Workspaces')))
    await pause(250)
    const box = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.desk-stack-item')].find(b => b.textContent.includes('Music'))?.getBoundingClientRect()
      return r && { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    await touch(page, ...middle(box))
    await pause(200)
    expect(name, asked, ['music'])
  })
} finally {
  await browser.close()
  await server.close()
}

console.log('')
for (const name of [...new Set(results.map(r => r.part))]) {
  const all = results.filter(r => r.part === name)
  console.log(`${name}: ${all.filter(r => r.ok).length} of ${all.length} pass`)
}
if (failures.length) {
  console.log(`\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('Every press and release on a dock icon is one click on what was pressed, in a real browser.')
