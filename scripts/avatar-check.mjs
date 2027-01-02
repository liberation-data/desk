#!/usr/bin/env node
/*
 * An Avatar's initials stand inside its shape (desk#614), measured in a real browser: jsdom draws no letters. The widest
 * initials there are ("WM", "MW", "ŴŴ", "山", an Arabic pair; test/pages/avatar), in a person's circle and an agent's
 * square, small, regular and large, in every look, on the desk's ramp and the touch ramp, at 100% and at 150%. The
 * letters are drawn black with the fill and the clip taken away, screenshot four times over, and every inked pixel must
 * lie inside the shape with MARGIN to spare: a letter cut by the circle, or touching its rim, fails. A neutral avatar's
 * edge is drawn inside the shape, so its letters keep MARGIN inside the edge; so is the edge every avatar takes on a row
 * filled with the accent (a TokenField suggestion reached), which must be there. Then in a forced palette, an avatar on
 * each row it fills in the highlight, in the controls such a row puts back in the palette, and off a row: its letters
 * must show on the ground it stands on (below).
 *
 *   npm run check:avatar    # CHROME=/path/to/chrome to use another browser; --table prints every measurement
 */
import { launchChrome } from './chrome.mjs'
import { createServer } from 'vite'

/** How far inside the shape every inked pixel must be, in CSS pixels. */
const MARGIN = 1
/** The neutral tone's edge, and any avatar's on a row filled with the accent, drawn inside the shape (desk#614): its letters keep MARGIN inside that too. */
const EDGE = 1
const SCALE = 4
const table = process.argv.includes('--table')

const server = await createServer({ root: 'test/pages/avatar', configFile: 'test/pages/avatar/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
// Tall enough for every row at 150% on the touch ramp: a row below the fold would read as ink everywhere.
await page.setViewport({ width: 800, height: 2700, deviceScaleFactor: SCALE })
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
const rows = []
let checked = 0
for (const look of ['mac', 'gnome', 'windows']) {
  for (const touch of [false, true]) {
    for (const scale of [1, 1.5]) {
      const where = `${look}, ${touch ? 'touch' : 'desk'} ramp, ${scale * 100}%`
      await page.goto(`${url}?look=${look}&scale=${scale}&touch=${touch ? 1 : 0}`, { waitUntil: 'networkidle0' })
      await page.waitForSelector('.desk-avatar')
      await page.evaluate(() => document.fonts.ready)
      // The letters alone: black on white, nothing filled or clipped, so what the shape would cut is seen.
      // An edge drawn inside the shape (the neutral tone's shadow, the outline on an accent row): taken away too, and its
      // width kept clear besides (below). The row's accent goes as well, or it would read as ink.
      const edges = await page.evaluate(() =>
        [...document.querySelectorAll('.desk-avatar')].map(avatar => {
          const style = getComputedStyle(avatar)
          return { edged: /inset/.test(style.boxShadow) || (style.outlineStyle !== 'none' && parseFloat(style.outlineOffset) < 0), onAccent: !!avatar.closest('[data-active]') }
        }),
      )
      await page.addStyleTag({ content: '.desk-avatar { overflow: visible !important; background: none !important; color: #000 !important; outline: none !important; box-shadow: none !important; } .desk-popup-option { background: none !important; }' })
      const shot = await page.screenshot({ encoding: 'base64' })
      const measured = await page.evaluate(
        async ({ shot, scale }) => {
          const image = new Image()
          image.src = `data:image/png;base64,${shot}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.naturalWidth
          canvas.height = image.naturalHeight
          const context = canvas.getContext('2d', { willReadFrequently: true })
          context.drawImage(image, 0, 0)
          return [...document.querySelectorAll('.desk-avatar')].map(avatar => {
            const box = avatar.getBoundingClientRect()
            const style = getComputedStyle(avatar)
            const letters = getComputedStyle(avatar.querySelector('.desk-avatar-initials'))
            const corner = style.borderTopLeftRadius
            const radius = corner.endsWith('%') ? (parseFloat(corner) / 100) * box.width : parseFloat(corner)
            const [cx, cy, half] = [box.left + box.width / 2, box.top + box.height / 2, box.width / 2]
            // How far inside the shape a point is (negative: outside it), a rounded square's distance field.
            const inside = (x, y) => {
              const qx = Math.abs(x - cx) - (half - radius)
              const qy = Math.abs(y - cy) - (half - radius)
              return -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius)
            }
            const pad = 8 // under half the gap between two avatars on the page (32px), so a neighbour is never counted
            const [x0, y0] = [Math.floor((box.left - pad) * scale), Math.floor((box.top - pad) * scale)]
            const [w, h] = [Math.ceil((box.width + 2 * pad) * scale), Math.ceil((box.height + 2 * pad) * scale)]
            const { data } = context.getImageData(x0, y0, w, h)
            let clearance = Infinity
            let [left, right] = [Infinity, -Infinity]
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4
                // Inked: a quarter dark or more, so the letters' soft edges count but a faint fringe does not.
                if (255 - Math.min(data[i], data[i + 1], data[i + 2]) < 64) continue
                const [px, py] = [(x0 + x + 0.5) / scale, (y0 + y + 0.5) / scale]
                clearance = Math.min(clearance, inside(px, py))
                left = Math.min(left, px)
                right = Math.max(right, px)
              }
            return {
              initials: avatar.querySelector('.desk-avatar-initials').textContent.replace(/\u200c/g, ''),
              kind: avatar.dataset.kind,
              size: avatar.dataset.size,
              box: box.width,
              font: parseFloat(letters.fontSize),
              // Null where nothing was drawn: an Infinity would not survive the trip out of the page.
              ink: clearance === Infinity ? null : right - left + 1 / scale,
              clearance: clearance === Infinity ? null : clearance,
            }
          })
        },
        { shot, scale: SCALE },
      )
      for (const [i, m] of measured.entries()) {
        checked++
        const { edged, onAccent } = edges[i]
        const margin = MARGIN + (edged ? EDGE : 0)
        rows.push({ where, edged, ...m })
        if (onAccent && !edged) failures.push(`${where}: ${m.kind} ${m.size} "${m.initials}" on the accent has no edge`)
        else if (m.clearance === null || m.clearance < margin)
          failures.push(`${where}: ${m.kind} ${m.size}${edged ? ' edged' : ''} "${m.initials}" ${m.clearance === null ? 'draws nothing' : `is ${m.clearance.toFixed(2)}px inside its ${m.box}px shape, not ${margin}`}`)
      }
    }
  }
}

/*
 * A forced palette (desk#614): on each row it fills in the highlight an avatar follows the row, its letters in
 * HighlightText on the highlight; off one, CanvasText on the palette's ground. Emulated after the viewport is set, and
 * the viewport alone shot: this Chrome drops the emulation on a setViewport or a fullPage shot. In each avatar's middle
 * (clear of its line), its ground must be the row's, not a disc of its own, and its letters must be inked there. In a
 * light palette and a dark one, whose Canvas and HighlightText are each other's.
 */
let forcedChecked = 0
const forcedPalettes = []
for (const scheme of ['light', 'dark']) {
  await page.goto(`${url}?forced=1`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-avatar')
  // Through CDP: puppeteer's emulateMediaFeatures knows no forced-colors.
  const cdp = await page.createCDPSession()
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: scheme }] })
  await page.evaluate(() => document.fonts.ready)
  if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches))) failures.push(`forced colours, ${scheme}: not emulated`)
  else {
    forcedPalettes.push(await page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'Canvas'; document.body.append(probe); const canvas = getComputedStyle(probe).color; probe.remove(); return canvas }))
    const shot = await page.screenshot({ encoding: 'base64' })
    const forced = await page.evaluate(
      async ({ shot, scale }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${shot}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d', { willReadFrequently: true })
        context.drawImage(image, 0, 0)
        const near = (a, b, within = 48) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < within
        return [...document.querySelectorAll('.desk-avatar')].map(avatar => {
          const where = avatar.closest('[data-where]').dataset.where
          const style = getComputedStyle(avatar)
          const box = avatar.getBoundingClientRect()
          // The middle half, inside the line the shape is drawn with.
          const [x0, y0] = [Math.round((box.left + box.width / 4) * scale), Math.round((box.top + box.height / 4) * scale)]
          const [w, h] = [Math.round((box.width / 2) * scale), Math.round((box.height / 2) * scale)]
          const { data } = context.getImageData(x0, y0, w, h)
          const counts = new Map()
          for (let i = 0; i < data.length; i += 4) {
            const pixel = [data[i], data[i + 1], data[i + 2]].join()
            counts.set(pixel, (counts.get(pixel) ?? 0) + 1)
          }
          const ground = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number)
          // Inked: far from the ground, as a letter's body is.
          let inked = 0
          for (let i = 0; i < data.length; i += 4) if (!near([data[i], data[i + 1], data[i + 2]], ground, 96)) inked++
          // The row's own ground as shot, just before the avatar, in the gap round it: the screenshot's colours, not the CSS's.
          const rowGround = [...context.getImageData(Math.round((box.left - 4) * scale), Math.round((box.top + box.height / 2) * scale), 1, 1).data].slice(0, 3)
          return { where, tone: avatar.dataset.tone ?? `hue ${avatar.dataset.hue}`, letters: style.color, ground: `rgb(${ground.join(', ')})`, rowGround: `rgb(${rowGround.join(', ')})`, onRow: where === 'off a row' || near(ground, rowGround), inked: inked / (data.length / 4) }
        })
      },
      { shot, scale: SCALE },
    )
    for (const m of forced) {
      forcedChecked++
      m.where = `${scheme}, ${m.where}`
      if (table) rows.push({ where: `forced, ${m.where}`, kind: m.tone, size: 'large', initials: 'WM', box: '-', font: '-', ink: m.inked * 100, clearance: null, edged: false })
      if (m.inked < 0.03) failures.push(`forced colours, ${m.where}, ${m.tone}: letters ${m.letters} on ${m.ground}, ${(m.inked * 100).toFixed(1)}% inked: the letters don't show`)
      else if (!m.onRow) failures.push(`forced colours, ${m.where}, ${m.tone}: a disc of ${m.ground} on the row's ${m.rowGround}, not the row's ground`)
    }
  }
}
// The two palettes must differ, or the dark one was never drawn.
if (forcedPalettes.length === 2 && forcedPalettes[0] === forcedPalettes[1]) failures.push(`forced colours: the dark palette's Canvas is the light one's, ${forcedPalettes[0]}`)

await browser.close()
await server.close()
if (table) {
  console.log('where | kind | size | edged | initials | box | font | ink width | clearance')
  for (const r of rows) console.log(`${r.where} | ${r.kind} | ${r.size} | ${r.edged ? 'edged' : '-'} | ${r.initials} | ${r.box} | ${r.font} | ${r.ink?.toFixed(2) ?? '-'} | ${r.clearance?.toFixed(2) ?? '-'}`)
}
for (const failure of failures) console.log(failure)
const forcedFailures = failures.filter(failure => failure.startsWith('forced colours')).length
console.log(`${checked - (failures.length - forcedFailures)} of ${checked} avatars keep their initials ${MARGIN}px inside the shape.`)
console.log(`${forcedChecked - forcedFailures} of ${forcedChecked} avatars in a forced palette show their letters on their row's ground.`)
process.exit(failures.length ? 1 : 0)
