import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * The edge of an enabled control (#238): an app's --desk-control-edge, or 55% ink in the surface, which WCAG's
 * 1.4.11 wants at 3:1 against what is around the control: the surface, and the darker or lighter backgrounds Desk also
 * puts controls on (#240): the titlebar (wizard foot, shell bar), the page with its accent tint, and the ground.
 * --desk-rule, a separator's colour, is about 1.3:1. Checked here from the tokens themselves, by WCAG's arithmetic, and from the controls' own rules.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const parts = parse(['controls', 'conversation'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))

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

const EDGE = 'var(--desk-control-edge, color-mix(in srgb, var(--desk-ink) 55%, var(--desk-surface)))'
const decl = (selector: string, name: string) => parts.filter(rule => rule.selectors.includes(selector)).map(rule => rule.decls.get(name)).find(Boolean)

describe('the control edge (#238)', () => {
  for (const dark of [false, true]) {
    it(`is 3:1 or more against the surface in ${dark ? 'dark' : 'light'}, where the rule is not`, () => {
      const ink = hex(token('--desk-ink', dark) ?? '')
      const surface = hex(token('--desk-surface', dark) ?? '')
      expect(contrast(mix(ink, surface, 0.55), surface)).toBeGreaterThanOrEqual(3)
      expect(contrast(hex(token('--desk-rule', dark) ?? ''), surface)).toBeLessThan(3)
    })

    it(`is 3:1 or more against the titlebar, the tinted page and the ground in ${dark ? 'dark' : 'light'} (#240)`, () => {
      const value = (name: string) => token(name, dark) ?? token(name, false) ?? ''
      const edge = mix(hex(value('--desk-ink')), hex(value('--desk-surface')), 0.55)
      const page = mix(hex(value('--desk-accent')), hex(value('--desk-page')), parseFloat(value('--desk-page-tint')) / 100)
      for (const [name, background] of [['titlebar', hex(value('--desk-titlebar'))], ['page', page], ['ground', hex(value('--desk-ground'))]] as const) {
        expect(contrast(edge, background), name).toBeGreaterThanOrEqual(3)
      }
    })
  }

  it('is 3:1 or more in the GNOME look, whose bar, dash and widgets in front set their own dark ink and surface (#240)', () => {
    const looks = parse([{ part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') }])
    const at = (selector: string, name: string) => looks.find(rule => rule.selectors.includes(selector) && rule.decls.has(name))!.decls.get(name)!
    // rgb(r g b / a%) over white and over black: a translucent fill is somewhere between, whatever is under it.
    const over = (value: string) => {
      const [r, g, b, a] = value.match(/[\d.]+/g)!.map(Number) as [number, number, number, number]
      return [mix([r, g, b], [255, 255, 255], a / 100), mix([r, g, b], [0, 0, 0], a / 100)]
    }
    const surface = hex(at('[data-look="gnome"] .desk-dock', '--desk-surface'))
    const edge = mix(hex(at('[data-look="gnome"] .desk-dock', '--desk-ink')), surface, 0.55)
    const bar = over(at('[data-look="gnome"] .desk-menubar', 'background'))
    const glass = over(at('[data-look="gnome"] .desk-widget[data-front]', '--desk-dock-glass'))
    for (const background of [surface, ...bar, ...glass]) expect(contrast(edge, background)).toBeGreaterThanOrEqual(3)
  })

  it('is never set in the tokens, so the default is computed on the control and a scope below the root reaches it', () => {
    expect(tokens.filter(rule => rule.decls.has('--desk-control-edge'))).toEqual([])
  })

  it('edges every enabled control that is not the accent, computed where the control is', () => {
    for (const selector of ['.desk-button', '.desk-toggle', '.desk-input', '.desk-choice', '.desk-choice-mark', '.desk-popup-button', '.desk-composer-field']) {
      expect(decl(selector, 'border'), selector).toContain(EDGE)
    }
  })

  it('stays stronger on hover, and under the destructive intent, than the rule', () => {
    expect(decl('.desk-button:hover:not(:disabled)', 'border-color')).toContain(EDGE)
    expect(decl('.desk-button[data-intent="destructive"]', 'border-color')).toContain(EDGE)
    expect(decl('.desk-choice:hover:not([data-disabled])', 'border-color')).toContain(EDGE)
  })

  it('leaves disabled controls on the rule', () => {
    for (const selector of ['.desk-button:disabled', '.desk-toggle:disabled', '.desk-input:disabled', '.desk-choice[data-disabled]', '.desk-choice[data-disabled] .desk-choice-mark', '.desk-popup-button:disabled', '.desk-composer-field:disabled']) {
      expect(decl(selector, 'border-color'), selector).toBe('var(--desk-rule)')
    }
    // And dimmed, as the other disabled controls are: the fields were not before.
    for (const selector of ['.desk-input:disabled', '.desk-composer-field:disabled']) {
      expect(decl(selector, 'opacity'), selector).toBe('.45')
      expect(decl(selector, 'cursor'), selector).toBe('not-allowed')
    }
  })

  it('leaves a disabled default button its accent edge, a quiet one none, and a disabled switch that is on, or a chosen choice, the accent', () => {
    // Each pair is the same weight, so the later wins: the rule put on a disabled part must come before these.
    const at = (selector: string, name: string) => parts.find(rule => rule.selectors.includes(selector) && rule.decls.has(name))!.order
    const ruled = (selector: string) => parts.find(rule => rule.selectors.includes(selector) && rule.decls.get('border-color') === 'var(--desk-rule)')!.order
    expect(ruled('.desk-button:disabled')).toBeLessThan(at('.desk-button[data-intent="default"]', 'border-color'))
    expect(ruled('.desk-button:disabled')).toBeLessThan(at('.desk-button[data-intent="quiet"]', 'border-color'))
    expect(ruled('.desk-toggle:disabled')).toBeLessThan(at('.desk-toggle[aria-checked="true"]', 'border-color'))
    expect(ruled('.desk-choice[data-disabled]')).toBeLessThan(at('.desk-choice[data-chosen]', 'border-color'))
    expect(ruled('.desk-choice[data-disabled] .desk-choice-mark')).toBeLessThan(at('.desk-choice[data-chosen] .desk-choice-mark', 'border-color'))
    // And after the destructive intent, so a disabled destructive button is on the rule like the rest.
    expect(ruled('.desk-button:disabled')).toBeGreaterThan(at('.desk-button[data-intent="destructive"]', 'border-color'))
  })
})
