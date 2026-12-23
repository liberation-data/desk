#!/usr/bin/env node
/*
 * The menu bar's glass keeps its text readable over any wallpaper, measured in a real browser: jsdom draws nothing.
 * A host's bar, frosted over the wallpaper under it, in the GNOME and Windows looks, light and dark, over the
 * wallpapers below: the brightest and the darkest there are, a bright gradient, and a photograph (the website's).
 * Every text the bar can hold is measured: its titles, and what an app's bar puts in `trailing` (desk#409): a clock,
 * status words in --desk-ok, --desk-warn, --desk-bad and --desk-info, and links in --desk-link (with .desk-link and without), put into the bar as
 * `trailing` draws them, since a host's bar has none of its own. Each text is hidden, the bar drawn and captured, and
 * its ink measured against every pixel under it: the worst must be at least 4.5:1 (WCAG AA), and differ between white
 * and black, or the wallpaper is not under the bar and the check would measure the ground. Then the same at an alpha of 0.6, which must fail
 * somewhere, so the check is known to find what it is for. The Mac look's bar, which is not this glass, is
 * measured too and reported, not held to it; so are the trailing words on Windows' bar, until desk#421: its clock is
 * muted and its states and link keep their colours (light's ok and warn are under 4.5:1 even on white, desk#407).
 *
 *   npm run check:menubar-contrast                # CHROME=/path/to/chrome to use another browser
 *   npm run check:menubar-contrast -- --alpha 0.6   # one alpha only, reported and held to 4.5:1
 */
import { fileURLToPath } from 'node:url'
import { launchChrome } from './chrome.mjs'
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

const server = await createServer({
  root: 'test/pages/shell',
  configFile: 'test/pages/shell/vite.config.ts',
  logLevel: 'error',
  server: { port: 0, hmr: false, fs: { allow: [repo] } },
})
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await launchChrome({ headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

/** What an app's bar puts in `trailing`, as `trailing` draws it: the ink each paints, and what it says (a link with .desk-link, unless plain). */
const TRAILING = [
  ['', 'Wed 23 Dec 14:05'],
  ['var(--desk-ok)', 'Synced'],
  ['var(--desk-warn)', 'Battery low'],
  ['var(--desk-bad)', 'Offline'],
  ['var(--desk-info)', 'Beta'],
  ['var(--desk-link)', 'Sign in'],
  // An app's link without .desk-link, which takes the link worked out round it.
  ['var(--desk-link)', 'Help', 'plain'],
]

/**
 * The worst contrast of each text's ink over the pixels under it, the bar drawn as it is with the text hidden: of the
 * titles, or (`words`) of the trailing words, put in for that pass alone, so the titles are measured where they are
 * without them and none gives way to them.
 */
async function measure(look, theme, wallpaper, alpha, words) {
  await page.setViewport({ width: 1000, height: 240, deviceScaleFactor: 1 })
  await page.goto(`${url}?menubar=1&search=1&look=${look}&theme=${theme}&wallpaper=${encodeURIComponent(WALLPAPERS[wallpaper])}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-shell-menubar .desk-menubar-title')
  await page.mouse.move(500, 230)
  const titles = await page.evaluate(async ([alpha, TRAILING, words]) => {
    if (alpha !== null) document.documentElement.style.setProperty('--desk-menubar-alpha', String(alpha))
    // The wallpaper decoded, whatever it is.
    const wall = getComputedStyle(document.documentElement).getPropertyValue('--desk-wallpaper').match(/url\("?([^")]+)"?\)/)?.[1]
    if (wall) {
      const img = new Image()
      img.src = wall
      await img.decode()
    }
    // The trailing words, at the bar's end as `trailing` draws them: a clock (the bar's own text), states and links.
    const bar = document.querySelector('.desk-shell-menubar')
    const trailing = document.createElement('div')
    trailing.className = 'desk-menubar-trailing'
    for (const [ink, text, plain] of words ? TRAILING : []) {
      const word = document.createElement(ink === 'var(--desk-link)' ? 'a' : 'span')
      if (word.tagName === 'A') {
        word.href = '#'
        if (!plain) word.className = 'desk-link'
      }
      if (ink) word.style.color = ink
      word.textContent = text
      trailing.append(word)
    }
    if (words) bar.append(trailing)
    const found = []
    const take = (kind, el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1 && el.textContent.trim())
      if (!rects.length || el.querySelector('svg')) return
      found.push({ kind, name: el.textContent.trim(), ink: getComputedStyle(el).color, rects: rects.map(r => [r.left, r.top, r.right, r.bottom]) })
    }
    if (!words) for (const title of bar.querySelectorAll('.desk-menubar-title')) take('title', title)
    for (const word of trailing.children) take(word === trailing.firstChild ? 'clock' : word.tagName === 'A' ? 'link' : 'status', word)
    const hide = document.createElement('style')
    hide.textContent = ':is(.desk-menubar-title, .desk-menubar-trailing), :is(.desk-menubar-title, .desk-menubar-trailing) * { color: transparent !important; }'
    document.head.append(hide)
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    return found
  }, [alpha, TRAILING, words])
  if (!words && !titles.length) return { title: { worst: 0, text: 'no titles found' } }
  if (words && titles.length !== TRAILING.length) return { clock: { worst: 0, text: 'not every trailing word drawn' } }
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
      // The worst of each kind of text: the titles, the clock, the status words and the link.
      const worst = {}
      const ratio = img.width / innerWidth
      for (const { kind, name, ink, rects } of titles) {
        worst[kind] ??= { worst: Infinity, text: '' }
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
            if (contrast < worst[kind].worst) worst[kind] = { worst: contrast, text: name, pixel: under.join(',') }
          }
        }
      }
      return worst
    },
    shot,
    titles,
  )
}

const KINDS = ['title', 'clock', 'status', 'link']
/** Held to MIN: every text on GNOME's bar, and the titles on Windows'; not the Mac's, nor Windows' trailing words (desk#421). */
const held = row => row.look === 'gnome' || (row.look === 'windows' && row.kind === 'title')

/** Every case at an alpha (null: the stylesheet's own), as rows, one for each kind of text; the held ones below MIN as failures. */
async function run(alpha) {
  const rows = []
  for (const look of ['gnome', 'windows', 'mac']) {
    for (const theme of ['light', 'dark']) {
      for (const wallpaper of Object.keys(WALLPAPERS)) {
        const worst = { ...(await measure(look, theme, wallpaper, alpha, false)), ...(await measure(look, theme, wallpaper, alpha, true)) }
        for (const kind of KINDS) rows.push({ look, theme, wallpaper, kind, ...(worst[kind] ?? { worst: 0, text: `no ${kind} measured` }) })
      }
    }
  }
  // The same pixel over white and over black: the wallpaper isn't under the bar, and the check measures the ground.
  for (const row of rows.filter(row => row.wallpaper === 'black')) {
    const white = rows.find(other => other.look === row.look && other.theme === row.theme && other.kind === row.kind && other.wallpaper === 'white')
    if (white.pixel === row.pixel) row.blind = white.blind = true
  }
  const failures = rows.filter(row => held(row) && (row.blind || !(row.worst >= MIN)))
  console.log(`\nAlpha ${alpha ?? 'as shipped (--desk-menubar-alpha)'}: look × theme × wallpaper × text → worst ratio under its text`)
  for (const row of rows) {
    const mark = row.blind ? 'FAIL (no wallpaper under the bar: the same pixel over white and black)' : !held(row) ? '(not held)' : row.worst >= MIN ? 'ok' : 'FAIL'
    console.log(`  ${row.look.padEnd(8)} ${row.theme.padEnd(6)} ${row.wallpaper.padEnd(9)} ${row.kind.padEnd(6)} ${row.worst.toFixed(2).padStart(6)}:1  ${mark}  worst at "${row.text}" over ${row.pixel}`)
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
  } else console.log(`Every held case at least ${MIN}:1 at the shipped alpha`)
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
