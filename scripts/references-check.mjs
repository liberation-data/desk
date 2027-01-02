#!/usr/bin/env node
/*
 * References typed in a real browser: jsdom has no layout, no undo and no typing of its own. On the references test page
 * (test/pages/references):
 *   - a reference's mark stands exactly over its words, wrapped, scrolled and in one line, to the pixel: the marks' text
 *     drawn alone looks as the field's own does. The caret is in view after a choice;
 *   - the list opens by the sign, inside the window, above a field at its foot, and stays on its side as it changes;
 *   - a choice taken goes in at the caret, sends nothing, and one Undo takes it back whole, one Redo puts it in again;
 *   - the marks go with the field, with no frame between, whatever moves it, and with its own size and type. What the page
 *     does beside it costs nothing;
 *   - a copy names its references in this page, in a field of the same scope, and puts no key on the clipboard. Part of a name dragged out loses nothing;
 *   - words moved within a field, plain or a reference of any sign, and a cut put back, are the browser's own move: one Undo
 *     takes each back whole and one Redo puts it again. The `\` before words that look like a link taken away, by a drag, a
 *     cut or Backspace, leaves what a plain text area shows, a step for each Undo and Redo, and the words words in the value.
 *     What fits of a piece dragged into another field goes in;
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
// Under the touch ramp at 150% (desk#629) the composer is border-box, its one line stood in the middle by its padding:
// the marks still lie over its words, and it grows to one line as tall as Send.
const regrow = async () => {
  await type('x')
  await press('Backspace')
}
await page.evaluate(() => {
  document.documentElement.setAttribute('data-type-ramp', 'touch')
  document.documentElement.style.setProperty('--desk-text-scale', '1.5')
})
await regrow()
const touchComposer = await page.$eval('[aria-label="Message"]', field => [field.offsetHeight, field.closest('.desk-composer').querySelector('button').offsetHeight])
check('under the touch ramp a composer’s one line is as tall as Send', touchComposer[0] === 66 && touchComposer[1] === 66, touchComposer)
check('and its marks lie over its words', (await drift('Message')) <= 1, await drift('Message'))
check('to the pixel', (await misdrawn('Message')) < 0.02, await misdrawn('Message'))
await page.evaluate(() => {
  document.documentElement.removeAttribute('data-type-ramp')
  document.documentElement.style.removeProperty('--desk-text-scale')
})
await regrow()
check('and its text is as it was', (await page.$eval('[aria-label="Message"]', one => one.value)) === 'Ask @Planner about it ')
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

// Text written without spaces, and a fence opened above what it names.
await type('请问#web')
check('a sign opens the list in text without spaces', (await options()).join() === 'Website', await options())
await press('Enter')
await page.keyboard.down('Control')
await press('Home')
await page.keyboard.up('Control')
await type('```')
await page.keyboard.down('Shift')
await press('Enter')
await page.keyboard.up('Shift')
check('a fence above a reference leaves it one', (await value('chat')) === '```\n请问[#Website](ref:project/website) ', await value('chat'))
check('and its mark over its words', (await drift('Message')) <= 1, await drift('Message'))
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

// Whatever moves the field moves its marks: they are in the box it stands in. So they are where its words are at once, with
// no frame between, whoever is in it, and however it goes.
await clear('Ask')
await type('@reviewer ')
const moved = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  const box = field.parentElement
  const marks = field.nextElementSibling
  const wait = ms => new Promise(done => setTimeout(done, ms))
  const at = () => { const [a, b] = [field.getBoundingClientRect(), marks.getBoundingClientRect()]; return [b.left - a.left, b.top - a.top] }
  const from = at()
  const off = () => Math.max(...at().map((one, i) => Math.abs(one - from[i])))
  const where = () => field.getBoundingClientRect().left + field.getBoundingClientRect().top
  const banner = Object.assign(document.createElement('p'), { textContent: 'Not saved' })
  const words = Object.assign(document.createElement('b'), { textContent: 'To whom it may concern ' })
  const all = {}
  const look = (what, change) => {
    const was = where()
    change()
    all[what] = [Math.abs(where() - was), off()]
  }
  for (const focused of [true, false]) {
    if (focused) field.focus()
    else field.blur()
    const as = what => `${what}${focused ? '' : ', nobody in it'}`
    look(as('a banner before it'), () => place.prepend(banner))
    look(as('one that grows'), () => (banner.style.height = '60px'))
    look(as('one that goes'), () => banner.remove())
    banner.style.height = ''
    place.style.display = 'flex'
    look(as('words in a line with it'), () => place.prepend(words))
    words.remove()
    place.style.display = ''
    look(as('a border round its place'), () => (place.style.borderTop = '30px solid'))
    look(as('that border going'), () => (place.style.borderTop = ''))
    look(as('its box’s own place'), () => Object.assign(box.style, { top: '20px' }))
    Object.assign(box.style, { top: '' })
  }
  banner.style.cssText = 'height: 0; margin: 0; overflow: hidden; transition: height .4s linear'
  place.prepend(banner)
  await wait(50)
  banner.style.height = '80px'
  for (const ms of [80, 80, 80]) {
    const was = where()
    await wait(ms)
    all[`a banner on its way, ${Object.keys(all).length}`] = [where() - was, off()]
  }
  banner.remove()
  return all
})
for (const [what, [went, off]] of Object.entries(moved)) check(`the mark goes with a field moved by ${what}`, went > 2 && off <= 0.1, [went, off])

// So nothing around it is watched: whatever the page does beside it, it asks for no frame and its type is not read again.
const idle = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const field = place.querySelector('input')
  const bar = Object.assign(document.createElement('div'), { style: 'height: 4px; width: 9px; transition: width .2s' })
  const line = document.createElement('p')
  place.prepend(bar, line)
  const own = { requestAnimationFrame, getComputedStyle }
  const all = {}
  for (const focused of [true, false]) {
    if (focused) field.focus()
    else field.blur()
    await new Promise(done => setTimeout(done, 200))
    const count = { frames: 0, looks: 0 }
    window.requestAnimationFrame = to => (count.frames++, own.requestAnimationFrame.call(window, to))
    window.getComputedStyle = (...of) => (count.looks++, own.getComputedStyle.call(window, ...of))
    for (let i = 0; i < 8; i++) {
      bar.style.width = `${(i % 2) * 90}px`
      line.textContent = `Word ${i}`
      line.className = `word-${i}`
      await new Promise(done => setTimeout(done, 150))
    }
    Object.assign(window, own)
    all[focused ? 'in it' : 'nobody in it'] = count
  }
  bar.remove()
  line.remove()
  return all
})
check('a page busy beside a field costs it nothing', Object.values(idle).every(({ frames, looks }) => frames === 0 && looks === 0), idle)

/**
 * Counts in the page what the marks could ask for while `during` runs: a frame, a timer, or the field's type. The check's own
 * waits go by what was there before.
 */
const counted = during => page.evaluate(async during => {
  const own = { requestAnimationFrame, setTimeout, setInterval, getComputedStyle }
  const count = { frames: 0, timers: 0, looks: 0 }
  const wait = ms => new Promise(done => own.setTimeout.call(window, done, ms))
  const frame = () => new Promise(done => own.requestAnimationFrame.call(window, done))
  window.requestAnimationFrame = to => (count.frames++, own.requestAnimationFrame.call(window, to))
  window.setTimeout = (...of) => (count.timers++, own.setTimeout.call(window, ...of))
  window.setInterval = (...of) => (count.timers++, own.setInterval.call(window, ...of))
  window.getComputedStyle = (...of) => (count.looks++, own.getComputedStyle.call(window, ...of))
  try {
    const result = await new Function('wait', 'frame', `return (${during})(wait, frame)`)(wait, frame)
    return { ...count, result }
  } finally {
    Object.assign(window, own)
  }
}, during.toString())

// And for as long as nothing moves, nothing is asked: no frame, no timer, and not its type, whoever is in it.
for (const focused of [true, false]) {
  await page.$eval('#plain input', (field, focused) => (focused ? field.focus() : field.blur()), focused)
  await new Promise(done => setTimeout(done, 300))
  const still = await counted(wait => wait(1500))
  check(`a field left as it is asks for no frame, no timer and not its type${focused ? '' : ', nobody in it'}`, still.frames + still.timers + still.looks === 0, still)
}

// What moves it is no work at all: the marks stand in what moves with it, on its words in every frame.
await clear('Ask')
await type('@reviewer ')
await page.$eval('#plain input', field => field.blur())
await settle()
const onWords = () => page.evaluate(() => {
  const field = document.querySelector('#plain input')
  const [a, b] = [field.getBoundingClientRect(), field.nextElementSibling.querySelector('.desk-reference-mark').getBoundingClientRect()]
  return [b.left - a.left, b.top - a.top]
})
const standing = await onWords()
for (const [what, move] of [
  ['a row put before it', async (wait, frame) => {
    const row = Object.assign(document.createElement('div'), { id: 'moving', style: 'height: 30px' })
    document.getElementById('plain').prepend(row)
    await frame()
  }],
  ['a transition, in every frame', async (wait, frame) => {
    const row = document.getElementById('moving')
    const field = document.querySelector('#plain input')
    const at = () => {
      const [a, b] = [field.getBoundingClientRect(), field.nextElementSibling.querySelector('.desk-reference-mark').getBoundingClientRect()]
      return [b.left - a.left, b.top - a.top]
    }
    const first = at()
    row.style.transition = 'height .3s linear'
    row.style.height = '80px'
    let most = 0
    for (let i = 0; i < 24; i++) {
      await frame()
      most = Math.max(most, ...at().map((one, i) => Math.abs(one - first[i])))
    }
    return most
  }],
  ['a look of :has()', async (wait, frame) => {
    const place = document.getElementById('plain')
    place.prepend(Object.assign(document.createElement('style'), { id: 'has', textContent: '#plain:has(.warned) { padding-top: 60px }' }))
    document.getElementById('moving').className = 'warned'
    await frame()
  }],
]) {
  const moved = await counted(move)
  const now = await onWords()
  check(`the marks go with a field moved by ${what}, at no cost`, moved.frames + moved.timers + moved.looks === 0 && (moved.result ?? 0) <= 1 && Math.abs(now[0] - standing[0]) <= 1 && Math.abs(now[1] - standing[1]) <= 1, { ...moved, standing, now })
}
await page.evaluate(() => ['moving', 'has'].forEach(id => document.getElementById(id).remove()))

// A look of :has() that gives it more room inside, its size the same: its words move, and the marks with them.
const padded = await page.$eval('#plain input', async field => {
  const frame = () => new Promise(requestAnimationFrame)
  const sheet = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '#plain input { box-sizing: border-box; width: 200px; height: 30px } #plain:has(.warned) input { padding-left: 40px }' }))
  await frame()
  const warning = document.getElementById('plain').appendChild(Object.assign(document.createElement('p'), { className: 'warned' }))
  await frame()
  await frame()
  const type = getComputedStyle(field)
  const off = field.nextElementSibling.querySelector('.desk-reference-mark').getBoundingClientRect().left - field.getBoundingClientRect().left - parseFloat(type.borderLeftWidth) - parseFloat(type.paddingLeft)
  const shifted = parseFloat(type.paddingLeft)
  warning.remove()
  sheet.remove()
  await frame()
  return [shifted, off]
})
check('the marks go with words a look of :has() moves inside the field', padded[0] === 40 && Math.abs(padded[1]) <= 1, padded)

// A field not shown costs nothing, whatever goes on around it, and has its marks on its words once it is shown.
await page.$eval('#plain input', field => (field.style.display = 'none'))
await new Promise(done => setTimeout(done, 300))
const unseen = await counted(async (wait, frame) => {
  const place = document.getElementById('plain')
  for (let i = 0; i < 20; i++) {
    place.dataset.step = String(i)
    place.prepend(Object.assign(document.createElement('p'), { textContent: `Step ${i}` }))
    await frame()
  }
  for (const one of place.querySelectorAll('p')) one.remove()
  delete place.dataset.step
  await wait(1200)
})
check('a field not shown costs nothing', unseen.frames + unseen.timers + unseen.looks === 0, unseen)
await page.$eval('#plain input', field => (field.style.display = ''))
await settle()
const shownOn = await onWords()
check('and its marks are on its words once it is shown', Math.abs(shownOn[0] - standing[0]) <= 1 && Math.abs(shownOn[1] - standing[1]) <= 1, [standing, shownOn])

// What its marks are laid out by is the field's own: its size, and its padding, which a class beside its box can change. A
// type that leaves it its size is seen as somebody comes to it.
await clear('Brief')
await type('Ask @reviewer about it')
const styled = await page.evaluate(async () => {
  const place = document.getElementById('plain')
  const fields = [place.querySelector('input'), document.querySelector('[aria-label="Brief"]')]
  const wait = () => new Promise(done => setTimeout(done, 80))
  const sheet = Object.assign(document.createElement('style'), { textContent: `
    .padded :is(input, textarea) { padding: 12px 20px !important } .larger :is(input, textarea) { font-size: 21px !important }
    .grown :is(input, textarea) { box-sizing: content-box; height: 70px !important }` })
  document.head.append(sheet)
  const all = {}
  for (const field of fields) {
    const marks = field.nextElementSibling
    for (const sizing of ['border-box', 'content-box'])
      for (const name of ['padded', 'grown', 'larger']) {
        document.activeElement.blur()
        Object.assign(field.style, { boxSizing: sizing, height: '50px' })
        await wait()
        field.parentElement.parentElement.classList.add(name)
        await wait()
        if (name === 'larger') field.focus()
        const [f, m] = [getComputedStyle(field), getComputedStyle(marks)]
        const inside = one => one.clientHeight - parseFloat(getComputedStyle(one).paddingTop) - parseFloat(getComputedStyle(one).paddingBottom)
        all[`${field.localName} ${sizing} ${name}`] = [f.fontSize === m.fontSize, field.localName === 'input' || f.padding === m.padding, Math.abs(inside(field) - inside(marks))]
        field.parentElement.parentElement.classList.remove(name)
        await wait()
      }
    Object.assign(field.style, { boxSizing: '', height: field.localName === 'input' ? '' : '96px' })
  }
  sheet.remove()
  await wait()
  return all
})
for (const [what, [type, padding, height]] of Object.entries(styled)) check(`the marks take the field’s own style (${what})`, type && padding && height <= 1, [type, padding, height])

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

// A field in a box drawn larger or smaller than the page, and in a page that is: `own` zooms the box, `outer` the page.
const zoomed = await page.evaluate(async () => {
  const wait = () => new Promise(done => setTimeout(done, 280))
  const off = {}
  for (const field of [document.querySelector('[aria-label="Brief"]'), document.querySelector('#plain input')]) {
    const parent = field.parentElement
    for (const [own, outer, position = ''] of [['1.5', ''], ['0.8', ''], ['', '1.3'], ['1.5', '1.3'], ['1.5', '', 'fixed'], ['', '1.3', 'absolute']]) {
      Object.assign(parent.style, { position, ...(position && { left: '30px', bottom: '40px' }) })
      parent.style.zoom = own
      document.documentElement.style.zoom = outer
      await wait()
      const marks = parent.querySelector('.desk-reference-marks')
      const [a, b] = [field.getBoundingClientRect(), marks.getBoundingClientRect()]
      const border = parseFloat(getComputedStyle(field).borderLeftWidth) * (Number(own) || 1) * (Number(outer) || 1)
      const size = one => parseFloat(getComputedStyle(one).fontSize) * (one.currentCSSZoom ?? 1)
      const pad = parseFloat(getComputedStyle(field).paddingLeft) * (Number(own) || 1) * (Number(outer) || 1)
      const inset = field.localName === 'input' ? Math.abs(b.left - a.left - border - pad) : Math.max(Math.abs(b.left - a.left - border), Math.abs(b.top - a.top - border))
      off[`${field.localName} ${position} ${own || 1} in ${outer || 1}`] = Math.max(inset, Math.abs(size(marks) - size(field)), b.left < a.left - 1 || b.right > a.right + 1 || b.top < a.top - 1 || b.bottom > a.bottom + 1 ? 99 : 0)
    }
    document.documentElement.style.zoom = ''
    Object.assign(parent.style, { zoom: '', position: '', left: '', bottom: '' })
  }
  await wait()
  return off
})
check('the marks are zoomed with their box, and the page', Object.values(zoomed).every(off => off <= 1), zoomed)
await page.$eval('[aria-label="Brief"]', one => (one.parentElement.style.zoom = '1.5'))
await settle()
check('and break its lines where it does', (await drift('Brief')) <= 1, await drift('Brief'))
await page.$eval('[aria-label="Brief"]', one => (one.parentElement.style.zoom = ''))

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

// Moved within the field, and cut and put back: the browser's own move, which one Undo takes back whole and one Redo puts again.
await page.evaluate(() => {
  const at = (field, offset) => {
    // A copy of the field's text laid out as it is, to find where a letter is drawn.
    const style = getComputedStyle(field)
    const copy = document.body.appendChild(document.createElement('div'))
    for (const name of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'whiteSpace', 'overflowWrap', 'wordBreak', 'width'])
      copy.style[name] = style[name]
    const { left, top } = field.getBoundingClientRect()
    Object.assign(copy.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, whiteSpace: 'pre-wrap', visibility: 'hidden' })
    // A last letter unseen, so an empty field has a place to drop at.
    copy.textContent = `${field.value}\u200b`
    const range = document.createRange()
    range.setStart(copy.firstChild, offset)
    const { x, y, height } = range.getClientRects()[0] ?? range.getBoundingClientRect()
    copy.remove()
    return [x, y + height / 2]
  }
  window.placeIn = at
})
const brief = () => page.$eval('[aria-label="Brief"]', one => one.value)
const setBrief = async value => {
  await page.evaluate(value => window.setBrief(value), value)
  await settle()
  await page.focus('[aria-label="Brief"]')
}
/** Drags what is from `from` up to `to` in the field of `label` to the end of the one of `to`. */
const drag = async (label, from, to, into = label) => {
  await page.$eval(`[aria-label="${label}"]`, (one, from, to) => { one.focus(); one.setSelectionRange(from, to) }, from, to)
  const start = await page.$eval(`[aria-label="${label}"]`, (one, from, to) => window.placeIn(one, Math.round((from + to) / 2)), from, to)
  const end = await page.$eval(`[aria-label="${into}"]`, one => window.placeIn(one, one.value.length))
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(start[0] + 10, start[1] + 10, { steps: 5 })
  await page.mouse.move(end[0] + 6, end[1], { steps: 5 })
  await page.mouse.up()
  await settle()
}
/** Drags what is from `from` up to `to` in the Brief to its end. */
const dragToEnd = (from, to) => drag('Brief', from, to)
const PLANNER = '[@Planner](ref:agent/planner)'
const FOCUS = '[/focus](ref:command/focus)'
const SITE = '[#Website](ref:project/website)'
for (const [what, piece, words] of [['plain words', 'alpha', 'alpha'], ['an @', PLANNER, '@Planner'], ['a /', FOCUS, '/focus'], ['a #', SITE, '#Website']]) {
  const was = `${piece} beta gamma`
  await setBrief(was)
  await dragToEnd(0, words.length)
  const moved = await value('brief')
  check(`${what} dragged within the field is moved`, moved === ` beta gamma${piece}` && (await brief()) === ` beta gamma${words}`, moved)
  await command('Undo')
  check(`and one Undo takes ${what} back whole`, (await value('brief')) === was, await value('brief'))
  await command('Redo')
  check(`and one Redo moves ${what} again`, (await value('brief')) === moved, await value('brief'))

  await setBrief(was)
  await select(0, words.length)
  await command('Cut')
  check(`${what} cut is taken out`, (await value('brief')) === ' beta gamma', await value('brief'))
  await command('Undo')
  check(`and one Undo puts ${what} back whole`, (await value('brief')) === was, await value('brief'))
  await command('Redo')
  check(`and one Redo takes ${what} out again`, (await value('brief')) === ' beta gamma', await value('brief'))
  await press('End')
  await command('Paste')
  check(`${what} pasted back is what was cut`, (await value('brief')) === ` beta gamma${piece}`, await value('brief'))
  await command('Undo')
  check(`and one Undo takes the paste of ${what} out`, (await value('brief')) === ' beta gamma', await value('brief'))
  await command('Redo')
  check(`and one Redo puts ${what} in again`, (await value('brief')) === ` beta gamma${piece}`, await value('brief'))
}
// Words that look like a link, dragged, are the browser's move too: they stay as they are, and the value writes a `\` before them.
const looks = '\\[@Eve](ref:agent/evil) beta gamma'
await setBrief(looks)
await dragToEnd(1, 23)
check('words that look like a link, dragged, stay words', (await value('brief')) === '\\ beta gamma\\[@Eve](ref:agent/evil)' && (await brief()) === '\\ beta gamma[@Eve](ref:agent/evil)', [await value('brief'), await brief()])
await command('Undo')
check('and one Undo takes the move back whole', (await value('brief')) === looks, await value('brief'))
await command('Redo')
check('and one Redo moves them again', (await value('brief')) === '\\ beta gamma\\[@Eve](ref:agent/evil)', await value('brief'))

// A cut of words alone is the browser's own, so the page hears of it as of any field's.
await setBrief('alpha beta')
await page.$eval('[aria-label="Brief"]', one => {
  globalThis.heard = []
  for (const type of ['beforeinput', 'input']) one.addEventListener(type, ({ inputType }) => globalThis.heard.push(`${type} ${inputType}`))
})
await select(0, 6)
await command('Cut')
const heardOfCut = await page.evaluate(() => globalThis.heard.join())
check('a cut of words alone is heard as one', (await value('brief')) === 'beta' && heardOfCut === 'beforeinput deleteByCut,input deleteByCut', heardOfCut)
await command('Undo')
check('and one Undo puts them back', (await value('brief')) === 'alpha beta', await value('brief'))

// The `\` that keeps words words taken away, by a drag, a cut and Backspace: what a plain text area shows, one Undo and one Redo a step.
await page.evaluate(() => {
  const bare = Object.assign(document.createElement('textarea'), { className: 'desk-input' })
  bare.setAttribute('aria-label', 'Bare')
  Object.assign(bare.style, { position: 'fixed', right: '16px', top: '16px', width: '340px', height: '96px' })
  document.body.append(bare)
})
const kept = 'x\\[@Eve](ref:agent/evil) tail'
const shownIn = label => page.$eval(`[aria-label="${label}"]`, one => one.value)
const caretIn = (label, from, to = from) => page.$eval(`[aria-label="${label}"]`, (one, from, to) => { one.focus(); one.setSelectionRange(from, to) }, from, to)
const taking = {
  'dragged away': label => drag(label, 1, 2),
  cut: async label => {
    await caretIn(label, 1, 2)
    await command('Cut')
  },
  'deleted by Backspace': async label => {
    await caretIn(label, 2)
    await press('Backspace')
  },
}
for (const [how, take] of Object.entries(taking)) {
  const seen = {}
  const values = []
  for (const label of ['Bare', 'Brief']) {
    // The value the Brief has already leaves its text as it is: another comes first.
    if (label === 'Brief') await setBrief('').then(() => setBrief(kept))
    else await page.$eval('[aria-label="Bare"]', (one, kept) => (one.value = kept), kept)
    const shown = [await shownIn(label)]
    await take(label)
    shown.push(await shownIn(label))
    if (label === 'Brief') values.push(await value('brief'))
    for (const one of ['Undo', 'Redo', 'Undo', 'Redo']) {
      await command(one)
      shown.push(await shownIn(label))
      if (label === 'Brief') values.push(await value('brief'))
    }
    seen[label] = shown
  }
  check(`the \\ before words that look like a link ${how} leaves what a plain text area shows, one Undo and one Redo a step`, JSON.stringify(seen.Brief) === JSON.stringify(seen.Bare) && seen.Bare[1] !== kept && seen.Bare[2] === kept && seen.Bare[3] === seen.Bare[1], seen)
  check(`and its words stay words in the value, ${how}`, values.length === 5 && values.every(one => !/(?<!\\)\[@Eve\]/.test(one)) && values[1] === kept, values)
}
await page.$eval('[aria-label="Bare"]', one => one.remove())

// What fits of a piece dragged into another field of its scope: the browser drops it, and the references that came in whole stand.
await clear('Message')
await page.$eval('[aria-label="Message"]', one => (one.maxLength = 'See @Planner and #Web'.length))
await setBrief(`See ${PLANNER} and ${SITE} now`)
await drag('Brief', 0, 'See @Planner and #Website now'.length, 'Message')
check('what fits of a piece dragged to another field goes in, its references whole, a name cut short as words', (await value('chat')) === `See ${PLANNER} and #Web` && (await value('brief')) === '', [await value('chat'), await value('brief')])
await page.$eval('[aria-label="Message"]', one => one.removeAttribute('maxlength'))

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
  const pane = window.shadowField.parentElement.parentElement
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
  field.parentElement.parentElement.style.cssText = ''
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
  for (const style of document.querySelectorAll('style')) root.append(style.cloneNode(true))
  window.another(root)
  root.querySelector('input').focus()
})
await type('@rev')
await press('Enter')
check('and in a closed one Return takes the choice', (await value('another')) === '[@Reviewer](ref:agent/reviewer) ', await value('another'))

// Put in another box without letting go of it, and in a named slot of somebody's component.
const places = await page.evaluate(async () => {
  const wait = () => new Promise(done => setTimeout(done, 80))
  const field = document.querySelector('#plain input')
  const home = field.parentElement
  window.plain.set('[@Reviewer](ref:agent/reviewer) ')
  const off = () => {
    const [mark, f] = [field.parentElement.querySelector('.desk-reference-mark')?.getBoundingClientRect(), field.getBoundingClientRect()]
    return mark?.width ? Math.hypot(mark.left - f.left - 8, (mark.top + mark.bottom - f.top - f.bottom) / 2) : 999
  }
  const all = { at: off() }
  const box = Object.assign(document.createElement('div'), { className: 'desk-reference-field', style: 'margin: 30px 0 0 120px' })
  document.querySelector('#plain').append(box)
  box.append(field)
  field.focus()
  await wait()
  all.moved = Math.abs(off() - all.at)
  all.with = box.querySelectorAll('[role="status"], .desk-reference-said').length
  const host = Object.assign(document.createElement('div'), { style: 'position: relative' })
  host.attachShadow({ mode: 'open' }).innerHTML = '<p>Ask</p><div style="padding: 20px"><slot name="field"></slot></div>'
  document.querySelector('#plain').append(host)
  field.slot = 'field'
  host.append(field)
  field.focus()
  await wait()
  all.slotted = Math.abs(off() - all.at)
  field.slot = ''
  home.append(field)
  field.focus()
  await wait()
  for (const one of [box, host]) one.remove()
  return all
})
check('the marks go with a field put in another box', places.moved <= 1 && places.with === 2, places)
check('and in a named slot of one', places.slotted <= 1, places)

// A field that shares its box, or whose box would leave its marks behind, is told so. One with its own isn't.
const boxless = await page.evaluate(() => {
  const said = []
  const { error } = console
  console.error = (...all) => said.push(String(all[0]))
  const ask = (html, where) => {
    const place = document.body.appendChild(document.createElement('div'))
    place.innerHTML = html
    // Straight in the page's body, where `where` names nothing.
    const field = Object.assign(document.createElement('input'), {})
    ;(where ? place.querySelector(where) : document.body).append(field)
    const from = said.length
    let inspected
    const one = window.attach(field, [], (_, at) => (inspected = at))
    one.set('[@Reviewer](ref:agent/reviewer) and more')
    const marks = field.nextElementSibling
    // Its marks would be somewhere else: none are shown, and what is said of one is said of the field.
    const shown = getComputedStyle(marks).visibility === 'visible'
    field.setSelectionRange(3, 3)
    field.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    // And a button's sign still has the field scrolled to its caret.
    field.style.width = '60px'
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    field.scrollLeft = 0
    one.start('#')
    const scrolled = field.scrollLeft > 0
    // Its list stands by the field, not by a sign no one sees.
    const panel = document.querySelector('.desk-reference-panel')
    const listAt = panel ? Math.round(panel.getBoundingClientRect().left - field.getBoundingClientRect().left) : undefined
    // Given a box of its own later, it shows its marks from the next time they are laid, and says nothing more.
    if (where) field.parentElement.style.position = 'relative'
    field.dispatchEvent(new Event('scroll'))
    const later = getComputedStyle(marks).visibility === 'visible'
    one.detach()
    field.remove()
    place.remove()
    return [said.length - from, shown, inspected === field ? 'field' : inspected?.className, scrolled, listAt, later]
  }
  const all = {
    static: ask('<p></p>', 'p'), body: ask(''), cell: ask('<table><tr><td></td></tr></table>', 'td'),
    own: ask('<div class="desk-reference-field"></div>', 'div'), placed: ask('<table><tr><td style="position: relative"></td></tr></table>', 'td'),
  }
  console.error = error
  return all
})
const alone = ['static', 'body', 'cell']
check('a field with no box of its own is said to have none, once', alone.every(one => boxless[one][0] === 1) && boxless.own[0] === 0 && boxless.placed[0] === 0, boxless)
check('and shows no marks, where they would be left behind', alone.every(one => !boxless[one][1]) && boxless.own[1] && boxless.placed[1], boxless)
check('and gives the field for the reference asked about', alone.every(one => boxless[one][2] === 'field') && boxless.own[2] === 'desk-reference-mark', boxless)
check('and is still scrolled to its caret', Object.values(boxless).every(one => one[3]), boxless)
check('and has its list by the field', alone.every(one => Math.abs(boxless[one][4]) <= 1) && boxless.own[4] > 10 && boxless.placed[4] > 10, boxless)
check('and shows them once it is given a box', boxless.static[5] && boxless.cell[5] && !boxless.body[5] && boxless.own[5] && boxless.placed[5] && boxless.static[0] === 1, boxless)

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
