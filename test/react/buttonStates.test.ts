import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * A button's states by intent (#247). The plain hover and pressed rules (`.desk-button:hover:not(:disabled)`,
 * `.desk-button:active:not(:disabled)`) outrank an intent's own rule, so each intent states its own: a pressed default
 * button keeps its fill, and a hovered default or destructive button keeps its own edge.
 */

const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const rules = (selector: string, name: string) => controls.filter(rule => rule.selectors.includes(selector) && rule.decls.has(name))
const plain = (selector: string, name: string) => rules(selector, name).find(rule => rule.at.length === 0)

const DEFAULT = '.desk-button[data-intent="default"]'
const DESTRUCTIVE = '.desk-button[data-intent="destructive"]'

describe("a button's states, by intent (#247)", () => {
  it('fills a pressed default button with the accent, further from its label than on hover, everywhere the hover is', () => {
    for (const at of [[], ['@supports (color: oklch(from white round(1 - l) 0 h))']]) {
      const hover = rules(`${DEFAULT}:hover:not(:disabled)`, 'background').find(rule => JSON.stringify(rule.at) === JSON.stringify(at))!
      const active = rules(`${DEFAULT}:active:not(:disabled)`, 'background').find(rule => JSON.stringify(rule.at) === JSON.stringify(at))!
      expect(active.decls.get('background')).toContain('var(--desk-accent)')
      expect(active.decls.get('background')).toContain('20%')
      // Pressed while hovered: the later rule of the same weight wins.
      expect(active.order).toBeGreaterThan(hover.order)
    }
  })

  it("gives a hovered or pressed default button its fill's edge, not the plain hover's", () => {
    expect(plain(`${DEFAULT}:hover:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe('transparent')
    expect(plain(`${DEFAULT}:active:not(:disabled)`, 'border-color')?.decls.get('border-color')).toBe('transparent')
  })

  it('keeps a hovered destructive button its bad edge, and gives a pressed one its own ground', () => {
    expect(plain(`${DESTRUCTIVE}:hover:not(:disabled)`, 'border-color')?.decls.get('border-color')).toContain('var(--desk-bad)')
    const active = plain(`${DESTRUCTIVE}:active:not(:disabled)`, 'background')!
    expect(active.decls.get('background')).toContain('var(--desk-bad)')
    expect(active.order).toBeGreaterThan(plain(`${DESTRUCTIVE}:hover:not(:disabled)`, 'background')!.order)
  })

  it('outranks the plain hover and pressed rules: an intent and a state over a state alone', () => {
    const weight = (selector: string) => (selector.match(/[.:[]/g) ?? []).length - (selector.match(/:not\(/g) ?? []).length
    expect(weight(`${DEFAULT}:active:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:active:not(:disabled)'))
    expect(weight(`${DESTRUCTIVE}:hover:not(:disabled)`)).toBeGreaterThan(weight('.desk-button:hover:not(:disabled)'))
  })
})

describe("a destructive button's label on its tinted ground (#247)", () => {
  it('moves toward the ink when hovered or pressed, so it keeps 4.5:1 on the tint', () => {
    for (const state of ['hover', 'active']) {
      const color = plain(`${DESTRUCTIVE}:${state}:not(:disabled)`, 'color')?.decls.get('color')
      expect(color).toContain('var(--desk-bad)')
      expect(color).toContain('var(--desk-ink)')
    }
  })

  it('transitions the label colour with the ground and edge, so the change on hover is not a jump', () => {
    const parts = plain('.desk-button', 'transition')!.decls.get('transition')!.split(', ').map(part => part.split(' '))
    expect(parts.map(([property]) => property)).toEqual(expect.arrayContaining(['background', 'border-color', 'color']))
    // HIG.md, Motion: 120 ms for small feedback, the same for each so the label, ground and edge change together.
    for (const [, ...timing] of parts) expect(timing.join(' ')).toBe('.12s var(--desk-ease)')
  })

  // WCAG's arithmetic on the tokens, as in defaultHover.test.ts: the label and the grounds these rules give it.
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
  const mix = (a: Rgb, b: Rgb, share: number) => a.map((c, i) => c * share + b[i]! * (1 - share)) as unknown as Rgb

  for (const dark of [false, true]) {
    it(`keeps 4.5:1 hovered and pressed, and a pressed default button's label too, in ${dark ? 'dark' : 'light'}`, () => {
      const value = (name: string) => hex(token(name, dark) ?? token(name, false) ?? '')
      const [bad, ink, surface] = [value('--desk-bad'), value('--desk-ink'), value('--desk-surface')]
      const label = mix(bad, ink, 0.7)
      expect(contrast(label, mix(bad, surface, 0.12))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(label, mix(bad, surface, 0.2))).toBeGreaterThanOrEqual(4.5)
      const onAccent = value('--desk-on-accent')
      const opposite: Rgb = luminance(onAccent) > 0.5 ? [0, 0, 0] : [255, 255, 255]
      expect(contrast(onAccent, mix(opposite, value('--desk-accent'), 0.2))).toBeGreaterThanOrEqual(4.5)
    })
  }
})
