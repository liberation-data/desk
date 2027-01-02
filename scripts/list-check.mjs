#!/usr/bin/env node
/*
 * The inset-grouped List laid out in a real browser (desk#616): jsdom does no layout. A phone's settings screen
 * (test/pages/list) at 393 × 852, in every look, light and dark, left to right and right to left, at 100% and at 150%
 * text with the touch ramp, inset and edge to edge. In each:
 *   - every row is at least 44px tall, and none of its words is cut;
 *   - the words of every row start at its start, an address in a right-to-left row too;
 *   - each hairline starts where the row's text starts, not under its leading picture, and runs to the card's end;
 *   - an inset card keeps 16px from the pane's sides and takes the look's corner (--desk-radius); an edge-to-edge list
 *     runs the pane's width, with no corner;
 *   - the chevron sits at the line's end, and points that way: right, or left in right to left;
 *   - the first stop Tab reaches in a list has a focus ring 2px wide;
 *   - lists standing one after another in the Pane, as the README puts them, are 24px apart (a note to the next caption,
 *     a card to it), 12px from the pane's top, while a caption is 8px from its card and a note 8px under it (HIG §2);
 *   - in a window 1280px wide, a card is no wider than --desk-content-max at the text size, centred (HIG §2).
 * And a row that holds a switch, by a mouse and by a finger (touch emulated): a click or a tap on its title, the switch's
 * label, flips the switch exactly once; one on its subtitle, picture or padding flips nothing; and a drag that selects
 * the title's words flips nothing.
 *
 *   npm run check:list    # CHROME=/path/to/chrome to use another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/list', configFile: 'test/pages/list/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 393, height: 852 })
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
let checked = 0
const check = (what, ok, detail = '') => {
  checked++
  if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
}

const RADIUS = { mac: 12, gnome: 12, windows: 8 }

for (const look of ['mac', 'gnome', 'windows']) {
  for (const mode of ['light', 'dark']) {
    for (const rtl of [false, true]) {
      for (const [scale, touch] of [[1, false], [1.5, true]]) {
        for (const inset of [true, false]) {
          const where = `${look} ${mode}${rtl ? ' rtl' : ''} ${scale * 100}%${touch ? ' touch' : ''}${inset ? '' : ' edge to edge'}`
          await page.goto(`${url}?look=${look}&mode=${mode}&rtl=${rtl ? 1 : 0}&scale=${scale}&touch=${touch ? 1 : 0}&inset=${inset ? 1 : 0}`, { waitUntil: 'networkidle0' })
          await page.waitForSelector('.desk-list-row')
          const found = await page.evaluate(() => {
            const rtl = document.documentElement.dir === 'rtl'
            const box = el => el.getBoundingClientRect()
            const start = el => (rtl ? box(el).right : box(el).left)
            const end = el => (rtl ? box(el).left : box(el).right)
            const pane = box(document.querySelector('.desk-pane-body'))
            const rows = [...document.querySelectorAll('.desk-list-row')].map(row => ({
              name: row.textContent.slice(0, 20),
              height: box(row).height,
              cut: [...row.querySelectorAll('.desk-list-title, .desk-list-subtitle, .desk-list-detail, .desk-list-fact-label, .desk-list-fact-value')]
                .filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
                .map(el => el.textContent),
            }))
            const hairlines = [...document.querySelectorAll('.desk-list-item + .desk-list-item .desk-list-main')].map(main => {
              const text = main.querySelector('.desk-list-text')
              const card = main.closest('.desk-list-rows')
              return {
                name: main.textContent.slice(0, 20),
                width: parseFloat(getComputedStyle(main).borderBlockStartWidth),
                fromText: Math.abs(start(main) - start(text)),
                toEnd: Math.abs(end(main) - end(card)) - parseFloat(getComputedStyle(card).borderInlineEndWidth),
              }
            })
            const cards = [...document.querySelectorAll('.desk-list-rows')].map(card => ({
              radius: parseFloat(getComputedStyle(card).borderStartStartRadius),
              before: Math.abs(start(card) - (rtl ? pane.right : pane.left)),
              after: Math.abs(end(card) - (rtl ? pane.left : pane.right)),
            }))
            // Words that take their own direction (an address in a right-to-left row) still start where the row's do.
            const unaligned = [...document.querySelectorAll('.desk-list-text > [dir]')].filter(el => {
              const range = document.createRange()
              range.selectNodeContents(el)
              const words = range.getBoundingClientRect()
              return Math.abs((rtl ? words.right : words.left) - start(el)) > 1
            }).map(el => el.textContent)
            const chevron = document.querySelector('.desk-list-chevron')
            const opens = chevron.closest('.desk-list-row')
            const title = opens.querySelector('.desk-list-title')
            const { a, b } = new DOMMatrix(getComputedStyle(chevron).transform)
            const lists = [...document.querySelectorAll('.desk-list')]
            const gaps = lists.flatMap(list => {
              const caption = list.querySelector('.desk-list-caption')
              const card = list.querySelector('.desk-list-rows')
              const footer = list.querySelector('.desk-list-footer')
              const next = list.nextElementSibling?.querySelector('.desk-list-caption')
              const name = caption?.textContent ?? ''
              return [
                ...(caption ? [{ what: `${name}: caption to its card`, is: box(card).top - box(caption).bottom, want: 8 }] : []),
                ...(footer ? [{ what: `${name}: card to its note`, is: box(footer).top - box(card).bottom, want: 8 }] : []),
                ...(next ? [{ what: `${name}: the list to the next caption`, is: box(next).top - box(footer ?? card).bottom, want: 24 }] : []),
              ]
            })
            gaps.push({ what: "the pane's top to the first caption", is: box(lists[0].querySelector('.desk-list-caption')).top - pane.top, want: 12 })
            return {
              rows,
              gaps,
              unaligned,
              hairlines,
              cards,
              chevronAtEnd: rtl ? box(chevron).right < box(title).left : box(chevron).left > box(title).right,
              // The chevron is a corner of two edges, turned: its tip points along +x when the turn is -45° (a > 0, b < 0).
              chevronPoints: Math.sign(a) * (rtl ? -1 : 1) > 0 && Math.abs(a) > 0.5 && Math.abs(b) > 0.5,
            }
          })
          for (const row of found.rows) {
            check(`${where}: ${row.name} is a finger tall`, row.height >= 44 - 0.5, `${row.height.toFixed(1)}px`)
            check(`${where}: ${row.name} shows its words whole`, row.cut.length === 0, row.cut.join(', '))
          }
          check(`${where}: each row's words start where the row's do`, found.unaligned.length === 0, found.unaligned.join(', '))
          check(`${where}: hairlines were drawn`, found.hairlines.length >= 4, String(found.hairlines.length))
          for (const line of found.hairlines) {
            check(`${where}: the hairline over ${line.name} is one pixel`, line.width === 1, String(line.width))
            check(`${where}: the hairline over ${line.name} starts at its text`, line.fromText < 0.5, `${line.fromText.toFixed(1)}px off`)
            check(`${where}: the hairline over ${line.name} runs to the card's end`, line.toEnd < 0.5, `${line.toEnd.toFixed(1)}px short`)
          }
          for (const card of found.cards) {
            if (inset) {
              check(`${where}: a card takes the look's corner`, Math.abs(card.radius - RADIUS[look]) < 0.5, `${card.radius}px`)
              check(`${where}: a card keeps 16px from the pane's sides`, Math.abs(card.before - 16) < 0.5 && Math.abs(card.after - 16) < 0.5, `${card.before}px, ${card.after}px`)
            } else {
              check(`${where}: an edge-to-edge list has no corner`, card.radius === 0, `${card.radius}px`)
              check(`${where}: an edge-to-edge list runs the pane's width`, card.before < 0.5 && card.after < 0.5, `${card.before}px, ${card.after}px`)
            }
          }
          for (const gap of found.gaps) check(`${where}: ${gap.what} is ${gap.want}px`, Math.abs(gap.is - gap.want) < 0.5, `${gap.is.toFixed(1)}px`)
          check(`${where}: the chevron sits at the line's end`, found.chevronAtEnd)
          check(`${where}: the chevron points along the line`, found.chevronPoints)
        }
      }
    }
  }
  await page.goto(`${url}?look=${look}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-list-row')
  await page.keyboard.press('Tab')
  const ring = await page.evaluate(() => {
    const el = document.activeElement
    const style = getComputedStyle(el)
    return { inList: !!el.closest('.desk-list'), style: style.outlineStyle, width: style.outlineWidth }
  })
  check(`${look}: Tab reaches the list`, ring.inList)
  check(`${look}: the focused stop has a 2px ring`, ring.style === 'solid' && ring.width === '2px', `${ring.style} ${ring.width}`)
}

// A tablet's or a desktop's window: a settings page is no wider than --desk-content-max, centred (HIG §2), inset or not.
await page.setViewport({ width: 1280, height: 800 })
for (const [scale, inset] of [[1, true], [1, false], [1.5, true]]) {
  const where = `1280 wide ${scale * 100}%${inset ? '' : ' edge to edge'}`
  await page.goto(`${url}?scale=${scale}&inset=${inset ? 1 : 0}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-list-row')
  const wide = await page.evaluate(() => {
    const most = parseFloat(getComputedStyle(document.documentElement).fontSize) * 60 * parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--desk-text-scale') || '1')
    const pane = document.querySelector('.desk-pane-body').getBoundingClientRect()
    return [...document.querySelectorAll('.desk-list-rows')].map(card => {
      const b = card.getBoundingClientRect()
      return { width: b.width, most, before: b.left - pane.left, after: pane.right - b.right }
    })
  })
  for (const card of wide) {
    check(`${where}: a card is no wider than the content's most`, card.width <= card.most + 0.5, `${card.width.toFixed(1)}px of ${card.most}px`)
    check(`${where}: a card is centred`, Math.abs(card.before - card.after) < 1, `${card.before.toFixed(1)}px, ${card.after.toFixed(1)}px`)
  }
}

// A press on a row that holds a switch, by a mouse and by a finger: one on its title, the switch's <label>, flips the
// switch exactly once; one on its subtitle, its picture or its padding flips nothing; a drag selecting the title's words
// flips nothing.
for (const touch of [false, true]) {
  const by = touch ? 'a tap' : 'a click'
  await page.setViewport({ width: 393, height: 852, hasTouch: touch, isMobile: touch })
  await page.goto(url, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-list-row')
  const state = () => page.evaluate(() => {
    const row = [...document.querySelectorAll('.desk-list-row')].find(row => row.querySelector('.desk-list-subtitle') && row.querySelector('[role="switch"]'))
    return { on: row.querySelector('[role="switch"]').getAttribute('aria-checked'), selected: String(getSelection()) }
  })
  const spots = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.desk-list-row')].find(row => row.querySelector('.desk-list-subtitle') && row.querySelector('[role="switch"]'))
    const middle = el => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } }
    const box = row.getBoundingClientRect()
    // Across the words themselves, not the box they stand in: a drag over the blank end of a title is a press.
    const across = el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const b = range.getBoundingClientRect()
      return { from: { x: b.left + 2, y: b.top + b.height / 2 }, to: { x: b.right - 2, y: b.top + b.height / 2 } }
    }
    const switchBox = row.querySelector('[role="switch"]').getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'
    return {
      title: middle(row.querySelector('.desk-list-title')),
      subtitle: middle(row.querySelector('.desk-list-subtitle')),
      picture: middle(row.querySelector('.desk-list-leading')),
      padding: { x: rtl ? box.right - 3 : box.left + 3, y: box.top + box.height / 2 },
      'space before the switch': { x: switchBox.left - 4, y: box.top + 4 },
      drag: across(row.querySelector('.desk-list-title')),
    }
  })
  // A finger's tap 4px from the switch is the switch's: the browser moves a tap onto a target that near (touch
  // adjustment), so that spot is a mouse's only.
  for (const part of ['title', 'subtitle', 'picture', 'padding', ...(touch ? [] : ['space before the switch'])]) {
    const before = (await state()).on
    const { x, y } = spots[part]
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await new Promise(resolve => setTimeout(resolve, 50))
    const after = (await state()).on
    if (part === 'title') check(`${by} on a switch row's title flips its switch once`, after !== before, `${before} → ${after}`)
    else check(`${by} on a switch row's ${part} flips nothing`, after === before, `${before} → ${after}`)
    await page.evaluate(() => getSelection().removeAllRanges())
  }
  if (!touch) {
    const before = (await state()).on
    const { from, to } = spots.drag
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
    await new Promise(resolve => setTimeout(resolve, 50))
    const after = await state()
    check("a drag across a switch row's title selects it", after.selected.length > 0)
    check("a drag selecting a switch row's title flips nothing", after.on === before, `${before} → ${after.on}, selected "${after.selected}"`)
    await page.evaluate(() => getSelection().removeAllRanges())
  }
}

await browser.close()
await server.close()
for (const failure of failures) console.error(`list: ${failure}`)
console.log(`list check: ${checked - failures.length} of ${checked} passed (desk#616)`)
process.exit(failures.length ? 1 : 0)
