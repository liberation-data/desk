#!/usr/bin/env node
/*
 * An Avatar's initials stand inside its shape (desk#614), measured in a real browser: jsdom draws no letters. The widest
 * initials there are ("WM", "MW", "ŴŴ", "山", an Arabic pair; test/pages/avatar), in a person's circle and an agent's
 * square, small, regular and large, in every look, on the desk's ramp and the touch ramp, at 100% and at 150%. The
 * letters are drawn black with the fill and the clip taken away, screenshot four times over, and every inked pixel must
 * lie inside the shape with MARGIN to spare: a letter cut by the circle, or touching its rim, fails. A neutral avatar's
 * edge is drawn inside the shape, so its letters keep MARGIN inside the edge; so is the edge every avatar takes on a row
 * filled with the accent (a TokenField suggestion reached), which must be there.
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

await browser.close()
await server.close()
if (table) {
  console.log('where | kind | size | edged | initials | box | font | ink width | clearance')
  for (const r of rows) console.log(`${r.where} | ${r.kind} | ${r.size} | ${r.edged ? 'edged' : '-'} | ${r.initials} | ${r.box} | ${r.font} | ${r.ink?.toFixed(2) ?? '-'} | ${r.clearance?.toFixed(2) ?? '-'}`)
}
for (const failure of failures) console.log(failure)
console.log(`${checked - failures.length} of ${checked} avatars keep their initials ${MARGIN}px inside the shape.`)
process.exit(failures.length ? 1 : 0)
