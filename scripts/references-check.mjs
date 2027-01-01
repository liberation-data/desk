#!/usr/bin/env node
/*
 * References typed in a real browser: jsdom has no layout, no undo and no typing of its own. On the references test page
 * (test/pages/references):
 *   - a reference's mark stands exactly over its words, wrapped, scrolled and in one line, to the pixel: the marks' text
 *     drawn alone looks as the field's own does. The caret is in view after a choice;
 *   - the list opens by the sign, inside the window, above a field at its foot, and stays on its side as it changes;
 *   - a choice taken goes in at the caret, sends nothing, and one Undo takes it back whole, one Redo puts it in again;
 *   - the marks stay over their words as the field moves: with the window, with what is before it, at once or by steps, with a
 *     pane that scrolls. A field left alone asks for no frame;
 *   - a copy names its references in this page and puts no key on the clipboard. Part of a name dragged out loses nothing;
 *   - in a modal dialog that is moved by a transform and cuts off what is in it, the list is by its field, whole;
 *   - in a shadow root a button's sign, the list, its place beside the field and what a screen reader is told of it, and the
 *     marks as what is around the host moves;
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
await page.evaluateOnNewDocument(() => addEventListener('error', event => (window.errors ??= []).push(event.message)))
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
const shownAs = () => page.$eval('.desk-reference-panel', one => getComputedStyle(one).visibility)
check('a list with nothing to show yet isn’t seen', (await shownAs()) === 'hidden')
await page.keyboard.press('Enter')
check('Return waits for the list', (await page.evaluate(() => window.sent.length)) === 0)
check('and the list says so at once', (await shownAs()) === 'visible')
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
check('Return with the list open takes the name in full', (await value('chat')) === 'Ask [@reviewer](ref:agent/reviewer) ', await value('chat'))
await press('Enter')
check('and the next sends it, linked', (await page.evaluate(() => window.sent.at(-1))) === 'Ask [@reviewer](ref:agent/reviewer) ', await page.evaluate(() => window.sent.at(-1)))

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

// Nor does any of this change a size: what moves the field, or sets its text otherwise, one by one, in the field and out of it.
const followed = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  const wait = () => new Promise(done => setTimeout(done, 280))
  const marks = field.nextElementSibling
  const at = () => [marks.getBoundingClientRect().left - field.getBoundingClientRect().left, marks.getBoundingClientRect().top - field.getBoundingClientRect().top, getComputedStyle(marks).fontSize === getComputedStyle(field).fontSize ? 0 : 99]
  field.before(Object.assign(document.createElement('b'), { textContent: 'To ' }))
  const beside = field.previousSibling
  place.style.height = '200px'
  field.style.height = '30px'
  await wait()
  const first = at()
  const off = {}
  const look = async (what, change, back) => {
    change()
    await wait()
    off[what] = Math.max(...at().map((one, i) => Math.abs(one - first[i])))
    back()
    await wait()
  }
  for (const focused of [true, false]) {
    if (focused) field.focus()
    else field.blur()
    const as = what => `${what}${focused ? '' : ', nobody in it'}`
    await look(as('words in a line with it'), () => (beside.textContent = 'To whom it may concern '), () => (beside.textContent = 'To '))
    await look(as('a margin'), () => (beside.style.marginRight = '40px'), () => (beside.style.marginRight = ''))
    await look(as('its own place'), () => Object.assign(field.style, { position: 'relative', top: '20px' }), () => Object.assign(field.style, { position: '', top: '' }))
    await look(as('a border'), () => (place.style.borderTop = '30px solid'), () => (place.style.borderTop = ''))
    await look(as('the text size'), () => (field.style.fontSize = '20px'), () => (field.style.fontSize = ''))
  }
  beside.remove()
  return off
})
for (const [what, off] of Object.entries(followed)) check(`the mark goes with a field moved by ${what}`, off <= 1, off)

// And for as long as nothing moves, nothing is asked: no frame, and its type no more than about once a second.
const idle = await page.evaluate(async () => {
  const field = document.querySelector('#plain input')
  const all = {}
  for (const focused of [true, false]) {
    if (focused) field.focus()
    else field.blur()
    await new Promise(done => setTimeout(done, 300))
    const own = { requestAnimationFrame, getComputedStyle }
    const count = { frames: 0, looks: 0 }
    window.requestAnimationFrame = to => (count.frames++, own.requestAnimationFrame.call(window, to))
    window.getComputedStyle = (...of) => (count.looks++, own.getComputedStyle.call(window, ...of))
    await new Promise(done => setTimeout(done, 1500))
    Object.assign(window, own)
    all[focused ? 'in it' : 'nobody in it'] = count
  }
  return all
})
check('a field left as it is asks for no frame', Object.values(idle).every(({ frames }) => frames === 0), idle)
check('and is looked at now and then', Object.values(idle).every(({ looks }) => looks <= 6), idle)

// What moves it by steps is followed on the way, whoever is in it.
const onItsWay = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  place.style.height = '200px'
  const row = Object.assign(document.createElement('div'), { style: 'height: 0; transition: height .4s linear' })
  place.prepend(row)
  await new Promise(done => setTimeout(done, 100))
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  const off = () => Math.abs(middle(field.nextElementSibling.querySelector('.desk-reference-mark')) - middle(field))
  const from = field.getBoundingClientRect().top
  const all = []
  row.style.height = '80px'
  for (let i = 0; i < 4; i++) {
    await new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 70))
    all.push(off())
  }
  const went = field.getBoundingClientRect().top - from
  await new Promise(done => setTimeout(done, 400))
  all.push(off())
  row.remove()
  return [went, ...all]
})
check('the mark goes along with a field on its way', onItsWay[0] > 10 && onItsWay.slice(1).every(one => one <= 4) && onItsWay.at(-1) <= 1, onItsWay)

// What goes on and on elsewhere isn't followed for long, as it moves nothing here.
const aside = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const bar = Object.assign(document.createElement('div'), { style: 'position: absolute; width: 9px; height: 9px' })
  place.append(bar)
  bar.animate([{ opacity: 0 }, { opacity: 1 }], 20_000)
  await new Promise(done => setTimeout(done, 600))
  const own = requestAnimationFrame
  let frames = 0
  window.requestAnimationFrame = to => (frames++, own.call(window, to))
  await new Promise(done => setTimeout(done, 600))
  const drawn = frames
  // The same of one a style sheet starts, which says that it begins.
  const fading = Object.assign(document.createElement('style'), { textContent: '@keyframes fading { to { opacity: .5 } } .fading { animation: fading 600s }' })
  document.head.append(fading)
  bar.className = 'fading'
  await new Promise(done => setTimeout(done, 600))
  frames = 0
  await new Promise(done => setTimeout(done, 600))
  window.requestAnimationFrame = own
  fading.remove()
  bar.remove()
  return Math.max(drawn, frames)
})
check('nor is it followed for what moves elsewhere', aside <= 20, aside)

// A page that writes all the time beside it, in the same place, costs it a look at where it is and no more.
const busy = await page.evaluate(async () => {
  const field = document.querySelector('#plain input')
  const line = field.parentElement.appendChild(document.createElement('p'))
  await new Promise(done => setTimeout(done, 300))
  const own = getComputedStyle
  let looks = 0
  window.getComputedStyle = (...of) => (looks++, own.call(window, ...of))
  for (let i = 0; i < 30; i++) {
    line.textContent = `Word ${i}`
    await new Promise(requestAnimationFrame)
  }
  window.getComputedStyle = own
  line.remove()
  return looks
})
check('nor is its type asked for as a page writes beside it', busy <= 4, busy)

// A look that only a style sheet knows of, which goes by steps: what moves says that it begins.
await page.evaluate(() => {
  const place = document.getElementById('plain')
  place.style.height = '200px'
  place.prepend(Object.assign(document.createElement('p'), { id: 'hovered', textContent: 'Over it' }))
  document.head.append(Object.assign(document.createElement('style'), { id: 'hovering', textContent: '#hovered { height: 20px; margin: 0 0 4px; transition: margin .4s linear } #hovered:hover { margin-bottom: 60px }' }))
})
await page.mouse.move(2, 2)
await new Promise(done => setTimeout(done, 300))
await page.hover('#hovered')
const hovered = await page.$eval('#plain input', async field => {
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  const all = []
  for (let i = 0; i < 6; i++) {
    await new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 70))
    all.push(Math.abs(middle(field.nextElementSibling.querySelector('.desk-reference-mark')) - middle(field)))
  }
  const went = field.getBoundingClientRect().top - document.getElementById('hovered').getBoundingClientRect().bottom
  document.getElementById('hovered').remove()
  document.getElementById('hovering').remove()
  return [went, ...all]
})
check('the mark goes along where only a look is changed', hovered[0] > 40 && hovered.slice(1).every(one => one <= 4) && hovered.at(-1) <= 1, hovered)

// What changes its type and leaves its box as it was, by a class beside it or the words of a style sheet; and what goes in
// steps, standing still for longer than it is looked at. None of it waits for the look of now and then.
const quiet = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  const marks = field.nextElementSibling
  const frame = () => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 60))
  // For longer than it is followed after a change, and short of the next look.
  const still = () => new Promise(done => setTimeout(done, 450))
  const beside = Object.assign(document.createElement('p'), { textContent: 'Beside it' })
  const sheet = Object.assign(document.createElement('style'), { textContent: '.larger ~ input { font-size: 21px }' })
  place.style.height = '200px'
  Object.assign(field.style, { width: '200px', height: '30px' })
  place.prepend(sheet, beside)
  await frame()
  const same = () => getComputedStyle(marks).fontSize === getComputedStyle(field).fontSize && getComputedStyle(field).fontSize
  const all = { before: same() }
  await still()
  beside.className = 'larger'
  await frame()
  all.class = same()
  await still()
  sheet.firstChild.data = '.larger ~ input { font-size: 19px }'
  await frame()
  all.sheet = same()
  sheet.remove()
  beside.remove()
  await frame()
  all.after = same()
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  const from = field.getBoundingClientRect().top
  const moving = place.appendChild(Object.assign(document.createElement('style'), { textContent: '@keyframes in-steps { to { margin-top: 60px } } #plain input { animation: in-steps 1.2s steps(2, end) forwards }' }))
  const steps = []
  for (const at of [650, 620]) {
    await new Promise(done => setTimeout(done, at))
    await frame()
    steps.push([field.getBoundingClientRect().top - from, Math.abs(middle(marks.querySelector('.desk-reference-mark')) - middle(field))])
  }
  moving.remove()
  Object.assign(field.style, { width: '', height: '' })
  return { all, steps }
})
check('the marks take a type that leaves the field its size', quiet.all.class === '21px' && quiet.all.sheet === '19px' && quiet.all.before && quiet.all.before === quiet.all.after, quiet.all)
check('and go with a field that moves in steps', quiet.steps.every(([went, off], i) => went >= 25 * (i + 1) && off <= 1), quiet.steps)

const elsewhere = await page.evaluate(async () => {
  const wait = () => new Promise(done => setTimeout(done, 280))
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  const other = place.parentElement.appendChild(Object.assign(document.createElement('div'), { style: 'position: relative; padding: 9px' }))
  other.append(field)
  await wait()
  const went = field.nextElementSibling?.className
  place.append(field)
  await wait()
  other.remove()
  return [went, field.nextElementSibling?.className, document.querySelectorAll('.desk-reference-marks').length]
})
check('the marks go with a field put elsewhere', elsewhere.slice(0, 2).every(one => one === 'desk-reference-marks'), elsewhere)

// Wrapped otherwise, or each paragraph in its own direction.
await page.$eval('[aria-label="Brief"]', one => (one.style.whiteSpace = 'pre'))
await clear('Brief')
await type('A line much longer than the box it is in is wide, and then some @reviewer now')
await settle()
check('the marks lie over lines that don’t wrap', (await misdrawn('Brief')) < 0.02, await misdrawn('Brief'))
await page.$eval('[aria-label="Brief"]', one => ((one.style.whiteSpace = ''), (one.dir = 'auto')))
await clear('Brief')
await page.evaluate(() => document.execCommand('insertText', false, 'نور\n'))
await type('Ask @reviewer now')
check('and over paragraphs of two directions', (await misdrawn('Brief')) < 0.02, await misdrawn('Brief'))
await page.$eval('[aria-label="Brief"]', one => one.removeAttribute('dir'))

// A field drawn larger or smaller than the page, in a place that is too.
const zoomed = await page.evaluate(async () => {
  const wait = () => new Promise(done => setTimeout(done, 280))
  const off = {}
  for (const field of [document.querySelector('[aria-label="Brief"]'), document.querySelector('#plain input')]) {
    const parent = field.parentElement
    for (const [own, outer, position = ''] of [['1.5', ''], ['0.8', ''], ['', '1.3'], ['1.5', '1.3'], ['1.5', '', 'fixed'], ['', '1.3', 'absolute']]) {
      Object.assign(field.style, { position, ...(position && { left: '30px', bottom: '40px' }) })
      field.style.zoom = own
      parent.style.zoom = outer
      await wait()
      const marks = parent.querySelector('.desk-reference-marks')
      const [a, b] = [field.getBoundingClientRect(), marks.getBoundingClientRect()]
      const border = parseFloat(getComputedStyle(field).borderLeftWidth) * (Number(own) || 1) * (Number(outer) || 1)
      const size = one => parseFloat(getComputedStyle(one).fontSize) * (one.currentCSSZoom ?? 1)
      const pad = parseFloat(getComputedStyle(field).paddingLeft) * (Number(own) || 1) * (Number(outer) || 1)
      const inset = field.localName === 'input' ? Math.abs(b.left - a.left - border - pad) : Math.max(Math.abs(b.left - a.left - border), Math.abs(b.top - a.top - border))
      off[`${field.localName} ${position} ${own || 1} in ${outer || 1}`] = Math.max(inset, Math.abs(size(marks) - size(field)), b.left < a.left - 1 || b.right > a.right + 1 || b.top < a.top - 1 || b.bottom > a.bottom + 1 ? 99 : 0)
    }
    Object.assign(field.style, { zoom: '', position: '', left: '', bottom: '' })
    parent.style.zoom = ''
  }
  await wait()
  return off
})
check('the marks are zoomed with the field', Object.values(zoomed).every(off => off <= 1), zoomed)
await page.$eval('[aria-label="Brief"]', one => (one.style.zoom = '1.5'))
await settle()
check('and break its lines where it does', (await drift('Brief')) <= 1, await drift('Brief'))
await page.$eval('[aria-label="Brief"]', one => (one.style.zoom = ''))

// Hidden, moved meanwhile, and shown again.
const shownAgain = await page.evaluate(async () => {
  const wait = () => new Promise(done => setTimeout(done, 280))
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  window.plain.set('[@Reviewer](ref:agent/reviewer) ')
  await wait()
  const marks = field.nextElementSibling
  const off = () => marks.getBoundingClientRect().top - field.getBoundingClientRect().top
  const before = off()
  field.style.display = 'none'
  await wait()
  const banner = Object.assign(document.createElement('p'), { textContent: 'Not saved' })
  place.prepend(banner)
  field.style.display = ''
  await wait()
  const after = off()
  banner.remove()
  await wait()
  return Math.abs(after - before)
})
check('the marks lie over a field shown again elsewhere', shownAgain <= 1, shownAgain)

// Cut, copied and dragged: a thing named with # stays one, and what a cut takes is what it holds.
const fix = '[#Fix the sign-in page on narrow screens](ref:task/fix-the-sign-in-page-on-narrow-screens)'
const select = (from, to) => page.$eval('[aria-label="Brief"]', (one, from, to) => { one.focus(); one.setSelectionRange(from, to) }, from, to)
await clear('Brief')
await type('Look at #narrow')
await press('Enter')
await type('and more')
await select(12, 50)
await command('Cut')
check('a cut takes the whole of what it touches', (await value('brief')) === 'Look at d more', await value('brief'))
await press('End')
await command('Paste')
check('and a paste brings it all back, named', (await value('brief')) === `Look at d more${fix} an`, await value('brief'))
await command('Undo')
await command('Undo')
check('and two Undos are as before', (await value('brief')) === `Look at ${fix} and more`, await value('brief'))
await select(8, 47)
const from = await page.$eval('.desk-reference-mark', one => { const { left, top } = document.querySelector('[aria-label="Brief"]').nextElementSibling.querySelector('.desk-reference-mark').getClientRects()[0]; return [left + 20, top + 6] })
const box = await (await page.$('[aria-label="Brief"]')).boundingBox()
await page.mouse.move(...from)
await page.mouse.down()
await page.mouse.move(from[0] + 30, from[1] + 20, { steps: 5 })
await page.mouse.move(box.x + 60, box.y + 50, { steps: 5 })
await page.mouse.up()
await settle()
check('a name dragged elsewhere is still one', (await value('brief')).includes(fix), await value('brief'))

// Part of a name dragged out is the letters taken, and the rest stays as words: nothing is lost.
await clear('Brief')
await type('Look at #narrow')
await press('Enter')
await type('and more')
await select(9, 12)
const part = await page.$eval('[aria-label="Brief"]', one => { const { left, top } = one.nextElementSibling.querySelector('.desk-reference-mark').getClientRects()[0]; return [left + 14, top + 6] })
await page.mouse.move(...part)
await page.mouse.down()
await page.mouse.move(part[0] + 30, part[1] + 20, { steps: 5 })
await page.mouse.move(box.x + 60, box.y + 50, { steps: 5 })
await page.mouse.up()
await settle()
const dragged = await value('brief')
check('a part of a name dragged out leaves the rest as words', [...dragged].sort().join('') === [...'Look at #Fix the sign-in page on narrow screens and more'].sort().join('') && !dragged.includes('#Fix'), dragged)

// A page that turns a paste down and types words of its own has those.
await clear('Brief')
await type('Look at #narrow')
await press('Enter')
await command('SelectAll')
await command('Copy')
await press('End')
await page.$eval('[aria-label="Brief"]', one => one.addEventListener('paste', event => (event.preventDefault(), document.execCommand('insertText', false, 'as words')), { once: true }))
await command('Paste')
check('a page’s own words for a paste are what goes in', (await value('brief')) === `Look at ${fix} as words`, await value('brief'))
await page.evaluate(() => {
  window.pasted = []
  document.querySelector('[aria-label="Brief"]').addEventListener('paste', event => (window.pasted = [...event.clipboardData.types].map(type => event.clipboardData.getData(type))), { once: true })
})
await command('Paste')
const pasted = await page.evaluate(() => window.pasted)
check('no key leaves the page with a copy', pasted.length > 1 && !pasted.join().includes('ref:') && pasted.includes('Look at #Fix the sign-in page on narrow screens '), pasted)
check('and the page’s own paste still has it', (await value('brief')).split(fix).length === 3, await value('brief'))

// A phone's keyboard composes every word: the list follows, and a row pressed meanwhile stays chosen.
const input = await page.createCDPSession()
await clear('Message')
await input.send('Input.insertText', { text: 'Hi @' })
for (const text of ['R', 'Re', 'Rev']) await input.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
await settle()
await settle()
check('the list follows a word being composed', (await options()).join() === 'Reviewer', await options())
await page.click('.desk-reference-option')
await settle()
await type('now')
check('and a row pressed meanwhile stays chosen', (await value('chat')) === 'Hi [@Reviewer](ref:agent/reviewer) now', await value('chat'))

// Thousands of people, and a paste that names thousands.
const took = await page.evaluate(() => {
  const place = document.body.appendChild(document.createElement('div'))
  const field = place.appendChild(document.createElement('textarea'))
  const addresses = Array.from({ length: 5000 }, (_, i) => ({ sign: '@', kind: 'person', name: `Person ${i}`, key: `p-${i}` }))
  const many = window.attach(field, addresses)
  field.focus()
  const data = new DataTransfer()
  data.setData('text/plain', Array.from({ length: 20_000 }, (_, i) => `@nobody${i}`).join(' '))
  const start = performance.now()
  field.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: data, bubbles: true, cancelable: true }))
  const time = performance.now() - start
  many.detach()
  place.remove()
  return time
})
check('a long paste is looked through at once', took < 500, took)

// In a modal dialog, which is over everything else.
await page.evaluate(() => {
  const dialog = document.body.appendChild(document.createElement('dialog'))
  dialog.style.cssText = 'height: 300px; width: 400px'
  const place = dialog.appendChild(document.createElement('div'))
  place.style.position = 'relative'
  dialog.showModal()
  window.inDialog = window.another(place)
  place.querySelector('input').focus()
})
await type('@rev')
check('in a modal dialog the list is over it', await page.evaluate(() => {
  const { left, top, width, height } = document.querySelector('.desk-reference-option').getBoundingClientRect()
  return !!document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.desk-reference-option')
}))
await press('Escape')
check('and Escape closes the list, not the dialog', await page.evaluate(() => !document.querySelector('.desk-reference-panel') && document.querySelector('dialog').open))
await page.evaluate(() => {
  window.inDialog.detach()
  document.querySelector('dialog').remove()
})

// Nor do the dialog's own place and edges move the list or cut it off. In one that isn't modal it is in the page, as ever.
for (const how of ['showModal', 'show']) {
  const beside = await page.evaluate(async how => {
    const dialog = document.body.appendChild(document.createElement('dialog'))
    dialog.style.cssText = 'top: 50%; left: 50%; margin: 0; transform: translate(-50%, -50%); height: 90px; width: 300px; overflow: hidden; z-index: 1'
    const place = dialog.appendChild(document.createElement('div'))
    place.style.position = 'relative'
    dialog[how]()
    window.inDialog = window.another(place)
    const field = place.querySelector('input')
    field.focus()
    window.inDialog.start('@')
    await new Promise(done => setTimeout(done, 200))
    const list = document.querySelector('.desk-reference-panel')
    const [a, b] = [field.getBoundingClientRect(), list.getBoundingClientRect()]
    const seen = [b.top + 20, b.bottom - 20].every(y => !!document.elementFromPoint(b.left + 20, y)?.closest('.desk-reference-panel'))
    window.inDialog.detach()
    dialog.remove()
    return [b.top - a.bottom, b.left - a.left, seen, document.querySelectorAll('.desk-reference-panel').length]
  }, how)
  check(`a list in a centred dialog is by its field (${how})`, Math.abs(beside[0]) < 24 && Math.abs(beside[1]) < 24 && beside[2] && beside[3] === 0, beside)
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
  const place = document.body.appendChild(document.createElement('div'))
  place.style.cssText = 'position: fixed; top: 4px; right: 4px; height: 200px'
  const host = place.appendChild(document.createElement('div'))
  const root = host.attachShadow({ mode: 'open' })
  for (const style of document.querySelectorAll('style')) root.append(style.cloneNode(true))
  const pane = root.appendChild(document.createElement('div'))
  pane.style.cssText = 'position: relative; height: 60px; overflow: auto'
  window.inShadow = window.another(pane)
  pane.append(Object.assign(document.createElement('div'), { style: 'height: 200px' }))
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
const told = await page.evaluate(() => [window.shadowField.ariaActiveDescendantElement?.textContent, window.shadowField.ariaControlsElements?.[0]?.getAttribute('role')])
check('and says which is highlighted, out of the shadow root', /^Reviewer/.test(told[0] ?? '') && told[1] === 'listbox', told)
const follows = await page.evaluate(async () => {
  const pane = window.shadowField.parentElement
  const gap = () => document.querySelector('.desk-reference-panel').getBoundingClientRect().top - window.shadowField.getBoundingClientRect().bottom
  const before = gap()
  pane.scrollTop = 20
  await new Promise(done => setTimeout(done, 100))
  return [pane.scrollTop, before, gap()]
})
check('and the list goes with a pane that scrolls in it', follows[0] === 20 && Math.abs(follows[1] - follows[2]) <= 1, follows)
for (let i = 0; i < 5; i++) await press('ArrowLeft')
check('and the list closes as the caret leaves its words', (await options()).length === 0, await options())
const hosted = await page.evaluate(async () => {
  const field = window.shadowField
  window.inShadow.set('[@Reviewer](ref:agent/reviewer) ')
  const host = field.getRootNode().host
  field.parentElement.style.cssText = ''
  const wait = () => new Promise(done => setTimeout(done, 280))
  await wait()
  const middle = one => (one.getBoundingClientRect().top + one.getBoundingClientRect().bottom) / 2
  const off = () => Math.abs(middle(field.nextElementSibling.querySelector('.desk-reference-mark')) - middle(field))
  const all = [off()]
  const banner = Object.assign(document.createElement('p'), { textContent: 'Not saved' })
  host.before(banner)
  await wait()
  all.push(off())
  banner.style.height = '70px'
  await wait()
  all.push(off())
  return all
})
check('and the mark goes with a field whose host is moved', hosted.every(off => off <= 1), hosted)
await page.evaluate(() => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = host.attachShadow({ mode: 'closed' })
  window.another(root)
  root.querySelector('input').focus()
})
await type('@rev')
await press('Enter')
check('and in a closed one Return takes the choice', (await value('another')) === '[@Reviewer](ref:agent/reviewer) ', await value('another'))

const errors = await page.evaluate(() => window.errors ?? [])
check('the page hears of no error', errors.length === 0, [...new Set(errors)])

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
