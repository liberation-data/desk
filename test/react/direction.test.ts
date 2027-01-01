// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { lineKey, readsRightToLeft } from '../../src/react/direction.js'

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

/* Which way along the line an arrow points, read where the key lands (desk#601). */
describe('lineKey', () => {
  afterEach(() => document.body.replaceChildren())

  it('is Left for the start and Right for the end, swapped where the element reads right to left', () => {
    const outer = document.body.appendChild(document.createElement('div'))
    const inner = outer.appendChild(document.createElement('div'))
    expect(lineKey({ key: 'ArrowLeft', currentTarget: inner })).toBe('start')
    expect(lineKey({ key: 'ArrowRight', currentTarget: inner })).toBe('end')
    outer.dir = 'rtl'
    expect(lineKey({ key: 'ArrowLeft', currentTarget: inner })).toBe('end')
    expect(lineKey({ key: 'ArrowRight', currentTarget: inner })).toBe('start')
    inner.dir = 'ltr'
    expect(lineKey({ key: 'ArrowLeft', currentTarget: inner })).toBe('start')
  })

  it('is undefined for any other key, Up, Down, Home and End among them', () => {
    const element = document.body.appendChild(document.createElement('div'))
    element.dir = 'rtl'
    for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'a']) expect(lineKey({ key, currentTarget: element })).toBeUndefined()
  })
})
