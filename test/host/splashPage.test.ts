import { describe, expect, it } from 'vitest'
import { checkSplash } from '../../src/core/index.js'
import { hostSplashPage } from '../../src/host/index.js'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('checkSplash', () => {
  it('keeps what is well formed and leaves out the rest', () => {
    expect(checkSplash({ background: '#160e0b', image: 'build/splash.webp', title: ' My App ' })).toEqual({ background: '#160e0b', image: 'build/splash.webp', title: 'My App' })
    expect(checkSplash({ background: 'red', image: 'build/splash.webp' })).toEqual({ image: 'build/splash.webp' })
    expect(checkSplash({ background: '#AbC', title: 'x'.repeat(64) })).toEqual({ background: '#AbC', title: 'x'.repeat(64) })
  })

  it.each(['/etc/x.png', '../x.png', 'build/../../x.png', 'C:\\x.png', '\\\\share\\x.png', ''])('refuses an image path that leaves the app: %j', (image) => {
    expect(checkSplash({ image })).toBeNull()
  })

  it.each([['a', 'b'], null, 'x', 7, {}, { title: 'x'.repeat(65) }, { title: 'a\nb' }, { title: '   ' }, { image: 'build/a\u0000.png' }, { background: '#12345' }])('is null with nothing usable: %j', (value) => {
    expect(checkSplash(value)).toBeNull()
  })
})

describe('hostSplashPage', () => {
  it('runs no script and fetches nothing: its CSP allows only its own style and inline pictures', () => {
    const page = hostSplashPage({ title: 'My App', icon: PNG })
    expect(page).toContain(`content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"`)
    expect(page).not.toMatch(/<script/i)
  })

  it('draws only PNG or WebP data URLs: a URL that would fetch is left out', () => {
    const page = hostSplashPage({ title: 'My App', icon: 'https://example.com/i.png', image: 'file:///etc/passwd' })
    expect(page).not.toContain('example.com')
    expect(page).not.toContain('file:')
    expect(page).not.toContain('<img')
    expect(hostSplashPage({ title: 'A', icon: 'data:image/svg+xml;base64,PHN2Zy8+' })).not.toContain('<img')
  })

  it('draws a PNG icon on the card and a WebP picture over the ground', () => {
    const page = hostSplashPage({ title: 'A', background: '#123', icon: PNG, image: 'data:image/webp;base64,UklGRg==' })
    expect(page).toContain(`<img class="desk-splash-icon" src="${PNG}" alt=""/>`)
    expect(page).toContain('--desk-splash-ground:url(&quot;data:image/webp;base64,UklGRg==&quot;) center/cover no-repeat,#123')
  })

  it('escapes the title, in the page title and on the card', () => {
    const page = hostSplashPage({ title: '</title><script>x</script>' })
    expect(page).not.toMatch(/<script/i)
    expect(page.match(/&lt;\/title&gt;/g)).toHaveLength(3)
  })

  it('a background is a hex colour or nothing: anything else cannot leave the declaration', () => {
    const page = hostSplashPage({ title: 'A', background: 'red;}body{display:none' })
    expect(page).not.toContain('display:none')
    expect(page).toContain('--desk-splash-ground:Canvas')
  })

  it('keeps a long or right-to-left title on the card: it wraps inside the window and takes its own direction', () => {
    const page = hostSplashPage({ title: 'مرحبا'.repeat(12) })
    expect(page).toMatch(/\.desk-splash-card\{[^}]*max-width:calc\(100vw - 32px\)/)
    expect(page).toMatch(/\.desk-splash-title\{[^}]*text-align:center;overflow-wrap:anywhere/)
    expect(page).toContain('<p class="desk-splash-title" dir="auto">')
  })

  it('keeps the bar still under reduced motion', () => {
    expect(hostSplashPage({ title: 'A' })).toMatch(/prefers-reduced-motion:reduce\)\{\.desk-splash-bar::after\{animation:none/)
  })

  it('keeps the bar under forced colours, where its mixed colours would turn to Canvas', () => {
    expect(hostSplashPage({ title: 'A' })).toMatch(/forced-colors:active\)\{\.desk-splash-bar\{[^}]*CanvasText[^}]*\}\.desk-splash-bar::after\{background:CanvasText/)
  })
})
