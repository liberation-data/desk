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
 * Then a bottom sheet over the window (desk#612), by mouse and by touch: jsdom has no taps, no pointer capture and no
 * gestures, so what dismisses it is read here. A tap on its scrim does; a tap in it doesn't; nor a press that starts on
 * the scrim and ends in the sheet, or starts in the sheet (selecting its text) and ends on the scrim; nor a swipe the
 * browser takes for a scroll (pointercancel, touch only); nor a right press (its context menu); and with its popover up, a tap on the
 * scrim closes only the popover.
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

// A bottom sheet (desk#612). Touch by CDP, so a drag is the browser's own gesture: past its slop it is a scroll and ends
// in pointercancel; within it, a tap where it ends, whatever the pointer's implicit capture says.
await page.setViewport({ width: 1000, height: 700, hasTouch: true })
const cdp = await page.createCDPSession()
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
const rect = selector => page.$eval(selector, element => { const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height } })
async function drag(how, from, to) {
  if (how === 'mouse') {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    return page.mouse.up()
  }
  await touch('touchStart', [from])
  for (let step = 1; step <= 8; step++) {
    await touch('touchMove', [{ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 }])
    await pause(16)
  }
  return touch('touchEnd', [])
}
const tap = (how, { x, y }) => (how === 'mouse' ? page.mouse.click(x, y) : page.touchscreen.tap(x, y))
const bottomCases = [
  ['a tap on its scrim', true, (how, at) => tap(how, at.scrim)],
  ['a tap in it', false, (how, at) => tap(how, at.sheet)],
  ['a press on its scrim, let go in it', false, (how, at) => drag(how, at.scrim, at.sheet)],
  ['a press selecting its text, let go on its scrim', false, (how, at) => drag(how, at.text, at.scrim)],
  // A mouse dragged across the scrim and let go there is a press on it from start to end, and dismisses.
  ['a swipe on its scrim', false, (how, at) => drag(how, at.scrim, { x: at.scrim.x + 200, y: at.scrim.y + 5 }), 'touch'],
  ['a right press on its scrim', false, (how, at) => page.mouse.click(at.scrim.x, at.scrim.y, { button: 'right' }), 'mouse'],
  ['with its popover up, a tap on its scrim', false, async (how, at) => {
    const copies = await rect('[aria-haspopup="dialog"]')
    await tap(how, { x: copies.x + copies.width / 2, y: copies.y + copies.height / 2 })
    await page.waitForSelector('[role="dialog"][aria-label="Copies"]')
    await tap(how, at.scrim)
    await pause(300)
    check(`bottom sheet, ${how}: with its popover up, a tap on its scrim closes the popover`, !(await page.$('[role="dialog"][aria-label="Copies"]')))
  }],
]
for (const how of ['mouse', 'touch']) {
  for (const [what, dismisses, act, only] of bottomCases) {
    if (only && only !== how) continue
    await page.goto(url, { waitUntil: 'networkidle0' })
    await page.evaluate(() => window.openSheet(0, 'bottom'))
    await page.waitForSelector('.desk-sheet[data-placement="bottom"]')
    await pause(600) // risen
    const sheet = await rect('.desk-sheet')
    const scrim = await rect('.desk-sheet-scrim')
    const text = await rect('.desk-sheet-description')
    const at = {
      scrim: { x: sheet.x + sheet.width / 2, y: scrim.y + 40 },
      sheet: { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height / 2 },
      text: { x: text.x + 4, y: text.y + text.height / 2 },
    }
    await act(how, at)
    await pause(400)
    const dismissed = await page.evaluate(() => window.dismissed)
    check(`bottom sheet, ${how}: ${what} ${dismisses ? 'dismisses it' : "doesn't dismiss it"}`, (dismissed > 0) === dismisses,
      `dismissed ${dismissed}, ${(await page.$('.desk-sheet')) ? 'open' : 'closed'}`)
  }
}

await browser.close()
await server.close()
console.log(`${checked - failures.length} of ${checked} checks pass`)
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
