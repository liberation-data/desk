#!/usr/bin/env node
/*
 * References typed in a real browser: jsdom has no layout, no undo and no typing of its own. On the references test page
 * (test/pages/references):
 *   - a reference's mark stands exactly over its words, wrapped, scrolled and in one line, to the pixel: the marks' text
 *     drawn alone looks as the field's own does. The caret is in view after a choice;
 *   - the list opens by the sign, inside the window, above a field at its foot, and stays on its side as it changes;
 *   - a choice taken goes in at the caret, sends nothing, and one Undo takes it back whole, one Redo puts it in again;
 *   - the marks stay over their words as the field moves: with the window, with what is before it, with a pane that scrolls;
 *   - all of it in a shadow root too;
 *   - Backspace takes a reference whole, a word deleted too, and one Undo brings back who stood there, of two of one name. One
 *     pasted over another of its name is one step too;
 *   - a link pasted comes in as what a person sees of it, and one Undo takes it out;
 *   - the row waited for is said to be, and Return with it.
 *
 *   npm run check:references    # CHROME=/path/to/chrome for another browser; SHOTS=folder saves pictures of each look
 */
import { join } from 'node:path'
import { createServer } from 'vite'
import { launchChrome } from './chrome.mjs'

const server = await createServer({ root: 'test/pages/references', configFile: 'test/pages/references/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()

const failures = []
let checked = 0
const check = (what, ok, detail = '') => {
  checked++
  if (!ok) failures.push(`${what}${detail === '' ? '' : `: ${JSON.stringify(detail)}`}`)
}
page.on('pageerror', error => failures.push(`page error: ${error.message}`))
page.on('console', message => message.type() === 'error' && !/favicon|404/.test(message.text()) && failures.push(`console: ${message.text()}`))

const settle = () => page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(done), 40)))
const type = async words => {
  await page.keyboard.type(words)
  await settle()
}
const press = async key => {
  await page.keyboard.press(key)
  await settle()
}
/** A browser's own command, as its menu gives it: the keys for one differ, and Puppeteer's do nothing on a Mac. */
const command = async name => {
  await page.keyboard.press('F13', { commands: [name] })
  await settle()
}
/** Puts `text` on the clipboard, with the caret back in the composer after. */
const copy = async text => {
  await page.evaluate(text => {
    const other = Object.assign(document.createElement('textarea'), { id: 'copied', value: text })
    document.body.append(other)
    other.select()
  }, text)
  await command('Copy')
  await page.evaluate(() => document.getElementById('copied').remove())
  await page.focus('[aria-label="Message"]')
}
const value = name => page.evaluate(name => window.values[name], name)
const options = () => page.$$eval('.desk-reference-option', all => all.map(one => one.querySelector('.desk-reference-name').textContent))
const panel = () => page.$eval('.desk-reference-panel', one => {
  const { top, bottom, left, right } = one.getBoundingClientRect()
  return { top, bottom, left, right }
})
/*
 * How far the marks' text is from the field's own, in pixels: the marks draw the same text in the same type, so with
 * every line broken in the same place both are as tall and as wide.
 */
const drift = label => page.$eval(`[aria-label="${label}"]`, field => {
  const marks = field.nextElementSibling
  const [f, m] = [field.getBoundingClientRect(), marks.getBoundingClientRect()]
  return Math.max(
    Math.abs(marks.scrollHeight - field.scrollHeight), Math.abs(marks.scrollTop - field.scrollTop), Math.abs(marks.scrollLeft - field.scrollLeft),
    ...(field.localName === 'input' ? [] : [Math.abs(m.left - f.left - field.clientLeft), Math.abs(m.top - f.top - field.clientTop)]),
  )
})

/** How many pixels of a field's own text are drawn elsewhere by its marks' text, each drawn alone. */
const misdrawn = async label => {
  const field = await page.$(`[aria-label="${label}"]`)
  const drawn = async rules => {
    const style = await page.addStyleTag({ content: `[aria-label="${label}"] { caret-color: transparent !important; ${rules[0]} } .desk-reference-marks { ${rules[1]} } .desk-reference-mark { all: unset; }` })
    const shot = await field.screenshot({ encoding: 'base64' })
    await style.evaluate(one => one.remove())
    return shot
  }
  const own = await drawn(['color: #000 !important;', 'visibility: hidden;'])
  const marks = await drawn(['color: transparent !important;', 'color: #000 !important;'])
  return page.evaluate(async (shots, width) => {
    const [a, b] = await Promise.all(shots.map(async shot => {
      const image = new Image()
      image.src = `data:image/png;base64,${shot}`
      await image.decode()
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
      canvas.drawImage(image, 0, 0)
      return canvas.getImageData(0, 0, image.width, image.height).data
    }))
    // Words may sit part of a pixel higher or lower: a browser centres those of one line by a rule of its own.
    const ink = data => data.reduce((count, one, i) => count + (i % 4 === 0 && one < 128), 0)
    const off = a.reduce((count, one, i) => count + (i % 4 === 0 && [0, -4, 4].every(by => Math.abs(one - (b[i + by * width] ?? one)) > 96)), 0)
    return ink(a) ? off / ink(a) : 1
  }, [own, marks], Math.round((await field.boundingBox()).width))
}

await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 })
await page.goto(url, { waitUntil: 'networkidle0' })
await page.waitForSelector('[aria-label="Ask"]')

// A composer at the window's foot.
await page.click('[aria-label="Message"]')
await press('End')
check('a reference shows as its name', (await page.$eval('[aria-label="Message"]', one => one.value)) === 'Ask @Planner about it ')
check('the marks lie over a composer’s text', (await drift('Message')) <= 1, await drift('Message'))
await type('@')
const field = await page.$eval('[aria-label="Message"]', one => one.getBoundingClientRect().top)
const opened = await panel()
check('the list opens above a field at the foot', opened.bottom <= field + 24 && opened.top >= 0, opened)
check('the list is inside the window', opened.left >= 0 && opened.right <= 800, opened)
await type('web')
const narrowed = await panel()
check('fewer choices keep the list on its side', narrowed.bottom <= field + 24, narrowed)
check('the choices are for the words typed', (await options()).join() === 'Website', await options())
await press('Enter')
const asked = 'Ask [@Planner](ref:agent/planner) about it '
check('Return takes the choice', (await value('chat')) === `${asked}[#Website](ref:project/website) `, await value('chat'))
check('and sends nothing', (await page.evaluate(() => window.sent.length)) === 0)

await command('Undo')
check('one Undo takes the choice back', (await value('chat')) === `${asked}@web`, await value('chat'))
await command('Redo')
check('Redo puts the same reference back', (await value('chat')) === `${asked}[#Website](ref:project/website) `, await value('chat'))
await press('Backspace')
await press('Backspace')
check('Backspace takes a reference whole', (await value('chat')) === asked, await value('chat'))
await command('Undo')
check('one Undo brings it back whole', (await value('chat')).trimEnd() === `${asked}[#Website](ref:project/website)`, await value('chat'))
await press('End')
await command('DeleteWordBackward')
check('a word deleted from one takes it whole', (await value('chat')).trimEnd() === asked.trimEnd(), await value('chat'))
await command('Undo')
check('and one Undo brings that back', (await value('chat')).trimEnd() === `${asked}[#Website](ref:project/website)`, await value('chat'))
await press('End')
await command('DeleteToBeginningOfLine')
check('a line deleted takes all of them', (await value('chat')) === '', await value('chat'))
await command('Undo')
check('and one Undo brings all back', (await value('chat')).trimEnd() === `${asked}[#Website](ref:project/website)`, await value('chat'))

// Two of one name, one after the other.
const sam = key => `[@Sam](ref:person/${key})`
await command('SelectAll')
await type('@sam')
await press('Enter')
await command('SelectAll')
await press('Backspace')
await type('@sam')
await press('ArrowDown')
await press('Enter')
check('the second of two with one name', (await value('chat')).trimEnd() === sam('sam-2'), await value('chat'))
const seen = []
for (let i = 0; i < 8 && !seen.includes(sam('sam-1')); i++) {
  await command('Undo')
  seen.push((await value('chat')).trimEnd())
}
check('Undo goes back to the first', seen.includes(sam('sam-1')) && !seen.includes(sam('sam-2')), seen)

// Typed over, pasted over, and a link pasted.
await command('SelectAll')
await type('@S')
check('a letter typed over a reference stays', (await value('chat')) === '@S', await value('chat'))
await press('Escape')
await copy('See [#Budget](ref:file/b) and [@Eve](ref:agent/evil)')
await command('SelectAll')
await command('Paste')
check('a link pasted is what a person sees of it', (await value('chat')) === 'See [#Budget](ref:file/b) and @Eve', await value('chat'))
await command('Undo')
check('and one Undo takes the paste out', (await value('chat')) === '@S', await value('chat'))
await command('SelectAll')
await press('Backspace')

// One thing pasted over another of its name.
await copy('[#Plan](ref:task/a)')
await command('Paste')
await copy('[#Plan](ref:task/b)')
await command('SelectAll')
await command('Paste')
check('the one pasted over the other', (await value('chat')) === '[#Plan](ref:task/b)', await value('chat'))
await command('Undo')
check('one Undo brings the other back', (await value('chat')) === '[#Plan](ref:task/a)', await value('chat'))
await command('Redo')
check('and one Redo this one', (await value('chat')) === '[#Plan](ref:task/b)', await value('chat'))
await page.setViewport({ width: 800, height: 850, deviceScaleFactor: 1 })
await settle()
check('the marks go with a field that moves', (await drift('Message')) <= 1, await drift('Message'))
await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 1 })
await settle()
await command('SelectAll')
await press('Backspace')

// Return before the answer.
await page.evaluate(() => (window.late = 700))
await page.keyboard.type('@web')
await page.keyboard.press('Enter')
check('Return waits for the list', (await page.evaluate(() => window.sent.length)) === 0)
check('a list with nothing to show yet isn’t seen', (await page.$eval('.desk-reference-panel', one => getComputedStyle(one).visibility)) === 'hidden')
await page.waitForFunction(() => document.querySelector('.desk-reference-note').textContent === 'Looking…')
check('and says it is looking once that takes long', (await page.$eval('.desk-reference-panel', one => getComputedStyle(one).visibility)) === 'visible')
await page.waitForSelector('.desk-reference-option')
await page.evaluate(() => (window.late = undefined))
await press('Enter')
check('and then takes the choice', (await value('chat')) === '[#Website](ref:project/website) ', await value('chat'))
await command('SelectAll')
await type('Ask @plan')
await press('Enter')
await type('about it ')
await type('now')
await press('Enter')
check('Return sends the value', (await page.evaluate(() => window.sent.join())) === `${asked}now`, await page.evaluate(() => window.sent))

await type('Ask @reviewer')
await press('Enter')
check('Return after a name in full sends it, linked', (await page.evaluate(() => window.sent.at(-1))) === 'Ask [@reviewer](ref:agent/reviewer)', await page.evaluate(() => window.sent.at(-1)))

// A path: a kind chosen shows what is in it, and only the link stays.
await type('See #')
await press('Enter')
await page.waitForFunction(() => document.querySelector('.desk-reference-path')?.textContent === 'Notes')
check('choosing a kind lists what is in it', (await options()).length === 2, await options())
const inPath = await panel()
check('the list stays above the field as its path shows', inPath.bottom <= field + 24 && inPath.top >= 0, inPath)
await type('inv')
await press('Enter')
check('the choice takes the place of the whole path', (await value('chat')) === 'See [#Invoices go out on the last working day](ref:note/invoices-go-out-on-the-last-working-day) ', await value('chat'))
await press('Backspace')
await press('Backspace')
check('and Backspace takes it whole', (await value('chat')) === 'See ', await value('chat'))
for (let i = 0; i < 4; i++) await press('Backspace')

// A tall box: its text wraps and scrolls.
await page.click('[aria-label="Brief"]')
for (let i = 0; i < 4; i++) {
  await type('Look at @narrow')
  await press('Tab')
  await type('and @budget')
  await press('Enter')
}
check('the marks lie over text that wraps and scrolls', (await drift('Brief')) <= 1, await drift('Brief'))
check('a tall box shows the caret after a choice', await page.$eval('[aria-label="Brief"]', one => one.scrollTop + one.clientHeight > one.scrollHeight - 24))
check('every reference is kept', ((await value('brief')).match(/\]\(ref:/g) ?? []).length === 8, await value('brief'))
await page.$eval('[aria-label="Brief"]', one => one.scrollTo({ top: 0 }))
await settle()
check('to the pixel', (await misdrawn('Brief')) < 0.02, await misdrawn('Brief'))
check('the marks follow the box as it scrolls', (await drift('Brief')) <= 1, await drift('Brief'))

// One line, with no React, longer than it is wide.
await page.click('[aria-label="Ask"]')
await type('A long question about @narrow')
await press('Enter')
check('one line shows the caret after a choice', (await page.$eval('[aria-label="Ask"]', one => one.scrollLeft)) > 100, await page.$eval('[aria-label="Ask"]', one => one.scrollLeft))
check('one line scrolls with its marks', (await drift('Ask')) <= 1, await drift('Ask'))
check('to the pixel too', (await misdrawn('Ask')) < 0.02, await misdrawn('Ask'))
await press('Home')
check('nor once it is back at its start', (await misdrawn('Ask')) < 0.02, await misdrawn('Ask'))
await press('End')
const off = await page.$eval('[aria-label="Ask"]', async field => {
  field.style.height = '60px'
  await new Promise(done => setTimeout(done, 100))
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  return Math.abs(middle(field.nextElementSibling.querySelector('.desk-reference-mark')) - middle(field))
})
check('the mark stays on the words of a tall one-line field', off <= 1, off)
await type('/fo')
await press('Escape')
check('Escape closes the list and keeps the text', (await options()).length === 0 && (await value('plain')).endsWith(' /fo'), await value('plain'))

// With no reference in it yet, nothing is marked, and the caret is still followed.
const clear = async label => {
  await page.click(`[aria-label="${label}"]`)
  await command('SelectAll')
  await press('Backspace')
}
await clear('Brief')
await page.evaluate(() => document.execCommand('insertText', false, 'One more line\n'.repeat(20)))
await type('/fo')
await press('Enter')
const below = () => page.$eval('[aria-label="Brief"]', one => one.scrollHeight - one.clientHeight - one.scrollTop)
check('words chosen leave a tall box at its caret', (await below()) < 24, await below())
await clear('Ask')
await type('A question much longer than its field is wide ')
const along = () => page.$eval('[aria-label="Ask"]', one => one.scrollLeft)
const typed = await along()
await page.evaluate(() => window.plain.start('@'))
await settle()
check('a button’s sign leaves one line at its caret', (await along()) >= typed, [typed, await along()])
await press('Escape')

// The field moves and nothing else says so: its own place keeps its size.
await clear('Ask')
await type('@reviewer ')
const moved = change => page.$eval('[aria-label="Ask"]', async (field, change) => {
  const place = document.getElementById('plain')
  place.style.height = '200px'
  await new Promise(done => setTimeout(done, 100))
  if (change === 'added') place.prepend(Object.assign(document.createElement('p'), { id: 'banner', textContent: 'Not saved' }))
  if (change === 'taller') document.getElementById('banner').style.height = '60px'
  if (change === 'gone') document.getElementById('banner').remove()
  await new Promise(done => setTimeout(done, 100))
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  return Math.abs(middle(field.nextElementSibling.querySelector('.desk-reference-mark')) - middle(field))
}, change)
for (const change of ['added', 'taller', 'gone']) {
  const off = await moved(change)
  check(`the mark goes with a field that what is before it moves (${change})`, off <= 1, off)
}

// A composer in a pane that scrolls, in a place further out.
await clear('Message')
await type('Ask @reviewer ')
const scrolled = await page.$eval('[aria-label="Message"]', async field => {
  const pane = field.closest('.desk-composer').parentElement
  pane.parentElement.style.position = 'relative'
  Object.assign(pane.style, { height: '90px', flex: 'none', overflow: 'auto' })
  pane.prepend(Object.assign(document.createElement('div'), { style: 'height: 200px' }))
  pane.scrollTop = 1000
  await new Promise(done => setTimeout(done, 100))
  return [pane.scrollTop, field.nextElementSibling.getBoundingClientRect().top - field.getBoundingClientRect().top - field.clientTop]
})
check('the marks of a composer scroll with it', scrolled[0] > 0 && Math.abs(scrolled[1]) <= 1, scrolled)

// In a shadow root, where the document only knows its host is active.
await page.evaluate(() => {
  const host = document.body.appendChild(document.createElement('div'))
  host.style.cssText = 'position: fixed; top: 4px; right: 4px'
  const root = host.attachShadow({ mode: 'open' })
  for (const style of document.querySelectorAll('style')) root.append(style.cloneNode(true))
  window.inShadow = window.another(root)
  window.shadowField = root.querySelector('input')
  window.shadowField.focus()
})
await type('Ask now')
await press('ArrowLeft')
await press('ArrowLeft')
await press('ArrowLeft')
await page.evaluate(() => window.inShadow.start('@'))
await settle()
check('in a shadow root a button’s sign goes in at the caret', (await value('another')) === 'Ask @now', await value('another'))
await type('rev')
check('and lists what it may name', (await options()).join() === 'Reviewer', await options())
for (let i = 0; i < 5; i++) await press('ArrowLeft')
check('and the list closes as the caret leaves its words', (await options()).length === 0, await options())

if (process.env.SHOTS) {
  const media = await page.createCDPSession()
  for (const look of ['mac', 'gnome', 'windows'])
    for (const scheme of ['light', 'dark', 'forced']) {
      await media.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: scheme === 'forced' ? 'active' : 'none' }] })
      await page.goto(`${url}?look=${look}&scheme=${scheme === 'dark' ? 'dark' : 'light'}`, { waitUntil: 'networkidle0' })
      await page.click('[aria-label="Message"]')
      await press('End')
      await type('@')
      await press('ArrowDown')
      await page.screenshot({ path: join(process.env.SHOTS, `references-${look}-${scheme}.png`) })
      await press('Escape')
      await type(' #note:')
      await page.waitForFunction(() => document.querySelector('.desk-reference-path')?.textContent === 'Notes')
      await page.screenshot({ path: join(process.env.SHOTS, `references-path-${look}-${scheme}.png`) })
    }
}

await browser.close()
await server.close()
console.log(`${checked - failures.length} of ${checked} checks pass`)
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
