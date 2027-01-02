#!/usr/bin/env node
/*
 * The tab bar (desk#617), laid out in a real browser: jsdom does no layout. On a phone with a notch and a home bar
 * (the safe area set through Chrome's DevTools protocol, as a phone's env(safe-area-inset-*) would be), and without
 * one, at 100% and at 150% with the touch ramp, left to right and right to left: the bar stands clear of the home bar
 * and the sides, is as tall as --desk-tab-bar-height says, each place is a 44px target, a label keeps to one line, and
 * the list under it scrolls its last row clear of it by --desk-tab-bar-room. At 599px it is a bar and at 600px a rail,
 * at the inline start, its list clear of it by --desk-tab-bar-room-start; `layout` forces either way. A phone on its side
 * keeps the bar clear of both notches. No room is kept for a bar in a hidden view, nor once it is gone. In a Desk window
 * the room is that window's: a second window beside it, and the page, keep none, while a toast, fixed to the screen
 * outside every window, still stands above a bar.
 *
 * And Tab down the list, scrolled by the page or by a Pane's body as in a Desk window, under the bar and beside the
 * rail in right to left: each row focused stands wholly clear of the bar (WCAG 2.2 SC 2.4.11, Focus Not Obscured), as
 * the scroll-padding Desk's scrollers take from --desk-tab-bar-room and --desk-tab-bar-room-start keeps it.
 *
 *   npm run check:tabbar    # CHROME=/path/to/chrome to use another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/tabbar', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))
const cdp = await page.createCDPSession()

const PHONE = { top: 59, bottom: 34, left: 0, right: 0 }
const SIDEWAYS = { top: 0, bottom: 21, left: 59, right: 59 }
const NONE = { top: 0, bottom: 0, left: 0, right: 0 }
const runs = [
  { name: 'phone', width: 393, height: 852, insets: PHONE, expect: 'bar' },
  { name: 'phone, dark, gnome', width: 393, height: 852, insets: PHONE, query: 'mode=dark&look=gnome', expect: 'bar' },
  { name: 'phone at 150% with the touch ramp', width: 393, height: 852, insets: PHONE, query: 'scale=1.5&ramp=touch', expect: 'bar' },
  { name: 'phone, long names', width: 393, height: 852, insets: PHONE, query: 'long=1', expect: 'bar' },
  { name: 'phone, right to left', width: 393, height: 852, insets: PHONE, query: 'dir=rtl', expect: 'bar' },
  { name: 'no safe area', width: 393, height: 852, insets: NONE, expect: 'bar' },
  { name: '599px wide', width: 599, height: 800, insets: NONE, expect: 'bar' },
  { name: '600px wide', width: 600, height: 800, insets: NONE, expect: 'rail' },
  { name: 'phone on its side', width: 852, height: 393, insets: SIDEWAYS, expect: 'rail' },
  { name: 'an open fold', width: 841, height: 701, insets: NONE, expect: 'rail' },
  { name: 'an open fold, right to left', width: 841, height: 701, insets: NONE, query: 'dir=rtl', expect: 'rail' },
  { name: 'an open fold, long names at 150%', width: 841, height: 701, insets: NONE, query: 'long=1&scale=1.5&ramp=touch', expect: 'rail' },
  { name: 'wide, layout=bar', width: 1280, height: 800, insets: NONE, query: 'layout=bar', expect: 'bar' },
  { name: 'phone, layout=rail', width: 393, height: 852, insets: PHONE, query: 'layout=rail', expect: 'rail' },
  { name: 'phone on its side, layout=bar', width: 852, height: 393, insets: SIDEWAYS, query: 'layout=bar', expect: 'bar' },
  { name: 'phone on its side, right to left', width: 852, height: 393, insets: SIDEWAYS, query: 'dir=rtl', expect: 'rail' },
  { name: 'phone on its side, five long places at 150%', width: 667, height: 375, insets: SIDEWAYS, query: 'five=1&long=1&scale=1.5&ramp=touch', expect: 'rail' },
  { name: 'phone, five places', width: 320, height: 568, insets: NONE, query: 'five=1', expect: 'bar' },
  { name: 'phone, the bar in a hidden view', width: 393, height: 852, insets: PHONE, query: 'hide=1', expect: 'none' },
  { name: 'an open fold, the rail in a hidden view', width: 841, height: 701, insets: NONE, query: 'hide=1&layout=rail', expect: 'none' },
  { name: 'phone, the bar gone', width: 393, height: 852, insets: PHONE, expect: 'bar', remove: true },
  { name: 'an open fold, the rail gone', width: 841, height: 701, insets: NONE, expect: 'rail', remove: true },
]

const failures = []
for (const run of runs) {
  await page.setViewport({ width: run.width, height: run.height })
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: run.insets })
  await page.goto(`${url}?${run.query ?? ''}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-tab-bar', { visible: run.expect !== 'none' })
  const problems = await page.evaluate(({ insets, expect, remove }) => {
    const found = []
    const bar = document.querySelector('.desk-tab-bar')
    // A length token as the browser works it out: the height of a probe set to it.
    const length = name => {
      const probe = document.body.appendChild(document.createElement('div'))
      probe.style.height = `var(${name})`
      const px = probe.getBoundingClientRect().height
      probe.remove()
      return px
    }
    // No room kept for a bar that isn't drawn: in a view kept hidden, or once it is gone (as when it unmounts).
    const roomless = () => {
      for (const name of ['--desk-tab-bar-room', '--desk-tab-bar-room-start']) if (length(name) !== 0) found.push(`${name} is ${length(name)}px with no bar drawn`)
    }
    if (expect === 'none') {
      roomless()
      return found
    }
    const near = (a, b) => Math.abs(a - b) <= 0.5
    const rtl = getComputedStyle(bar).direction === 'rtl'
    const box = bar.getBoundingClientRect()
    const rail = getComputedStyle(bar.querySelector('.desk-tab-bar-items')).flexDirection === 'column'
    if (rail !== (expect === 'rail')) found.push(`is a ${rail ? 'rail' : 'bar'}, not a ${expect}`)
    const side = Math.max(12, insets.left, insets.right)
    for (const item of bar.querySelectorAll('.desk-tab-bar-item')) {
      const b = item.getBoundingClientRect()
      if (b.width < 44 || b.height < 44) found.push(`${item.textContent} is ${b.width}×${b.height}`)
      const label = item.querySelector('.desk-tab-bar-label')
      const lines = Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight))
      if (lines > (rail ? 2 : 1)) found.push(`${item.textContent} runs to ${lines} lines`)
      if (!rail && label.scrollWidth > label.clientWidth + 0.5 && getComputedStyle(label).textOverflow !== 'ellipsis') found.push(`${item.textContent} is cut without an ellipsis`)
    }
    const rows = [...document.querySelectorAll('.row')]
    if (rail) {
      if (!near(box.top, Math.max(12, insets.top))) found.push(`rail's top at ${box.top}`)
      const start = rtl ? innerWidth - box.right : box.left
      if (!near(start, side)) found.push(`rail ${start}px from its start edge, not ${side}`)
      // A rail taller than the screen allows stops clear of the home bar, and scrolls to its last place.
      const foot = innerHeight - Math.max(12, insets.bottom)
      if (box.bottom > foot + 0.5) found.push(`rail runs to ${box.bottom}, past ${foot}`)
      const final = [...bar.querySelectorAll('.desk-tab-bar-item')].at(-1)
      final.scrollIntoView({ block: 'nearest' })
      if (final.getBoundingClientRect().bottom > box.bottom + 0.5) found.push('the last place cannot be scrolled to')
      bar.scrollTop = 0
      if (length('--desk-tab-bar-room') !== 0) found.push('room kept under a rail')
      // The list's rows begin clear of the rail.
      const row = rows[0].getBoundingClientRect()
      const clear = rtl ? box.left - row.right : row.left - box.right
      if (clear < 0) found.push(`rows run ${-clear}px under the rail`)
    } else {
      const bottom = innerHeight - box.bottom
      if (!near(bottom, Math.max(12, insets.bottom))) found.push(`bar ${bottom}px off the bottom, not ${Math.max(12, insets.bottom)}`)
      if (box.left < side - 0.5 || innerWidth - box.right < side - 0.5) found.push(`bar at ${box.left}–${box.right} of ${innerWidth}`)
      if (!near(box.height, length('--desk-tab-bar-height'))) found.push(`bar ${box.height}px tall, --desk-tab-bar-height ${length('--desk-tab-bar-height')}`)
      if (length('--desk-tab-bar-room-start') !== 0) found.push('room kept beside a bar')
      if (innerWidth >= 1000 && !near((box.left + box.right) / 2, innerWidth / 2)) found.push('wide bar not centred')
      // Scrolled to the end, the last row stands clear of the bar.
      scrollTo(0, document.documentElement.scrollHeight)
      const last = rows.at(-1).getBoundingClientRect()
      if (last.bottom > box.top + 0.5) found.push(`last row ends ${last.bottom - box.top}px under the bar`)
    }
    if (remove) {
      bar.remove()
      roomless()
    }
    return found
  }, { insets: run.insets, expect: run.expect, remove: run.remove })
  if (problems.length) failures.push(`${run.name}: ${problems.join('; ')}`)
}

// In a Desk window: the room is the bar's window's alone; another window and the page keep none; a toast, portalled
// outside every window, stands above a bar and keeps its own place beside a rail.
const scoped = [
  { name: 'a window on a phone, with another', width: 393, height: 852, insets: PHONE, expect: 'bar' },
  { name: 'a window on a phone, with another, layout=rail', width: 393, height: 852, insets: PHONE, query: 'layout=rail', expect: 'rail' },
  { name: 'a window on an open fold, with another', width: 841, height: 701, insets: NONE, expect: 'rail' },
  { name: 'a window on an open fold, with another, layout=bar', width: 841, height: 701, insets: NONE, query: 'layout=bar', expect: 'bar' },
  { name: 'a window on a phone, with another, the bar in a hidden view', width: 393, height: 852, insets: PHONE, query: 'hide=1', expect: 'none' },
  // The toasts at the line's end, clear of a notch on that side only (desk#655): the right, then the left in right to left.
  { name: 'a window on a phone on its side, with another, the notch on the right', width: 852, height: 393, insets: { top: 0, bottom: 21, left: 0, right: 59 }, expect: 'rail' },
  { name: 'a window on a phone on its side, with another, the notch on the left, right to left', width: 852, height: 393, insets: { top: 0, bottom: 21, left: 59, right: 0 }, query: 'dir=rtl', expect: 'rail' },
]
for (const run of scoped) {
  await page.setViewport({ width: run.width, height: run.height })
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: run.insets })
  await page.goto(`${url}?windows=1&${run.query ?? ''}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-tab-bar', { visible: run.expect !== 'none' })
  const problems = await page.evaluate(({ insets, expect }) => {
    const found = []
    const length = (name, within) => {
      const probe = within.appendChild(document.createElement('div'))
      probe.style.height = `var(${name})`
      probe.style.position = 'absolute'
      const px = probe.getBoundingClientRect().height
      probe.remove()
      return px
    }
    const own = document.querySelector('#own .desk-pane-body')
    const other = document.querySelector('#other .desk-body')
    for (const [where, el] of [['the other window', other], ['the page', document.body]])
      for (const name of ['--desk-tab-bar-room', '--desk-tab-bar-room-start']) if (length(name, el) !== 0) found.push(`${name} is ${length(name, el)}px in ${where}`)
    // The stage holds the windows and scrolls them on a narrow screen: its own scroll-padding, as the token isn't its.
    const stage = getComputedStyle(document.querySelector('.desk-stage'))
    const under = parseFloat(stage.scrollPaddingBlockEnd) || 0
    const beside = parseFloat(stage.scrollPaddingInlineStart) || 0
    const kept = expect === 'bar' ? under > 0 && beside === 0 : expect === 'rail' ? under === 0 && beside > 0 : under === 0 && beside === 0
    if (!kept) found.push(`the stage's scroll-padding is ${under}px at the end, ${beside}px at the start`)
    const toast = document.querySelector('.desk-toasts').getBoundingClientRect()
    const rest = innerHeight - Math.max(0, insets.bottom) - 16
    // At the line's end (desk#655): the right, or the left in right to left, 16px in from the safe area on that side.
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl'
    const off = rtl ? toast.left : innerWidth - toast.right
    const due = 16 + (rtl ? insets.left : insets.right)
    if (Math.abs(off - due) > 0.5) found.push(`toasts ${off}px from the ${rtl ? 'left' : 'right'}, not ${due}`)
    if (expect === 'none') {
      for (const name of ['--desk-tab-bar-room', '--desk-tab-bar-room-start']) if (length(name, own) !== 0) found.push(`${name} is ${length(name, own)}px in its window with no bar drawn`)
      if (Math.abs(toast.bottom - rest) > 0.5) found.push(`toast's foot at ${toast.bottom}, not ${rest}, with no bar drawn`)
      return found
    }
    const bar = document.querySelector('.desk-tab-bar').getBoundingClientRect()
    const wanted = length('--desk-tab-bar-inset-bottom', own) + length('--desk-tab-bar-height', own) + 8
    if (expect === 'bar') {
      if (Math.abs(length('--desk-tab-bar-room', own) - wanted) > 0.5) found.push(`its window keeps ${length('--desk-tab-bar-room', own)}px, not ${wanted}`)
      if (toast.bottom > bar.top + 0.5) found.push(`toast's foot at ${toast.bottom}, over the bar from ${bar.top}`)
    } else {
      if (!(length('--desk-tab-bar-room-start', own) > 0)) found.push('its window keeps no room beside the rail')
      if (length('--desk-tab-bar-room', own) !== 0) found.push('its window keeps room under a rail')
      if (Math.abs(toast.bottom - rest) > 0.5) found.push(`toast's foot at ${toast.bottom}, not ${rest}, beside a rail`)
    }
    return found
  }, { insets: run.insets, expect: run.expect })
  if (problems.length) failures.push(`${run.name}: ${problems.join('; ')}`)
}

// Tab down the list from the top: every row focused is wholly clear of the bar or the rail, as Chrome scrolls it in.
const walks = [
  { name: 'Tab down the page under the bar', width: 393, height: 852, insets: PHONE },
  { name: 'Tab down a Pane under the bar', width: 393, height: 852, insets: PHONE, query: 'scroll=pane' },
  { name: 'Tab down the page under the bar at 150% with the touch ramp', width: 393, height: 852, insets: PHONE, query: 'scale=1.5&ramp=touch' },
  { name: 'Tab down a Pane under the bar, phone on its side, layout=bar', width: 852, height: 393, insets: SIDEWAYS, query: 'layout=bar&scroll=pane' },
  { name: 'Tab down the page beside the rail, right to left', width: 841, height: 701, insets: NONE, query: 'dir=rtl' },
  { name: 'Tab down a Pane beside the rail, right to left', width: 841, height: 701, insets: NONE, query: 'dir=rtl&scroll=pane' },
  { name: 'Tab down a Pane beside the rail, phone on its side', width: 852, height: 393, insets: SIDEWAYS, query: 'scroll=pane' },
]
for (const walk of walks) {
  await page.setViewport({ width: walk.width, height: walk.height })
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: walk.insets })
  await page.goto(`${url}?${walk.query ?? ''}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-tab-bar', { visible: true })
  const count = await page.$$eval('.row', rows => rows.length)
  const hidden = []
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab')
    const problem = await page.evaluate(() => {
      const row = document.activeElement
      if (!row?.classList.contains('row')) return `focus on ${row?.tagName}, not a row`
      const r = row.getBoundingClientRect()
      const b = document.querySelector('.desk-tab-bar').getBoundingClientRect()
      const across = Math.min(r.right, b.right) - Math.max(r.left, b.left)
      const down = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)
      return across > 0.5 && down > 0.5 ? `row ${[...document.querySelectorAll('.row')].indexOf(row) + 1} ${Math.round(down)}px under the bar${r.top >= b.top - 0.5 ? ', wholly' : ''}` : undefined
    })
    if (problem) hidden.push(problem)
  }
  if (hidden.length) failures.push(`${walk.name}: ${hidden.length} of ${count} rows focused behind it (${hidden.slice(0, 3).join('; ')}${hidden.length > 3 ? '; …' : ''})`)
}

await browser.close()
await server.close()
for (const failure of failures) console.log(failure)
console.log(`${runs.length + scoped.length + walks.length - failures.length} of ${runs.length + scoped.length + walks.length} tab bars stand where they should, and keep what Tab focuses clear.`)
process.exit(failures.length ? 1 : 0)
