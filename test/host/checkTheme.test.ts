import { describe, expect, it } from 'vitest'
import { checkTheme, isPlainValue } from '../../src/host/index.js'
import { EASINGS_REFUSED, EASINGS_TAKEN } from '../easings.js'

const ORIGIN = 'http://127.0.0.1:5173'
const base = { mode: 'dark', look: 'gnome', tokens: { '--desk-accent': '#3478f6' } }

describe('isPlainValue', () => {
  it.each([
    '#3478f6',
    'rgb(52 120 246 / 50%)',
    'oklch(0.7 0.1 250)',
    '12px',
    'calc(100% - 2rem)',
    "'Ubuntu', system-ui, sans-serif",
    'linear-gradient(180deg, #000, #222)',
    'var(--desk-accent)',
    '600',
  ])('takes %s', value => expect(isPlainValue(value)).toBe(true))

  it.each([
    'url(https://elsewhere.example/x.png)',
    'URL(x)',
    'image-set("a.png" 1x)',
    '\\75rl(x)',
    'red; background: blue',
    'red}body{display:none',
    '@import "x"',
    'expression(alert(1))',
    'x'.repeat(301),
  ])('refuses %s', value => expect(isPlainValue(value)).toBe(false))

  it.each(EASINGS_TAKEN)('takes the easing %s (#637)', value => expect(isPlainValue(value)).toBe(true))
  it.each(EASINGS_REFUSED)('refuses the easing %s (#637)', value => expect(isPlainValue(value)).toBe(false))
})

describe('checkTheme', () => {
  it('passes a plain theme, keeping only its own fields', () => {
    const checked = checkTheme({ ...base, extra: 'dropped' }, ORIGIN)
    expect(checked).toEqual({ ok: true, theme: base })
  })

  it('refuses a token that loads something', () => {
    const checked = checkTheme({ ...base, tokens: { '--desk-ground': 'url(https://elsewhere.example/track.png)' } }, ORIGIN)
    expect(checked.ok).toBe(false)
  })

  it('passes a host’s easing of four numbers, and refuses any other (#637)', () => {
    for (const ease of EASINGS_TAKEN) {
      expect(checkTheme({ ...base, tokens: { '--desk-ease': ease } }, ORIGIN)).toEqual({ ok: true, theme: { ...base, tokens: { '--desk-ease': ease } } })
    }
    for (const ease of EASINGS_REFUSED) {
      expect(checkTheme({ ...base, tokens: { '--desk-ease': ease } }, ORIGIN)).toEqual({ ok: false, reason: '--desk-ease is not a plain value' })
    }
  })

  it('refuses a token that is not a custom property', () => {
    expect(checkTheme({ ...base, tokens: { background: 'red' } }, ORIGIN).ok).toBe(false)
  })

  it('refuses a mode or look it does not know', () => {
    expect(checkTheme({ ...base, mode: 'sepia' }, ORIGIN).ok).toBe(false)
    expect(checkTheme({ ...base, look: 'amiga' }, ORIGIN).ok).toBe(false)
  })

  it("takes fonts from the publisher's origin or data:, resolved", () => {
    const checked = checkTheme(
      {
        ...base,
        fonts: [
          { family: 'Ubuntu', src: '/fonts/ubuntu.woff2', weight: '400' },
          { family: 'Inline', src: 'data:font/woff2;base64,AAAA' },
        ],
      },
      ORIGIN,
    )
    expect(checked.ok && checked.theme.fonts?.map(f => f.src)).toEqual([`${ORIGIN}/fonts/ubuntu.woff2`, 'data:font/woff2;base64,AAAA'])
  })

  it('refuses a font from another origin, or another port of the same host', () => {
    expect(checkTheme({ ...base, fonts: [{ family: 'X', src: 'https://fonts.example/x.woff2' }] }, ORIGIN).ok).toBe(false)
    expect(checkTheme({ ...base, fonts: [{ family: 'X', src: 'http://127.0.0.1:9999/x.woff2' }] }, ORIGIN).ok).toBe(false)
    expect(checkTheme({ ...base, fonts: [{ family: 'X', src: 'data:text/html,<script>' }] }, ORIGIN).ok).toBe(false)
  })

  it('takes a colour, a gradient or an image from the publisher as wallpaper, and nothing else', () => {
    expect(checkTheme({ ...base, wallpaper: '#101820' }, ORIGIN).ok).toBe(true)
    expect(checkTheme({ ...base, wallpaper: 'linear-gradient(#000, #123)' }, ORIGIN).ok).toBe(true)
    const image = checkTheme({ ...base, wallpaper: '/wall.jpg' }, ORIGIN)
    expect(image.ok && image.theme.wallpaper).toBe(`${ORIGIN}/wall.jpg`)
    expect(checkTheme({ ...base, wallpaper: 'https://elsewhere.example/wall.jpg' }, ORIGIN).ok).toBe(false)
    expect(checkTheme({ ...base, wallpaper: 'data:image/svg+xml,<svg/>' }, ORIGIN).ok).toBe(false)
  })

  it("takes an image wallpaper from an app served on its own scheme, as it does a font", () => {
    const image = checkTheme({ ...base, wallpaper: 'app://garage/wall.jpg' }, 'app://garage')
    expect(image.ok && image.theme.wallpaper).toBe('app://garage/wall.jpg')
    expect(checkTheme({ ...base, wallpaper: 'app://other/wall.jpg' }, 'app://garage').ok).toBe(false)
  })
})
