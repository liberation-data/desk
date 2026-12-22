import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * A default button's hover (#243) moves the accent away from its text: 12% of the colour opposite the on-accent ink,
 * so with white text it darkens. It used to mix in 12% white, which lowered the label under WCAG's 4.5:1 on hover
 * (4.11 on Desk's own accent). Checked from the rule itself and, by WCAG's arithmetic, from the tokens.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])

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
/** color-mix(in srgb, a share%, b): a straight mix of the sRGB channels. */
const mix = (a: Rgb, b: Rgb, share: number) => a.map((c, i) => c * share + b[i]! * (1 - share)) as unknown as Rgb
/** oklch(from ink round(1 - l) 0 h): black for a light ink, white for a dark one (round() snaps the lightness). */
const opposite = (ink: Rgb): Rgb => (luminance(ink) > 0.5 ? [0, 0, 0] : [255, 255, 255])

const HOVER = 'color-mix(in srgb, oklch(from var(--desk-on-accent) round(1 - l) 0 h) 12%, var(--desk-accent-filled))'

describe("a default button's hover (#243)", () => {
  const hovers = controls.filter(rule => rule.selectors.includes('.desk-button[data-intent="default"]:hover:not(:disabled)') && rule.decls.has('background'))

  it('mixes toward the opposite of the on-accent ink, not toward white, where round() in relative colour is supported', () => {
    const [plain, guarded] = hovers
    expect(hovers).toHaveLength(2)
    expect(guarded!.at).toEqual(['@supports (color: oklch(from white round(1 - l) 0 h))'])
    expect(guarded!.decls.get('background')).toBe(HOVER)
    // Without that support the var() rule would leave no background at all, so a plain rule comes first.
    expect(plain!.at).toEqual([])
    expect(plain!.decls.get('background')).toBe('color-mix(in srgb, #000 12%, var(--desk-accent-filled))')
  })

  for (const dark of [false, true]) {
    it(`keeps the label at 4.5:1 or more, and no lower than at rest, in ${dark ? 'dark' : 'light'}`, () => {
      const value = (name: string) => token(name, dark) ?? token(name, false) ?? ''
      const accent = hex(value('--desk-accent'))
      const ink = hex(value('--desk-on-accent'))
      const hover = mix(opposite(ink), accent, 0.12)
      expect(contrast(ink, hover)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ink, hover)).toBeGreaterThan(contrast(ink, accent))
    })
  }

  it('would lighten toward white under dark text, an app with a light accent', () => {
    const accent = hex('#a5b4fc')
    const ink: Rgb = [17, 24, 39]
    expect(contrast(ink, mix(opposite(ink), accent, 0.12))).toBeGreaterThan(contrast(ink, accent))
  })
})
