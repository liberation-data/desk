import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, hex, mix } from '../contrast.js'
import { parse } from '../stylesheet.js'

/*
 * The focus of a field that takes text (#346): its own edge in the focus ring's colour with a soft halo, not a second line round it.
 * Forced colours drop the shadow, so the outline, clear otherwise, shows there.
 */
const css = (part: string) => parse([{ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }])
const FIELDS = [['controls', '.desk-input:focus-visible'], ['controls', '.desk-token-field:has(.desk-token-input:focus-visible)'], ['conversation', '.desk-composer-field:focus-visible'], ['editor', '.desk-editor:focus-within']] as const

describe("a text field's focus (#346)", () => {
  it.each(FIELDS)('in %s, %s: the focus ring on its edge, a halo, and an outline only for forced colours', (part, selector) => {
    const rules = css(part).filter(rule => rule.opened.includes(selector))
    const plain = rules.filter(rule => rule.at.length === 0)
    expect(plain).toHaveLength(1)
    expect(plain[0]!.decls.get('border-color')).toBe('var(--desk-focus-ring)')
    expect(plain[0]!.decls.get('box-shadow')).toMatch(/^0 0 0 3px color-mix\(in srgb, var\(--desk-focus-ring\)/)
    expect(plain[0]!.decls.get('outline')).toBe('2px solid transparent')
    const forced = rules.find(rule => rule.at.some(at => at.includes('forced-colors')))?.decls
    expect(forced?.get('outline') ?? forced?.get('outline-color')).toMatch(/Highlight$/)
  })

  it('on a field with an error, the edge stays the bad colour and grows heavier, so the focus still shows', () => {
    const rules = css('controls')
    expect(rules.find(rule => rule.opened.includes('.desk-field[data-invalid] .desk-input'))?.decls.get('border-color')).toBe('var(--desk-bad)')
    expect(rules.find(rule => rule.opened.includes('.desk-field[data-invalid] .desk-input:focus-visible'))?.decls.get('box-shadow')).toMatch(/^0 0 0 1px var\(--desk-bad\), /)
  })

  it('keeps the ring of a tour that points at the field', () => {
    const ring = css('setup').find(rule => rule.opened.includes(':root [data-desk-tour-pointed]:is(.desk-input, .desk-composer-field, .desk-editor)'))
    expect(ring?.decls.get('outline-color')).toBe('var(--desk-accent-mark)')
  })

  it.each([['light', false], ['dark', true]] as const)('holds 3:1 in %s by its edge alone: on what is round the field, and on the fill in it', (_, dark) => {
    const token = (name: string) => css('tokens').filter(rule => rule.decls.has(name) && (dark || rule.opened.includes(':root'))).at(-1)!.decls.get(name)!
    const accent = hex(token('--desk-accent'))
    const fill = (ground: ReturnType<typeof hex>) => dark ? mix([0, 0, 0], ground, 0.35) : hex(token('--desk-field-bg'))
    if (dark) expect(token('--desk-field-bg')).toBe('rgb(0 0 0 / 35%)')
    for (const name of ['--desk-surface', '--desk-titlebar', '--desk-ground']) {
      const ground = hex(token(name))
      expect(contrast(accent, ground), name).toBeGreaterThanOrEqual(3)
      expect(contrast(accent, fill(ground)), `the fill on ${name}`).toBeGreaterThanOrEqual(3)
    }
    // On the dark page the accent itself is 2.8:1 (the ring, lighter, holds there: lightLayers.test.ts); against the field's own fill it holds.
    const page = mix(accent, hex(token('--desk-page')), parseFloat(token('--desk-page-tint')) / 100)
    expect(contrast(accent, fill(page)), 'the fill on --desk-page').toBeGreaterThanOrEqual(3)
  })

  it('a bare editor, with no edge of its own, has neither', () => {
    const bare = css('editor').find(rule => rule.opened.includes('.desk-editor[data-bare]:focus-within'))
    expect(bare?.decls.get('box-shadow')).toBe('none')
    expect(bare?.decls.get('outline')).toBe('0')
  })
})
