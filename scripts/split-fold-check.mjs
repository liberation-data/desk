#!/usr/bin/env node
/*
 * A split at an open folding phone's hinge, in a real browser (desk#613): jsdom has no layout, and where the panes land
 * is the whole point. On the test page (test/pages/split-fold) one Split fills the page, sometimes after a column that
 * keeps it off the viewport's edge, and the host sets the fold tokens on the root, in px from the viewport, as the
 * Viewport Segments API and Jetpack give them. First the whole matrix, every cell of orientation × at × direction ×
 * where the hinge is × measured or not × tokens set, unset or changed after it drew (see below); then the cases it
 * doesn't cover. Each time the panes meet the hinge exactly and leave its width empty:
 *   - side by side, at the start and at the end, left to right and right to left (a hinge is where it is, so in
 *     right-to-left the side panel at the start is the one on the right);
 *   - one above the other, at a horizontal hinge;
 *   - a Split that starts after a sidebar, so the fold is measured from the viewport, not from the Split;
 *   - tokens the host sets or changes after it drew, with no resize;
 *   - a hinge with no width keeps the 1px line over the crease; one with width leaves the strip empty;
 *   - no tokens: drawn at its size, with the 1px line and no handle, as a fixed split;
 *   - fixed with a gap, the strip that wide; a gap on a split that moves, ignored;
 *   - a hinge outside the split (before it, past its end, or across its end): drawn at its size, with its line;
 *   - a window frame moved with no resize: the panes follow the hinge;
 *   - in a sheet that slides in and in a wizard's step: measured again as the entrance ends.
 *
 *   npm run check:split-fold    # CHROME=/path/to/chrome for another browser
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

const server = await createServer({ root: 'test/pages/split-fold', configFile: 'test/pages/split-fold/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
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

/** The boxes of the side panel, the edge and the other panel, in viewport px, and whether the edge is a handle. */
async function open(query, viewport) {
  await page.setViewport(viewport)
  await page.goto(`${url}?${query}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-split')
  return boxes()
}
const boxes = () =>
  page.evaluate(() => {
    const box = selector => {
      const r = document.querySelector(selector).getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }
    }
    return {
      side: box('.desk-split-panel[data-side]'),
      edge: box('.desk-split-edge'),
      main: box('.desk-split-panel:not([data-side])'),
      handle: document.querySelector('[role="separator"]') !== null,
      // The line over the hinge, across the way the panes are laid out.
      line: (() => {
        const after = getComputedStyle(document.querySelector('.desk-split-edge'), '::after')
        return after.content === 'none' ? null : parseFloat(document.querySelector('.desk-split')?.dataset.orientation === 'vertical' ? after.height : after.width)
      })(),
    }
  })
const next = () => new Promise(done => setTimeout(done, 50))
const same = (a, b) => Math.abs(a - b) < 0.5
const show = b => `side ${b.side.left}–${b.side.right} × ${b.side.top}–${b.side.bottom}, main ${b.main.left}–${b.main.right} × ${b.main.top}–${b.main.bottom}`

const FOLD = { width: 841, height: 701 } // Pixel Fold-like: the hinge at 420, 0 wide
const DUO = { width: 1114, height: 720 } // Surface Duo-like: the hinge at 540, 34 wide
const DUO_TALL = { width: 720, height: 1114 } // turned: a horizontal hinge at 540, 34 high
// Two frames: the split measures itself in a layout effect and draws again.
const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))

/*
 * Every cell of the matrix, generated rather than picked: orientation × at × direction × where the hinge is against the
 * split × whether the split has measured itself × how the tokens came. Only a hinge wholly inside a split that has
 * measured itself, with tokens set (at first or later), is met: the pane before it ends at it, the one after starts at
 * its far edge, and the strip is its width. Every other cell is drawn at its size: the side pane `size` long (280px, or
 * half the split where that is less), a 1px line, and both panes non-empty and inside the split, the side pane on its
 * own side.
 */
const L = 1114 // the viewport's length along the way the panes are laid out: DUO wide, DUO_TALL high
// Where the split is along that way, [from, to], and the hinge [at, width], in viewport px.
const HINGES = [
  ['inside', [100, L], [540, 34], true],
  ['before', [600, L], [540, 34], false],
  ['after', [0, 530], [540, 34], false],
  ['across the start', [550, L], [540, 34], false],
  ['across the end', [0, 560], [540, 34], false],
  ['exactly at the start', [540, L], [540, 34], false],
  ['exactly at the end', [0, 574], [540, 34], false],
  ['wider than the split', [200, 914], [100, 900], false],
]
let cells = 0
const failedCells = []
for (const orientation of ['horizontal', 'vertical']) {
  const vertical = orientation === 'vertical'
  const [pos, len, lo, hi] = vertical ? ['top', 'height', 'top', 'bottom'] : ['left', 'width', 'left', 'right']
  for (const at of ['start', 'end']) {
    for (const dir of ['ltr', 'rtl']) {
      for (const [where, [from, to], [hinge, gap], inside] of HINGES) {
        for (const state of ['measured', 'not yet measured']) {
          for (const tokens of ['set', 'unset', 'changed after it drew']) {
            cells++
            const what = `matrix: ${orientation}, at the ${at}, ${dir}, a hinge ${where}, ${state}, tokens ${tokens}`
            const before = failures.length
            // The column before the split is on the right right to left, side by side.
            const [offset, after] = !vertical && dir === 'rtl' ? [L - to, from] : [from, L - to]
            const token = (p, w) => `&${pos}=${p}&${len}=${w}`
            // Changed: first a hinge in the middle of the split, then the cell's.
            const first = tokens === 'set' ? token(hinge, gap) : tokens === 'unset' ? '' : token(Math.round((from + to) / 2) - 5, 10)
            await page.setViewport(vertical ? DUO_TALL : DUO)
            await page.goto(`${url}?fold&orientation=${orientation}&at=${at}&dir=${dir}&offset=${offset}&after=${after}${first}`, { waitUntil: 'load' })
            await page.waitForSelector('.desk-split')
            await frames()
            const split = await page.evaluate(lo => document.querySelector('.desk-split').getBoundingClientRect()[lo], lo)
            check(`${what}: the split starts where the cell puts it`, same(split, from), String(split))
            if (state !== 'measured') {
              await page.evaluate(() => {
                for (const name of ['x', 'y', 'w', 'h']) document.querySelector('.desk-split').style.removeProperty(`--desk-split-${name}`)
              })
            }
            if (tokens === 'changed after it drew') {
              await page.evaluate(t => window.setFold(t), { [`--desk-fold-${pos}`]: `${hinge}px`, [`--desk-fold-${len}`]: `${gap}px` })
            }
            await frames()
            const b = await boxes()
            const measured = await page.evaluate(() => document.querySelector('.desk-split').style.getPropertyValue('--desk-split-x') !== '')
            check(`${what}: measured as the cell says`, measured === (state === 'measured'))
            // The pane first along the way: the side pane at the start, but on the right at the start right to left.
            const sideFirst = (at === 'start') !== (!vertical && dir === 'rtl')
            const [one, two] = sideFirst ? [b.side, b.main] : [b.main, b.side]
            if (inside && state === 'measured' && tokens !== 'unset') {
              check(`${what}: the panes meet the hinge`, same(one[hi], hinge) && same(two[lo], hinge + gap), show(b))
              check(`${what}: the strip is the hinge`, same(b.edge[lo], hinge) && same(b.edge[len], gap), JSON.stringify(b.edge))
              check(`${what}: no line in the gap`, b.line === 0, String(b.line))
              check(`${what}: the panes fill the split`, same(one[lo], from) && same(two[hi], to), show(b))
            } else {
              check(`${what}: drawn at its size`, same(b.side[len], Math.min(280, (to - from) / 2)), show(b))
              check(`${what}: with its 1px line`, same(b.edge[len], 1) && b.line === 1 && same(two[lo] - one[hi], 1), `${show(b)}, line ${b.line}`)
              check(`${what}: the panes are inside the split, the side pane on its side`, one[len] > 0 && two[len] > 0 && same(one[lo], from) && same(two[hi], to), show(b))
            }
            if (failures.length > before) failedCells.push(what)
          }
        }
      }
    }
  }
}
console.log(`split-fold-check: ${cells} matrix cells, ${failedCells.length} failing${failedCells.length ? `:\n  ${failedCells.join('\n  ')}` : ''}`)


for (const [name, query, viewport, hinge, gap] of [
  ['a seamless fold', 'fold&left=420&width=0', FOLD, 420, 0],
  ['a hinge with a gap', 'fold&left=540&width=34', DUO, 540, 34],
  ['after a sidebar', 'fold&left=540&width=34&offset=100', DUO, 540, 34],
]) {
  for (const at of ['start', 'end']) {
    for (const dir of ['ltr', 'rtl']) {
      const b = await open(`${query}&at=${at}&dir=${dir}`, viewport)
      // The panel on the left of the hinge: the side panel at the start left to right, or at the end right to left.
      const [left, right] = (at === 'start') === (dir === 'ltr') ? [b.side, b.main] : [b.main, b.side]
      const what = `${name}, at the ${at}, ${dir}`
      check(`${what}: the panes meet the hinge`, same(left.right, hinge) && same(right.left, hinge + gap), show(b))
      check(`${what}: the strip is the hinge`, same(b.edge.left, hinge) && same(b.edge.width, gap), JSON.stringify(b.edge))
      check(`${what}: no handle`, !b.handle)
      check(`${what}: ${gap ? 'no line in the gap' : 'a 1px line over the crease'}`, b.line === (gap ? 0 : 1), String(b.line))
      // The column before the Split is on the left left to right, and on the right right to left.
      const before = query.includes('offset=100') ? 100 : 0
      const [from, to] = dir === 'ltr' ? [before, viewport.width] : [0, viewport.width - before]
      check(`${what}: the panes fill the rest of the Split`, same(left.left, from) && same(right.right, to), show(b))
    }
  }
}

for (const at of ['start', 'end']) {
  const b = await open(`fold&orientation=vertical&top=540&height=34&at=${at}`, DUO_TALL)
  const [above, below] = at === 'start' ? [b.side, b.main] : [b.main, b.side]
  check(`a horizontal hinge, at the ${at}: the panes meet it above and below`, same(above.bottom, 540) && same(below.top, 574), show(b))
  check(`a horizontal hinge, at the ${at}: no line in the gap`, b.line === 0, String(b.line))
  check(`a horizontal hinge, at the ${at}: the strip is the hinge`, same(b.edge.top, 540) && same(b.edge.height, 34), JSON.stringify(b.edge))
  const after = await open(`fold&orientation=vertical&top=540&height=34&at=${at}&offset=60`, DUO_TALL)
  check(`a horizontal hinge, at the ${at}, below a bar: measured from the viewport`, same((at === 'start' ? after.side : after.main).bottom, 540), show(after))
}

// One above the other is never mirrored: right to left changes nothing, and there is one column.
for (const at of ['start', 'end']) {
  const b = await open(`fold&orientation=vertical&top=540&height=34&at=${at}&dir=rtl`, DUO_TALL)
  const [above, below] = at === 'start' ? [b.side, b.main] : [b.main, b.side]
  check(`a horizontal hinge, at the ${at}, rtl: the panes meet it above and below`, same(above.bottom, 540) && same(below.top, 574), show(b))
  check(`a horizontal hinge, at the ${at}, rtl: the panes and the strip are the split's width`, [b.side, b.edge, b.main].every(box => same(box.left, 0) && same(box.width, DUO_TALL.width)), show(b))
}

// The exact ends: a hinge that leaves a panel 1px is met, one that leaves it nothing is not, nor one the split is
// narrower than.
for (const [name, query, met] of [
  ['a hinge 1px after the split’s start', 'offset=539', true],
  ['a hinge at the split’s start', 'offset=540', false],
  ['a hinge 1px before the split’s end', 'after=539', true],
  ['a hinge at the split’s end', 'after=540', false],
  ['a split narrower than the hinge', 'offset=530&after=564', false],
]) {
  const b = await open(`fold&left=540&width=34&${query}`, DUO)
  check(`${name}: ${met ? 'met' : 'drawn at its size'}`, met ? same(b.side.right, 540) && same(b.edge.width, 34) : same(b.edge.width, 1) && b.line === 1, `${show(b)}, edge ${b.edge.left}–${b.edge.right}`)
}

// Before the split has measured itself (as on the server), with the host's tokens already set: at its size.
for (const query of ['at=start', 'at=end', 'at=start&dir=rtl', 'at=end&dir=rtl']) {
  await open(`fold&left=540&width=34&${query}`, DUO)
  await page.evaluate(() => {
    for (const name of ['x', 'y', 'w', 'h']) document.querySelector('.desk-split').style.removeProperty(`--desk-split-${name}`)
  })
  const b = await boxes()
  check(`not yet measured, ${query}: drawn at its size`, same(b.side.width, 280) && same(b.edge.width, 1), show(b))
}

{
  const b = await open('fold&orientation=vertical&left=540&width=34', DUO)
  check('a vertical hinge, one above the other: no tokens for it, so drawn at its size', same(b.side.height, 280) && same(b.edge.height, 1), show(b))
}

{
  let b = await open('fold', DUO)
  check('no tokens: drawn at its size, with the 1px line', same(b.side.width, 280) && same(b.edge.width, 1) && same(b.main.left, 281), show(b))
  check('no tokens: still no handle', !b.handle)
  check('no tokens: the line is drawn', b.line === 1, String(b.line))
  await page.evaluate(() => window.setFold({ '--desk-fold-left': '500px', '--desk-fold-width': '20px' }))
  await next()
  b = await boxes()
  check('tokens set after it drew, with no resize: the panes meet the hinge', same(b.side.right, 500) && same(b.main.left, 520), show(b))
  await page.evaluate(() => window.setFold({ '--desk-fold-left': '560px' }))
  await next()
  b = await boxes()
  check('the hinge moved: the panes follow', same(b.side.right, 560) && same(b.main.left, 580), show(b))
  await page.evaluate(() => window.setFold({ '--desk-fold-left': null, '--desk-fold-width': null }))
  await next()
  b = await boxes()
  check('tokens taken away: back at its size', same(b.side.width, 280) && same(b.edge.width, 1), show(b))
}

{
  const b = await open('fixed&gap=24', DUO)
  check('fixed with a gap: a strip that wide between the panes', same(b.side.width, 280) && same(b.edge.width, 24) && same(b.main.left, 304), show(b))
  check('fixed with a gap: no handle', !b.handle)
  const v = await open('fixed&gap=24&orientation=vertical', DUO)
  check('fixed with a gap, one above the other: a strip that high', same(v.edge.height, 24) && same(v.main.top, 304), show(v))
  const moves = await open('gap=24', DUO)
  check('a gap on a split that moves is ignored: the 1px edge to drag', same(moves.edge.width, 1) && moves.handle, show(moves))
  const plain = await open('fixed', DUO)
  check('fixed with no gap: the 1px line', same(plain.edge.width, 1) && same(plain.main.left, 281), show(plain))
}

// A hinge outside the split: the split is in a window on one screen only. Drawn at its size with its line, as with no
// tokens, not with a panel squeezed to nothing or pushed out of the split.
for (const [name, query] of [
  ['a hinge before the split', 'fold&left=540&width=34&offset=600'],
  ['a hinge past the split’s end', 'fold&left=540&width=34&after=700'],
  ['a hinge across the split’s end', 'fold&left=540&width=34&after=560'],
]) {
  for (const at of ['start', 'end']) {
    for (const dir of ['ltr', 'rtl']) {
      const b = await open(`${query}&at=${at}&dir=${dir}`, DUO)
      const what = `${name}, at the ${at}, ${dir}`
      // At size: 280px, or half the split where that is less.
      check(`${what}: drawn at its size`, same(b.side.width, Math.min(280, (b.side.width + b.edge.width + b.main.width) / 2)) && same(b.edge.width, 1), show(b))
      check(`${what}: with its line`, b.line === 1, String(b.line))
      const [first, last] = b.side.left < b.main.left ? [b.side, b.main] : [b.main, b.side]
      check(`${what}: the panes fill the split`, same(last.left - first.right, 1) && first.width > 0 && last.width > 0, show(b))
    }
  }
}
{
  const v = await open('fold&orientation=vertical&top=540&height=34&offset=600', DUO_TALL)
  check('a horizontal hinge above the split: drawn at its size', same(v.side.height, Math.min(280, (v.side.height + v.edge.height + v.main.height) / 2)) && same(v.edge.height, 1) && v.line === 1, show(v))
}

// The split moves with no resize: its window dragged in the desktop layout. The panes meet the hinge where it now is.
{
  await open('fold&left=540&width=34&offset=100', DUO)
  await page.evaluate(() => window.moveFrame(40))
  await next()
  const b = await boxes()
  check('a window frame moved: the panes still meet the hinge', same(b.side.right, 540) && same(b.main.left, 574), show(b))
}

// In a sheet that slides in, or a wizard's step that does: measured as it first drew, the split would be out by what was
// left of the slide (12px down, 22px across). Once the entrance ends, the panes meet a hinge set then.
for (const [inside, vertical] of [['sheet', true], ['wizard', false]]) {
  await page.setViewport(DUO)
  await page.goto(`${url}?fold&in=${inside}${vertical ? '&orientation=vertical' : ''}`, { waitUntil: 'load' })
  await page.waitForSelector('.desk-split')
  await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)))
  await frames()
  const [pos, len, lo, hi] = vertical ? ['top', 'height', 'top', 'bottom'] : ['left', 'width', 'left', 'right']
  const start = await page.evaluate(lo => document.querySelector('.desk-split').getBoundingClientRect()[lo], lo)
  const hinge = Math.round(start) + 150
  await page.evaluate(t => window.setFold(t), { [`--desk-fold-${pos}`]: `${hinge}px`, [`--desk-fold-${len}`]: '20px' })
  await frames()
  const b = await boxes()
  check(`in a ${inside} that slid in: the panes meet the hinge once it ends`, same(b.side[hi], hinge) && same(b.main[lo], hinge + 20), show(b))
}

await browser.close()
await server.close()
if (failures.length) {
  console.error(`split-fold-check: ${failures.length} of ${checked} checks failed\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log(`split-fold-check: all ${checked} checks pass`)
