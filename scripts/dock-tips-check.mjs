#!/usr/bin/env node
/*
 * No dock item shows its name tip while a stack or an item's menu is open, in a real browser (desk#506): another item's
 * tip drew over the open panel. The shell's test page (test/pages/shell), its dock along the bottom and on the left,
 * Garage in front with its Tools stack and the Workspaces folder. Each case opens a stack or a menu, hovers the next item
 * and reads its tip's opacity; then closes it and hovers again, and the tip is back.
 *
 *   npm run check:dock-tips   # CHROME=/path/to/chrome to use another browser
 */
import { fileURLToPath } from 'node:url'
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../test/pages/shell', import.meta.url))

const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls?.local[0]
const browser = await launchChrome({ headless: true, args: ['--no-sandbox'] })
const failures = []
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
// The tip's fade (.12s) and then some.
const FADED = 300

/** The dock's own buttons, in order: not those in an open stack. */
const BUTTONS = '.desk-dock > .desk-dock-item, .desk-dock > .desk-dock-slot > .desk-dock-item'

/** Hovers the dock button named `label` and reads its tip: its opacity, and whether it meets the open panel or menu. */
async function hover(page, label) {
  const box = await page.evaluate(
    (selector, label) => {
      const b = [...document.querySelectorAll(selector)].find(b => b.getAttribute('aria-label') === label)?.getBoundingClientRect()
      return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    },
    BUTTONS,
    label,
  )
  if (!box) throw new Error(`no dock button ${label}`)
  await page.mouse.move(box.x, box.y)
  await pause(FADED)
  return page.evaluate(
    (selector, label) => {
      const button = [...document.querySelectorAll(selector)].find(b => b.getAttribute('aria-label') === label)
      const tip = button.querySelector('.desk-dock-tip')
      return {
        opacity: Number(getComputedStyle(tip).opacity),
        hovered: button.matches(':hover'),
        name: button.getAttribute('aria-label'),
        hidden: tip.getAttribute('aria-hidden'),
      }
    },
    BUTTONS,
    label,
  )
}

async function check(name, side, open, close, next) {
  const page = await browser.newPage()
  page.on('pageerror', e => failures.push(`${name}: page error ${e.message}`))
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
  await page.goto(`${url}?together=1&count=4&current=garage&dock=${side}&switcher=0&button=dots&indock=1`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-dock')
  await page.mouse.move(900, 300)
  await pause(300)
  const wrong = []
  await open(page)
  if (!(await page.$('.desk-stack, [role="menu"]'))) wrong.push('nothing opened')
  const during = await hover(page, next)
  // Under the pointer, or the case proves nothing: an open menu drawn over the item takes the hover itself.
  if (!during.hovered) wrong.push(`${next} is not under the pointer with it open`)
  if (during.opacity !== 0) wrong.push(`${next}'s tip shows (opacity ${during.opacity}) with it open`)
  // Its name is its aria-label, not the tip, which assistive tech never reads.
  if (during.name !== next || during.hidden !== 'true') wrong.push(`${next} is not named by its label while it is open`)
  await close(page)
  await page.mouse.move(900, 300)
  await pause(FADED)
  if (await page.$('.desk-stack, [role="menu"]')) wrong.push('it did not close')
  const after = await hover(page, next)
  if (!after.hovered) wrong.push(`${next} is not under the pointer once it closes`)
  if (after.opacity !== 1) wrong.push(`${next}'s tip does not come back once it closes (opacity ${after.opacity})`)
  console.log(`${wrong.length ? 'FAIL' : 'ok  '} ${name}, ${side}`)
  failures.push(...wrong.map(w => `${name}, ${side}: ${w}`))
  await page.close()
}

const click = label => async page => (await page.$(`.desk-dock [aria-label="${label}"]`)).click()
const rightClick = label => async page => (await page.$(`.desk-dock [aria-label="${label}"]`)).click({ button: 'right' })
const escape = async page => {
  await page.keyboard.press('Escape')
  await pause(FADED)
}

try {
  for (const side of ['bottom', 'left']) {
    await check('Tools open, Workspaces hovered', side, click('Tools'), escape, 'Workspaces')
    await check('Tools open, Rides hovered', side, click('Tools'), escape, 'Rides')
    await check('Workspaces open, Tools hovered', side, click('Workspaces'), escape, 'Tools')
    await check("Notes's menu open, Workspaces hovered", side, rightClick('Notes'), escape, 'Workspaces')
  }
} finally {
  await browser.close()
  await server.close()
}

if (failures.length) {
  console.log(failures.join('\n'))
  process.exit(1)
}
console.log('No dock item shows its name tip while a stack or a menu is open, and the tips come back once it closes.')
