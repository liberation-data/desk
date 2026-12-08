import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { inMedia, parse } from '../stylesheet.js'

/*
 * Text on the wallpaper (#204): ink on a panel of the surface. Its opacity is the least that holds ink at 4.5:1
 * on the worst place measured, the green end of a host's gradient, #1e3a8a → #10b981: checked here from the
 * tokens themselves, by WCAG's arithmetic, over the gradient's every step.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const windows = parse([{ part: 'windows', css: readFileSync('src/css/windows.css', 'utf8') }])

const token = (name: string, dark: boolean) =>
  tokens
    .filter(rule => rule.decls.has(name) && (dark ? rule.selectors.some(s => s.includes('dark')) : rule.selectors.includes(':root') && rule.at.length === 0))
    .at(-1)
    ?.decls.get(name)

type Rgb = readonly [number, number, number]
const hex = (value: string): Rgb => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(c => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
const over = (under: Rgb, top: Rgb, alpha: number) => under.map((c, i) => c * (1 - alpha) + top[i]! * alpha) as unknown as Rgb

const from = hex('#1e3a8a')
const to = hex('#10b981')
const gradient = Array.from({ length: 101 }, (_, step) => over(from, to, step / 100))
/** The worst contrast of `ink` over the gradient under a panel of `surface` at `opacity` (a percentage), less `less`. */
const worst = (ink: Rgb, surface: Rgb, opacity: string, less = 0) =>
  Math.min(...gradient.map(under => contrast(ink, over(under, surface, parseFloat(opacity) / 100 - less))))

describe('text on the wallpaper (#204)', () => {
  for (const dark of [false, true]) {
    const look = dark ? 'dark' : 'light'
    const surface = () => hex(token('--desk-surface', dark)!)
    const opacity = () => token('--desk-stage-panel-opacity', dark)!

    it(`holds the ${look} ink at 4.5:1 on the measured gradient's worst place, on the most see-through panel that does`, () => {
      const ink = hex(token('--desk-ink', dark)!)
      expect(worst(ink, surface(), opacity())).toBeGreaterThanOrEqual(4.5)
      // As light as it can be: a point less and it fails there.
      expect(worst(ink, surface(), opacity(), 0.01)).toBeLessThan(4.5)
    })

    it(`would fail with the ${look} muted, which is why muted is ink on the wallpaper`, () => {
      expect(worst(hex(token('--desk-muted', dark)!), surface(), opacity())).toBeLessThan(4.5)
    })
  }

  it('draws on-wallpaper text, its muted too, in the stage ink, on a panel of the surface with the look\'s corners', () => {
    const rule = windows.find(rule => rule.selectors.includes('.desk-on-wallpaper') && rule.at.length === 0)!
    expect(rule.decls.get('color')).toBe('var(--desk-stage-ink, var(--desk-ink))')
    expect(rule.decls.get('--desk-muted')).toBe('var(--desk-stage-ink, var(--desk-ink))')
    expect(rule.decls.get('background')).toBe('color-mix(in srgb, var(--desk-surface) var(--desk-stage-panel-opacity), transparent)')
    expect(rule.decls.get('border-radius')).toBe('var(--desk-radius)')
  })

  it('sets the dark opacity alike where the system asks for dark and where the page does', () => {
    const dark = tokens.filter(rule => rule.decls.has('--desk-stage-panel-opacity') && rule.selectors.some(s => s.includes('dark') || s.includes(':not([data-theme="light"])')))
    expect(dark.map(rule => rule.decls.get('--desk-stage-panel-opacity'))).toEqual(['42%', '42%'])
    expect(dark.some(rule => inMedia(rule, 'prefers-color-scheme: dark'))).toBe(true)
  })

  it('takes the ink of a theme set below the root, where the panel is', () => {
    // Declared on the root, var(--desk-ink) would be resolved there and inherited as that: a theme or a look that sets
    // its own ink on an element the panel is in (GNOME's dark widget, a desk's theme) unseen.
    expect([...tokens, ...windows].filter(rule => rule.decls.has('--desk-stage-ink')).flatMap(rule => rule.selectors)).toEqual([])
  })

  it('is the opaque surface where the person asks for less transparency', () => {
    const rule = windows.find(rule => rule.selectors.includes('.desk-on-wallpaper') && inMedia(rule, 'prefers-reduced-transparency: reduce'))
    expect(rule?.decls.get('background')).toBe('var(--desk-surface)')
  })

  it('is Canvas under a forced palette, which would draw it in its alpha over the wallpaper', () => {
    const rule = windows.find(rule => rule.selectors.includes('.desk-on-wallpaper') && inMedia(rule, 'forced-colors: active'))
    expect(rule?.decls.get('background')).toBe('Canvas')
  })
})
