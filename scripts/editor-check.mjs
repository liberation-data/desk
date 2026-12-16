#!/usr/bin/env node
/*
 * The rich text editor typed into in a real browser (desk#312): jsdom has no caret, no typing and no layout. On the
 * editor's test page (test/pages/editor), with the keyboard as a person uses it:
 *   - "> ", "- " and "1. " at the start of a line start a quote and lists;
 *   - ⌘B bolds, and ⌘Z takes it back;
 *   - Return inside a quote splits it around an unquoted line, and the caret is on that line;
 *   - Tab indents a list item, and outside a list moves focus on;
 *   - ⇧Return breaks the line inside a paragraph;
 *   - pasted plain text with "> " lines arrives as a quote, and pasted HTML loses what the schema doesn't hold;
 *   - the placeholder shows on an empty editor, and the focus ring on a focused field.
 * Then it takes the page's pictures, light and dark, into SHOTS (default: no pictures).
 *
 *   npm run check:editor    # CHROME=/path/to/chrome for another browser, SHOTS=dir to keep pictures
 */
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const chrome =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const server = await createServer({ root: 'test/pages/editor', configFile: 'test/pages/editor/vite.config.ts', logLevel: 'error', server: { port: 0, hmr: false } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({ executablePath: chrome, headless: true })
const page = await browser.newPage()
page.on('pageerror', error => console.log('PAGE ERROR', error.message))

const failures = []
let checked = 0
const check = (what, ok, detail = '') => {
  checked++
  if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
}
const load = async query => {
  await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 })
  await page.goto(`${url}?${query}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.desk-editor-text')
}
/** The body editor's plain text and HTML. */
const body = () => page.evaluate(() => ({ text: window.editors.body.current.text(), html: window.editors.body.current.html() }))
const message = () => page.$('[aria-label="Message"]')
const press = async (...keys) => {
  for (const k of keys.slice(0, -1)) await page.keyboard.down(k)
  await page.keyboard.press(keys.at(-1))
  for (const k of keys.slice(0, -1).reverse()) await page.keyboard.up(k)
}

// Typing shortcuts, bold and undo, Shift-Return.
await load('empty=1')
check('the empty body shows its placeholder', await page.$eval('[aria-label="Message"] [data-placeholder]', el => getComputedStyle(el, '::before').content.includes('Write your message')))
await (await message()).click()
await page.keyboard.type('> quoted')
// One Return leaves a quote: Return in a quote splits it, and at its end there is nothing to split off.
await press('Enter')
await page.keyboard.type('- one')
await press('Enter')
await page.keyboard.type('two')
await press('Enter')
await press('Enter')
await page.keyboard.type('1. first')
await press('Enter')
await page.keyboard.type('second')
await press('Enter')
await press('Enter')
await page.keyboard.type('plain ')
await press(mod, 'b')
await page.keyboard.type('bold')
await press(mod, 'b')
await press('Shift', 'Enter')
await page.keyboard.type('next line')
let got = await body()
check('"> " starts a quote', got.html.startsWith('<blockquote><p>quoted</p></blockquote>'), got.html)
check('"- " starts a bulleted list', got.html.includes('<ul><li><p>one</p></li><li><p>two</p></li></ul>'), got.html)
check('"1. " starts a numbered list', got.html.includes('<ol><li><p>first</p></li><li><p>second</p></li></ol>'), got.html)
check('⌘B bolds what is typed next, and again stops', got.html.includes('<p>plain <strong>bold</strong><br>next line</p>'), got.html)
check('the plain text reads as typed', got.text === '> quoted\n\n- one\n- two\n\n1. first\n2. second\n\nplain bold\nnext line', JSON.stringify(got.text))
await press(mod, 'z')
got = await body()
check('⌘Z takes back the last typing', !got.text.endsWith('next line'), JSON.stringify(got.text))

// Return in a quote, on the reply.
await load('')
const split = await page.evaluate(() => {
  const view = window.editors.body.current.view
  // The caret after "Are you in" in the quote.
  let pos = -1
  view.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text.includes('Are you in')) pos = p + 'Are you in'.length
  })
  view.focus()
  const sel = view.state.selection.constructor.near(view.state.doc.resolve(pos))
  view.dispatch(view.state.tr.setSelection(sel))
  return pos
})
check('found the place to split', split > 0)
await press('Enter')
await page.keyboard.type('Yes!')
got = await body()
check(
  'Return in a quote splits it around an unquoted line, with the caret on it',
  got.text.includes('> Are you in\n\nYes!\n\n> for Saturday?\n'),
  JSON.stringify(got.text),
)
check('the split keeps the nested quote and the link below', got.html.includes('<blockquote><p>Meet at the summit car park at 6.</p></blockquote>') && got.html.includes('href="https://example.com/ride"'), got.html)

// Tab: in a list it indents; elsewhere it moves focus on.
await load('')
await page.click('[aria-label="Note"]')
await page.evaluate(() => {
  const view = window.editors.field.current.view
  let pos = -1
  view.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text === 'bread') pos = p + 5
  })
  view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(pos))))
})
await press('Tab')
const note = await page.evaluate(() => window.editors.field.current.html())
check('Tab indents a list item under the one before', note.includes('<li><p>milk</p><ul><li><p>bread</p></li></ul></li>'), note)
await page.evaluate(() => {
  const view = window.editors.field.current.view
  view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.atStart(view.state.doc)))
})
await press('Tab')
check('Tab outside a list moves focus on', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Message'))

// Paste: plain text with quotes, and HTML with what the schema won't hold.
await load('empty=1')
await (await message()).click()
const paste = (data) =>
  page.evaluate(data => {
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(data)) transfer.setData(type, value)
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, data)
await paste({ 'text/plain': 'Mine\n\n> Theirs\n> - a point' })
got = await body()
check('pasted plain text keeps its quote and list', got.html === '<p>Mine</p><blockquote><p>Theirs</p><ul><li><p>a point</p></li></ul></blockquote>', got.html)
await load('empty=1')
await (await message()).click()
await paste({ 'text/html': '<p style="color:red">Hi <img src="x" onerror="window.pwned=1"><a href="javascript:window.pwned=1">there</a></p><script>window.pwned=1</script>', 'text/plain': 'Hi there' })
got = await body()
check('pasted HTML keeps its text and drops the image, the script and a javascript: link', got.html === '<p>Hi there</p>', got.html)
check('nothing pasted ran', !(await page.evaluate(() => window.pwned)))

// The focus ring on the field.
await load('')
await page.click('[aria-label="Note"]')
const ring = await page.$eval('.desk-editor:not([data-bare])', el => getComputedStyle(el).outlineStyle)
check('a focused field shows the focus ring', ring === 'solid', ring)

if (process.env.SHOTS) {
  // Every look, light and dark, full and empty; then forced colours.
  for (const look of ['mac', 'gnome', 'windows']) {
    for (const theme of ['light', 'dark']) {
      for (const query of ['', 'empty=1']) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }])
        await load(`theme=${theme}&look=${look}&${query}`)
        if (!query) await page.click('[aria-label="Note"]')
        await page.screenshot({ path: `${process.env.SHOTS}/editor-${look}-${theme}${query ? '-empty' : ''}.png`, fullPage: true })
      }
    }
  }
  // Puppeteer's emulateMediaFeatures doesn't take forced-colors; the DevTools protocol does.
  const cdp = await page.createCDPSession()
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] })
  await load('')
  await page.click('[aria-label="Note"]')
  await page.screenshot({ path: `${process.env.SHOTS}/editor-forced-colors.png`, fullPage: true })
  await cdp.send('Emulation.setEmulatedMedia', { features: [] })
}

await browser.close()
await server.close()
console.log(`${checked - failures.length} of ${checked} checks pass`)
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
