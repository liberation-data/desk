import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * The focus of a field that takes text (#346): its own edge in the accent with a soft halo, not a second line round it.
 * Forced colours drop the shadow, so the outline, clear otherwise, shows there.
 */
const css = (part: string) => parse([{ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }])
const FIELDS = [['controls', '.desk-input:focus-visible'], ['conversation', '.desk-composer-field:focus-visible'], ['editor', '.desk-editor:focus-within']] as const

describe("a text field's focus (#346)", () => {
  it.each(FIELDS)('in %s, %s: the accent on its edge, a halo, and an outline only for forced colours', (part, selector) => {
    const rules = css(part).filter(rule => rule.selectors.includes(selector))
    const plain = rules.filter(rule => rule.at.length === 0)
    expect(plain).toHaveLength(1)
    expect(plain[0]!.decls.get('border-color')).toBe('var(--desk-accent)')
    expect(plain[0]!.decls.get('box-shadow')).toMatch(/^0 0 0 3px color-mix\(in srgb, var\(--desk-accent\)/)
    expect(plain[0]!.decls.get('outline')).toBe('2px solid transparent')
    expect(rules.find(rule => rule.at.some(at => at.includes('forced-colors')))?.decls.get('outline-color')).toBe('Highlight')
  })

  it('on a field with an error, the edge stays the bad colour and grows heavier, so the focus still shows', () => {
    const rules = css('controls')
    expect(rules.find(rule => rule.selectors.includes('.desk-field[data-invalid] .desk-input'))?.decls.get('border-color')).toBe('var(--desk-bad)')
    expect(rules.find(rule => rule.selectors.includes('.desk-field[data-invalid] .desk-input:focus-visible'))?.decls.get('box-shadow')).toMatch(/^0 0 0 1px var\(--desk-bad\), /)
  })

  it('a bare editor, with no edge of its own, has neither', () => {
    const bare = css('editor').find(rule => rule.selectors.includes('.desk-editor[data-bare]:focus-within'))
    expect(bare?.decls.get('box-shadow')).toBe('none')
    expect(bare?.decls.get('outline')).toBe('0')
  })
})
