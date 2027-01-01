// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { readsRightToLeft } from '../../src/react/direction.js'

/* Whether an element reads right to left, from its computed direction (desk#599). */
describe('readsRightToLeft', () => {
  afterEach(() => document.body.replaceChildren())

  it('reads a dir on the element or any ancestor, the nearest winning', () => {
    const outer = document.body.appendChild(document.createElement('div'))
    outer.dir = 'rtl'
    const inner = outer.appendChild(document.createElement('span'))
    expect(readsRightToLeft(outer)).toBe(true)
    expect(readsRightToLeft(inner)).toBe(true)
    inner.dir = 'ltr'
    expect(readsRightToLeft(inner)).toBe(false)
  })

  it('is false with no element, or one in a document with no window, as on a server', () => {
    expect(readsRightToLeft(null)).toBe(false)
    expect(readsRightToLeft(undefined)).toBe(false)
    const away = document.implementation.createHTMLDocument('').createElement('div')
    away.dir = 'rtl'
    expect(readsRightToLeft(away)).toBe(false)
  })
})
