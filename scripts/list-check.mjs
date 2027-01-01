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
 *   - the first stop Tab reaches in a list has a focus ring 2px wide.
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
            return {
              rows,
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

await browser.close()
await server.close()
for (const failure of failures) console.error(`list: ${failure}`)
console.log(`list check: ${checked - failures.length} of ${checked} passed (desk#616)`)
process.exit(failures.length ? 1 : 0)
