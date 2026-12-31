#!/usr/bin/env node
/*
 * An embedded app under its window's sheet, in a real browser (desk#527): jsdom runs no frame's scripts and gives an
 * iframe no focus of its own. On the test page (test/pages/frame-sheet) a window holds an AppFrame with a field, its
 * focus in that field, and a Sheet opens over the window, once from a host action and once from a timer, and then a
 * desk-level sheet over the whole page. Each time:
 *   - the sheet takes the focus out of the frame, and what is typed goes to the sheet, none of it to the app;
 *   - a press over the frame lands on the sheet's scrim, and the app hears no click;
 *   - Tab and Shift-Tab go round the sheet, never into the frame;
 *   - the app's own script taking the focus back (no press of its own) gets none, and hears no key;
 *   - the host's own script focusing a field the sheet covers (an app's autofocus after a fetch) gets none either:
 *     a window's sheet takes it back, and a desk-level sheet's inert page never gives it (desk#555);
 *   - nor does the frame with the page in the background (another tab in front): Chrome still fires the page's blur as the
 *     frame takes the focus there, and the person comes back to the sheet (desk#555);
 *   - closed, the app takes the focus and its keys again.
 * The frame's script forwards no keys to the host (APP_BRIDGE_SCRIPT), so the app's own keys are the only path.
 *
 *   npm run check:frame-sheet    # CHROME=/path/to/chrome for another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/frame-sheet', configFile: 'test/pages/frame-sheet/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 1000, height: 700 })
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
let checked = 0
const check = (what, ok, detail = '') => {
  checked++
  if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
}
const pause = ms => new Promise(done => setTimeout(done, ms))
/** Where the host's focus is, by name. */
const hostFocus = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '')
const SHEET_STOPS = ['Sheet field', 'Cancel', 'Save']

for (const [how, ms, level] of [['a host action', 0, 'window'], ['a timer', 200, 'window'], ['a desk-level sheet', 0, 'desk']]) {
  await page.goto(url, { waitUntil: 'networkidle0' })
  const frame = await (await page.waitForSelector('iframe[title="Card app"]')).contentFrame()
  await frame.waitForSelector('#field')
  await frame.click('#field')
  const inFrame = () => frame.evaluate(() => document.hasFocus())
  const heard = () => frame.evaluate(() => window.keys.splice(0))
  check(`${how}: the app's field has the focus to start`, await inFrame())

  await page.evaluate((ms, level) => window.openSheet(ms, level), ms, level)
  await page.waitForSelector('.desk-sheet')
  await pause(150)
  check(`${how}: the sheet takes the focus out of the frame`, !(await inFrame()) && (await hostFocus()) === 'Sheet field', await hostFocus())
  await heard()
  await page.keyboard.type('ab')
  check(`${how}: what is typed goes to the sheet`, (await page.$eval('[aria-label="Sheet field"]', field => field.value)) === 'ab')
  check(`${how}: the app hears none of it`, (await heard()).length === 0)

  const box = await (await page.$('iframe[title="Card app"]')).boundingBox()
  const at = { x: box.x + 24, y: box.y + box.height - 24 }
  check(`${how}: a press over the frame lands on the scrim`, await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('desk-sheet-scrim'), at))
  await page.mouse.click(at.x, at.y)
  check(`${how}: the app hears no click`, (await heard()).length === 0 && !(await inFrame()))

  for (const shift of [false, true]) {
    await page.focus('[aria-label="Sheet field"]')
    const seen = []
    for (let i = 0; i < 6; i++) {
      if (shift) await page.keyboard.down('Shift')
      await page.keyboard.press('Tab')
      if (shift) await page.keyboard.up('Shift')
      seen.push(await hostFocus())
    }
    check(`${how}: ${shift ? 'Shift-Tab' : 'Tab'} goes round the sheet`, seen.every(stop => SHEET_STOPS.includes(stop)) && !(await inFrame()), seen.join(' | '))
  }

  // The app's own script asks for the focus: told to through the bus, so no press in the frame starts it.
  await page.focus('[aria-label="Sheet field"]')
  await heard()
  await page.evaluate(() => window.steal())
  await pause(150)
  await page.keyboard.type('z')
  check(`${how}: the app's own script can't take the focus from the sheet`, !(await inFrame()), await hostFocus())
  check(`${how}: and hears no key`, (await heard()).length === 0)

  // The host's own script focuses a field under the sheet, as an app might after a fetch.
  await page.focus('[aria-label="Sheet field"]')
  await page.$eval('[aria-label="Sheet field"]', field => (field.value = ''))
  await page.evaluate(() => document.querySelector('[aria-label="Host field"]').focus())
  await page.keyboard.type('h')
  check(`${how}: the host's own script can't take the focus from the sheet`, (await hostFocus()) === 'Sheet field', await hostFocus())
  check(`${how}: and what is typed goes to the sheet, none of it to the field`,
    (await page.$eval('[aria-label="Sheet field"]', field => field.value)) === 'h' && (await page.$eval('[aria-label="Host field"]', field => field.value)) === '')

  // The page in the background as the app takes the focus: another tab in front, so the page has no focus of its own.
  const other = await browser.newPage()
  await other.bringToFront()
  check(`${how}: in the background, the page has no focus`, !(await page.evaluate(() => document.hasFocus())))
  await page.evaluate(() => window.steal())
  await pause(1200)
  await other.close()
  await page.bringToFront()
  await pause(150)
  await page.keyboard.type('y')
  check(`${how}: in the background, the app's own script can't take the focus from the sheet`, !(await inFrame()) && SHEET_STOPS.includes(await hostFocus()), await hostFocus())
  check(`${how}: and back in front, the app hears no key`, (await heard()).length === 0)

  await page.evaluate(() => window.closeSheet())
  await page.waitForFunction(() => !document.querySelector('.desk-sheet'))
  await frame.click('#field')
  await heard()
  await page.keyboard.type('c')
  check(`${how}: closed, the app takes the focus and its keys again`, (await heard()).join() === 'c')
}

await browser.close()
await server.close()
console.log(`${checked - failures.length} of ${checked} checks pass`)
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
