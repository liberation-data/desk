#!/usr/bin/env node
/*
 * The conversation thread followed in a real browser (desk#397): jsdom has no layout and no ResizeObserver. On the
 * thread's test page (test/pages/thread), an answer streams into the last message a few words at a time:
 *   - at the end of the thread, its end stays in view after every few words;
 *   - several lines at once (a picture's worth) stay in view too;
 *   - scrolled back, the reader stays where they are, and no "new message" button appears for words;
 *   - words streaming in while the "new message" jump travels still end in view;
 *   - the composer under the thread growing (the thread's own window getting shorter) keeps the end in view at the end,
 *     and leaves a reader who has scrolled back where they are (desk#399).
 *
 *   npm run check:thread    # CHROME=/path/to/chrome for another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/thread', configFile: 'test/pages/thread/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
let checked = 0
const check = (what, ok, detail = '') => {
  checked++
  if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
}
/** Two frames: the observer's callback runs between layout and paint, and its scroll lands by the next frame. */
const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
/** How far the end of the thread is below the bottom of its window, in pixels. */
const below = () =>
  page.$eval('[role="log"]', log => {
    const last = log.querySelector('.desk-message:last-of-type')
    return Math.round(last.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom)
  })
const jump = () => page.$('.desk-thread-jump')
const WORDS = 'the reminder to Halden is drafted and waiting in your outbox for a last look before it goes'

await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 })
await page.goto(url, { waitUntil: 'networkidle0' })
await page.waitForSelector('[role="log"] .desk-message')
await settle()
check('the thread opens at its end', (await below()) <= 0, `${await below()} px below`)

// At the end: the answer starts as a new message, then grows a few words at a time.
await page.evaluate(() => window.thread.stream('Drafted:'))
await settle()
let worst = -Infinity
for (let i = 0; i < 30; i++) {
  await page.evaluate(words => window.thread.stream(words), WORDS.split(' ').slice(0, 3).join(' '))
  await settle()
  worst = Math.max(worst, await below())
}
check('a streaming answer keeps its end in view at the end of the thread', worst <= 0, `${worst} px below at worst`)
check('words are not counted as new messages', !(await jump()))
// Several lines at once, as a picture or a long chunk arrives: more than the 32px that counts as the end, landing
// before the last follow's scroll event has been heard.
for (let i = 0; i < 5; i++) {
  await page.evaluate(words => window.thread.stream(words), `${WORDS} ${WORDS} ${WORDS} ${WORDS}`)
  await settle()
  worst = Math.max(worst, await below())
}
check('a large addition at the end stays in view too', worst <= 0, `${worst} px below at worst`)

// Scrolled back: words arriving move nothing.
await page.$eval('[role="log"]', log => log.scrollTo({ top: 0 }))
await settle()
for (let i = 0; i < 10; i++) {
  await page.evaluate(words => window.thread.stream(words), WORDS)
  await settle()
}
check('scrolled back, the reader stays where they are', (await page.$eval('[role="log"]', log => log.scrollTop)) === 0)
check('scrolled back, words still are not counted as new messages', !(await jump()))

// A new message while scrolled back is still counted, as before.
await page.evaluate(() => window.thread.add())
await settle()
check('scrolled back, a new message is counted', !!(await jump()))
check('and still does not move the reader', (await page.$eval('[role="log"]', log => log.scrollTop)) === 0)

// The jump scrolls smoothly; words streaming in while it travels must not leave the end below the fold.
await page.click('.desk-thread-jump')
for (let i = 0; i < 20; i++) {
  await page.evaluate(words => window.thread.stream(words), WORDS)
  await new Promise(done => setTimeout(done, 25))
}
await new Promise(done => setTimeout(done, 1000))
await settle()
check('words streaming during the jump still end in view', (await below()) <= 0, `${await below()} px below`)

// The composer under the thread grows as a long draft is typed: the thread's own window gets shorter, and its
// scroll position doesn't move, so no scroll event says so.
worst = -Infinity
for (const px of [72, 96, 120, 200]) {
  await page.evaluate(px => window.thread.composer(px), px)
  await settle()
  worst = Math.max(worst, await below())
}
check('a growing composer keeps the end in view at the end of the thread', worst <= 0, `${worst} px below at worst`)
await page.evaluate(() => window.thread.composer(48))
await settle()
check('a shrinking composer leaves the end in view', (await below()) <= 0, `${await below()} px below`)
await page.$eval('[role="log"]', log => log.scrollTo({ top: 100 }))
await settle()
await page.evaluate(() => window.thread.composer(200))
await settle()
check('scrolled back, a growing composer leaves the reader where they are', (await page.$eval('[role="log"]', log => log.scrollTop)) === 100)

await browser.close()
await server.close()
console.log(`${checked - failures.length} of ${checked} checks pass`)
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
