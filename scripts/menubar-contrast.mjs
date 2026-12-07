#!/usr/bin/env node
/*
 * The menu bar's glass keeps its text readable over any wallpaper, measured in a real browser: jsdom draws nothing.
 * A host's bar, frosted over the wallpaper under it, in the GNOME and Windows looks, light and dark, over the
 * wallpapers below: the brightest and the darkest there are, a bright gradient, and a photograph (the website's).
 * Each title's text is hidden, the bar drawn and captured, and the title's ink measured against every pixel under
 * its text: the worst must be at least 4.5:1 (WCAG AA), and differ between white and black, or the wallpaper is not
 * under the bar and the check would measure the ground. Then the same at an alpha of 0.6, which must fail
 * somewhere, so the check is known to find what it is for. The Mac look's bar, which is not this glass, is
 * measured too and reported, not held to it.
 *
 *   npm run check:menubar-contrast                # CHROME=/path/to/chrome to use another browser
 *   npm run check:menubar-contrast -- --alpha 0.6   # one alpha only, reported and held to 4.5:1
 */
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const MIN = 4.5
const asked = process.argv.indexOf('--alpha')
const only = asked === -1 ? null : Number(process.argv[asked + 1])
const repo = fileURLToPath(new URL('..', import.meta.url))
const photo = `${repo}website/src/assets/sky.png`
const WALLPAPERS = {
  white: '#ffffff',
  black: '#000000',
  gradient: 'linear-gradient(90deg, #fff6d8, #ffb347 30%, #ff5e62 60%, #1d0b38)',
  photo: `/@fs${photo}`,
}

const chrome =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')
const server = await createServer({
  root: 'test/pages/shell',
  configFile: 'test/pages/shell/vite.config.ts',
  logLevel: 'error',
  server: { port: 0, hmr: false, fs: { allow: [repo] } },
})
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

/** The worst contrast of each title's ink over the pixels under its text, the bar drawn as it is with the text hidden. */
async function measure(look, theme, wallpaper, alpha) {
  await page.setViewport({ width: 1000, height: 240, deviceScaleFactor: 1 })
  await page.goto(`${url}?menubar=1&search=1&look=${look}&theme=${theme}&wallpaper=${encodeURIComponent(WALLPAPERS[wallpaper])}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-shell-menubar .desk-menubar-title')
  await page.mouse.move(500, 230)
  const titles = await page.evaluate(async alpha => {
    if (alpha !== null) document.documentElement.style.setProperty('--desk-menubar-alpha', String(alpha))
    // The wallpaper decoded, whatever it is.
    const wall = getComputedStyle(document.documentElement).getPropertyValue('--desk-wallpaper').match(/url\("?([^")]+)"?\)/)?.[1]
    if (wall) {
      const img = new Image()
      img.src = wall
      await img.decode()
    }
    const found = []
    for (const title of document.querySelectorAll('.desk-shell-menubar .desk-menubar-title')) {
      const range = document.createRange()
      range.selectNodeContents(title)
      const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1 && title.textContent.trim())
      if (!rects.length || title.querySelector('svg')) continue
      found.push({ name: title.textContent.trim(), ink: getComputedStyle(title).color, rects: rects.map(r => [r.left, r.top, r.right, r.bottom]) })
    }
    const hide = document.createElement('style')
    hide.textContent = '.desk-menubar-title, .desk-menubar-title * { color: transparent !important; }'
    document.head.append(hide)
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    return found
  }, alpha)
  if (!titles.length) return { worst: 0, title: 'no titles found' }
  const shot = await page.screenshot({ encoding: 'base64' })
  return page.evaluate(
    async (shot, titles) => {
      const img = new Image()
      img.src = `data:image/png;base64,${shot}`
      await img.decode()
      const canvas = new OffscreenCanvas(img.width, img.height)
      const g = canvas.getContext('2d', { willReadFrequently: true })
      g.drawImage(img, 0, 0)
      // The ink as sRGB, through the canvas, so any CSS colour reads.
      const rgba = colour => {
        const c = new OffscreenCanvas(1, 1).getContext('2d')
        c.fillStyle = colour
        c.fillRect(0, 0, 1, 1)
        return [...c.getImageData(0, 0, 1, 1).data]
      }
      const lin = v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
      const lum = ([r, gr, b]) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b)
      let worst = { worst: Infinity, title: '' }
      const ratio = img.width / innerWidth
      for (const { name, ink, rects } of titles) {
        const [ir, ig, ib, ia] = rgba(ink)
        for (const [l, t, r, b] of rects) {
          const [x0, y0, x1, y1] = [Math.floor(l * ratio), Math.floor(t * ratio), Math.ceil(r * ratio), Math.ceil(b * ratio)]
          const data = g.getImageData(x0, y0, x1 - x0, y1 - y0).data
          for (let i = 0; i < data.length; i += 4) {
            const under = [data[i], data[i + 1], data[i + 2]]
            // An ink with alpha is drawn over the pixel.
            const a = ia / 255
            const over = [ir * a + under[0] * (1 - a), ig * a + under[1] * (1 - a), ib * a + under[2] * (1 - a)]
            const [hi, lo] = [lum(over), lum(under)].sort((x, y) => y - x)
            const contrast = (hi + 0.05) / (lo + 0.05)
            if (contrast < worst.worst) worst = { worst: contrast, title: name, pixel: under.join(',') }
          }
        }
      }
      return worst
    },
    shot,
    titles,
  )
}

/** Every case at an alpha (null: the stylesheet's own), as rows; the held looks below MIN as failures. */
async function run(alpha) {
  const rows = []
  for (const look of ['gnome', 'windows', 'mac']) {
    for (const theme of ['light', 'dark']) {
      for (const wallpaper of Object.keys(WALLPAPERS)) rows.push({ look, theme, wallpaper, ...(await measure(look, theme, wallpaper, alpha)) })
    }
  }
  // The same pixel over white and over black: the wallpaper isn't under the bar, and the check measures the ground.
  for (const row of rows.filter(row => row.wallpaper === 'black')) {
    const white = rows.find(other => other.look === row.look && other.theme === row.theme && other.wallpaper === 'white')
    if (white.pixel === row.pixel) row.blind = white.blind = true
  }
  const failures = rows.filter(row => row.look !== 'mac' && (row.blind || !(row.worst >= MIN)))
  console.log(`\nAlpha ${alpha ?? 'as shipped (--desk-menubar-alpha)'}: look × theme × wallpaper → worst ratio under a title's text`)
  for (const row of rows) {
    const held = row.look !== 'mac'
    const mark = row.blind ? 'FAIL (no wallpaper under the bar: the same pixel over white and black)' : !held ? '(not held)' : row.worst >= MIN ? 'ok' : 'FAIL'
    console.log(`  ${row.look.padEnd(8)} ${row.theme.padEnd(6)} ${row.wallpaper.padEnd(9)} ${row.worst.toFixed(2).padStart(6)}:1  ${mark}  worst at "${row.title}" over ${row.pixel}`)
  }
  return failures
}

let failed = false
if (only !== null) {
  const failures = await run(only)
  failed = failures.length > 0
  console.log(`${failures.length ? `${failures.length} case(s) under ${MIN}:1` : `every case at least ${MIN}:1`} at alpha ${only}`)
} else {
  const failures = await run(null)
  if (failures.length) {
    failed = true
    console.log(`${failures.length} case(s) under ${MIN}:1 at the shipped alpha`)
  } else console.log(`Every GNOME and Windows case at least ${MIN}:1 at the shipped alpha`)
  // The check finds what it is for: thinner glass fails.
  const thin = await run(0.6)
  if (!thin.length) {
    failed = true
    console.log(`Nothing under ${MIN}:1 at alpha 0.6: the check finds nothing it should`)
  } else console.log(`${thin.length} case(s) under ${MIN}:1 at alpha 0.6, as expected: the check finds thin glass`)
}

await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
