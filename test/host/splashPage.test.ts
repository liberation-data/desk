import { describe, expect, it } from 'vitest'
import { checkSplash } from '../../src/core/index.js'
import { hostSplashPage } from '../../src/host/index.js'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('checkSplash', () => {
  it('keeps what is well formed and leaves out the rest', () => {
    expect(checkSplash({ background: '#160e0b', image: 'build/splash.webp', title: ' My App ' })).toEqual({ background: '#160e0b', image: 'build/splash.webp', title: 'My App' })
    expect(checkSplash({ background: 'red', image: 'build/splash.webp' })).toEqual({ image: 'build/splash.webp' })
  })

  it.each(['/etc/x.png', '../x.png', 'build/../../x.png', 'C:\\x.png', '\\\\share\\x.png', ''])('refuses an image path that leaves the app: %j', (image) => {
    expect(checkSplash({ image })).toBeNull()
  })

  it.each([['a', 'b'], null, 'x', 7, {}, { title: 'x'.repeat(65) }, { title: 'a\nb' }, { background: '#12345' }])('is null with nothing usable: %j', (value) => {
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

  it('keeps the bar still under reduced motion', () => {
    expect(hostSplashPage({ title: 'A' })).toMatch(/prefers-reduced-motion:reduce\)\{\.desk-splash-bar::after\{animation:none/)
  })
})
