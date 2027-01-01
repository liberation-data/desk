import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * A button's states by intent (#247). The plain hover and pressed rules (`.desk-button:hover:not(:disabled)`,
 * `.desk-button:active:not(:disabled)`) outrank an intent's own rule, so each intent states its own: a pressed default
 * button keeps its fill, and a hovered default or destructive button keeps its own edge, as at rest (#458). A
 * destructive button is filled (#250), as the default is; a quiet one has no edge in any state (#251).
 */

const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const rules = (selector: string, name: string) => controls.filter(rule => rule.opened.includes(selector) && rule.decls.has(name))
const plain = (selector: string, name: string) => rules(selector, name).find(rule => rule.at.length === 0)

const DEFAULT = '.desk-button[data-intent="default"]'
const DESTRUCTIVE = '.desk-button[data-intent="destructive"]'
const QUIET = '.desk-button[data-intent="quiet"]'

describe("a button's states, by intent (#247)", () => {
  it('fills a pressed default button with the accent, further from its label than on hover, everywhere the hover is', () => {
    for (const at of [[], ['@supports (color: oklch(from white round(1 - l) 0 h))']]) {
      const hover = rules(`${DEFAULT}:hover:not(:disabled)`, 'background').find(rule => JSON.stringify(rule.at) === JSON.stringify(at))!
      const active = rules(`${DEFAULT}:active:not(:disabled)`, 'background').find(rule => JSON.stringify(rule.at) === JSON.stringify(at))!
      expect(active.decls.get('background')).toContain('var(--desk-accent-filled)')
      expect(active.decls.get('background')).toContain('20%')
      // Pressed while hovered: the later rule of the same weight wins.
      expect(active.order).toBeGreaterThan(hover.order)
    }
  })

  it("keeps a hovered or pressed default button's edge as it is at rest, not the plain hover's (#458)", () => {
    const rest = plain(DEFAULT, 'border-color')?.decls.get('border-color')
    expect(rest).toBe('color-mix(in srgb, var(--desk-ink) 20%, var(--desk-accent-filled))')
    expect(plain(`${DEFAULT}:hover:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe(rest)
    expect(plain(`${DEFAULT}:active:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe(rest)
  })

  it('fills a destructive button in the deep bad colour with white words, and moves it from its words on hover and further pressed (#250)', () => {
    const rest = plain(DESTRUCTIVE, 'background')!.decls
    expect(rest.get('background')).toBe('var(--desk-bad-fill)')
    expect(rest.get('border-color')).toBe('color-mix(in srgb, var(--desk-ink) 20%, var(--desk-bad-fill))')
    expect(rest.get('color')).toBe('var(--desk-on-bad-fill)')
    for (const at of [[], ['@supports (color: oklch(from white round(1 - l) 0 h))']]) {
      const find = (state: string) => rules(`${DESTRUCTIVE}:${state}:not(:disabled)`, 'background').find(rule => JSON.stringify(rule.at) === JSON.stringify(at))!
      expect(find('hover').decls.get('background')).toContain('12%, var(--desk-bad-fill)')
      expect(find('active').decls.get('background')).toContain('20%, var(--desk-bad-fill)')
      expect(find('active').order).toBeGreaterThan(find('hover').order)
    }
    for (const state of ['hover', 'active']) {
      expect(plain(`${DESTRUCTIVE}:${state}:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe(rest.get('border-color'))
      expect(plain(`${DESTRUCTIVE}:${state}:not(:disabled)`, 'color')).toBeUndefined()
    }
  })

  it('tints a quiet button on hover and more pressed, with no edge, and shows the edge in forced colours instead (#251)', () => {
    expect(plain(`${QUIET}:hover:not(:disabled)`, 'background')?.decls.get('background')).toBe('color-mix(in srgb, var(--desk-ink) 8%, transparent)')
    expect(plain(`${QUIET}:active:not(:disabled)`, 'background')?.decls.get('background')).toBe('color-mix(in srgb, var(--desk-ink) 14%, transparent)')
    for (const state of ['hover', 'active']) {
      expect(plain(`${QUIET}:${state}:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe('transparent')
      const forced = rules(`${QUIET}:${state}:not(:disabled)`, 'border-color').find(rule => rule.at.some(a => a.includes('forced-colors: active')))
      expect(forced?.decls.get('border-color')).toBe('Highlight')
    }
  })

  it('outranks the plain hover and pressed rules: an intent and a state over a state alone', () => {
    const weight = (selector: string) => (selector.match(/[.:[]/g) ?? []).length - (selector.match(/:not\(/g) ?? []).length
    expect(weight(`${DEFAULT}:active:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:active:not(:disabled)'))
    expect(weight(`${DESTRUCTIVE}:hover:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:hover:not(:disabled)'))
    expect(weight(`${QUIET}:hover:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:hover:not(:disabled)'))
    expect(weight(`${QUIET}:active:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:active:not(:disabled)'))
  })
})

describe("a filled button's words, and its motion", () => {
  it('transitions the label colour with the ground and edge, so the change on hover is not a jump', () => {
    const parts = plain('.desk-button', 'transition')!.decls.get('transition')!.split(', ').map(part => part.split(' '))
    expect(parts.map(([property]) => property)).toEqual(expect.arrayContaining(['background', 'border-color', 'color']))
    // HIG.md, Motion: 120 ms for small feedback (--desk-duration-feedback, desk#611), the same for each so the label,
    // ground and edge change together.
    for (const [, ...timing] of parts) expect(timing.join(' ')).toBe('var(--desk-duration-feedback) var(--desk-ease)')
  })

  // WCAG's arithmetic on the tokens, as in defaultHover.test.ts: the label and the grounds these rules give it.
  const token = (name: string, dark: boolean) =>
    tokens
      .filter(rule => rule.decls.has(name) && (dark ? rule.opened.some(s => s.includes('dark')) : rule.opened.includes(':root') && rule.at.length === 0))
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
  const mix = (a: Rgb, b: Rgb, share: number) => a.map((c, i) => c * share + b[i]! * (1 - share)) as unknown as Rgb

  for (const dark of [false, true]) {
    it(`keeps 4.5:1 on a default or destructive button at rest, hovered and pressed, in ${dark ? 'dark' : 'light'}`, () => {
      const value = (name: string) => hex(token(name, dark) ?? token(name, false) ?? '')
      for (const [fill, words] of [['--desk-accent', '--desk-on-accent'], ['--desk-bad-fill', '--desk-on-bad-fill']] as const) {
        const on = value(words)
        const opposite: Rgb = luminance(on) > 0.5 ? [0, 0, 0] : [255, 255, 255]
        for (const share of [0, 0.12, 0.2]) expect(contrast(on, mix(opposite, value(fill), share)), `${fill} ${share}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
