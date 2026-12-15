#!/usr/bin/env node
/*
 * Every press and release on a workspace's dock icon asks for the switch, in a real browser (desk#297). The shell's test
 * page (test/pages/shell) with one dock for every workspace, on the left as a host draws it: each icon pressed at its
 * middle and at its edges, the left edge of the screen's side included; clicked twice quickly; clicked straight after
 * another switch; and pressed while a switch lands, which moves the icons under the pointer before it is let go.
 *
 *   npm run check:dock-clicks   # CHROME=/path/to/chrome to use another browser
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
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** A fresh page, Notes in front: its items under its icon, the other workspaces' icons after them. */
async function open(name) {
  const page = await browser.newPage()
  const asked = []
  page.on('console', m => {
    const [what, id] = m.text().split(' ')
    if (what === 'switch') asked.push(id)
  })
  page.on('pageerror', e => failures.push(`${name}: page error ${e.message}`))
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 })
  await page.goto(`${url}?together=1&count=4&current=notes&many=2&switcher=0&button=dots`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-dock')
  await pause(300)
  return { page, asked }
}

/** Where a workspace's icon is drawn now. */
const icon = (page, label) =>
  page.evaluate(label => {
    const box = document.querySelector(`.desk-dock .desk-dock-item[data-app][aria-label="${label}"]`)?.getBoundingClientRect()
    return box && { x: box.x, y: box.y, width: box.width, height: box.height }
  }, label)

async function click(page, x, y, { hold = 60 } = {}) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await pause(hold)
  await page.mouse.up()
}

function expect(name, asked, wanted) {
  const ok = asked.length === wanted.length && asked.every((id, i) => id === wanted[i])
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: asked for ${asked.length ? asked.join(', ') : 'nothing'}`)
  if (!ok) failures.push(`${name}: asked for [${asked.join(', ')}], not [${wanted.join(', ')}]`)
}

try {
  // At its middle and 1 px inside each edge: the drawn icon is the target, all of it.
  for (const label of ['Garage', 'Mail', 'Music'])
    for (const [where, at] of [
      ['middle', b => [b.x + b.width / 2, b.y + b.height / 2]],
      ['left edge', b => [b.x + 1, b.y + b.height / 2]],
      ['right edge', b => [b.x + b.width - 1, b.y + b.height / 2]],
      ['top edge', b => [b.x + b.width / 2, b.y + 1]],
      ['bottom edge', b => [b.x + b.width / 2, b.y + b.height - 1]],
      ['bottom-left corner', b => [b.x + 3, b.y + b.height - 3]],
    ]) {
      const name = `${label}, pressed at its ${where}`
      const { page, asked } = await open(name)
      const box = await icon(page, label)
      await click(page, ...at(box))
      await pause(100)
      expect(name, asked, [label.toLowerCase()])
      await page.close()
    }

  {
    // Two clicks as quick as a double-click: each asks, as the slide is still under way and Music not yet in front.
    const name = 'Music, clicked twice quickly'
    const { page, asked } = await open(name)
    const box = await icon(page, 'Music')
    // Two presses and releases, the second with a click count of 2, as a double-click comes.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { count: 2 })
    await pause(100)
    expect(name, asked, ['music', 'music'])
    await page.close()
  }

  {
    // Straight after another switch, before it lands: the icons are still where they were.
    const name = 'Music, clicked straight after Garage'
    const { page, asked } = await open(name)
    const garage = await icon(page, 'Garage')
    const music = await icon(page, 'Music')
    await click(page, garage.x + garage.width / 2, garage.y + garage.height / 2, { hold: 30 })
    await click(page, music.x + music.width / 2, music.y + music.height / 2, { hold: 30 })
    await pause(100)
    expect(name, asked, ['garage', 'music'])
    await page.close()
  }

  {
    // Pressed while another switch lands: Mail's slide ends during the press, Notes' items leave the dock and Mail's
    // come under its icon, so Music moves from under the pointer before it is let go. It was pressed: it asks.
    const name = 'Music, pressed as the switch to Mail lands'
    const { page, asked } = await open(name)
    const mail = await icon(page, 'Mail')
    const music = await icon(page, 'Music')
    await click(page, mail.x + mail.width / 2, mail.y + mail.height / 2, { hold: 30 })
    await page.mouse.move(music.x + music.width / 2, music.y + music.height / 2)
    await page.mouse.down()
    // Past the slide (SLIDE_MS, 350 ms): the dock changes under the held press.
    await pause(700)
    const moved = await icon(page, 'Music')
    if (moved && Math.abs(moved.y - music.y) < 2) failures.push(`${name}: Music did not move as the switch landed; the case proves nothing`)
    await page.mouse.up()
    await pause(100)
    expect(name, asked, ['mail', 'music'])
    await page.close()
  }

  {
    // A press that moves off as far as starts a drag is not a click, wherever it is let go.
    const name = 'Music, pressed and carried away'
    const { page, asked } = await open(name)
    const box = await icon(page, 'Music')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width + 200, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    await pause(100)
    expect(name, asked, [])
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
console.log('Every press and release on a workspace icon asks for its switch, in a real browser.')
