import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '../stylesheet.js'

/*
 * A Mac's scroll bar is drawn over a list's content, 16px wide under the pointer (#351): what a row ends with, a time
 * or a count, stays clear of it by the list's own padding and the row's together.
 */

const SCROLL_BAR = 16
const css = (part: string) => parse([{ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }])
const tokens = css('tokens')
const token = (name: string) => tokens.map(rule => rule.decls.get(name)).find(Boolean) ?? ''

/** Pixels of a length made of px, tokens and one subtraction. */
const px = (value: string): number => {
  const plain = value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => token(name)).replace(/^calc\((.*)\)$/, '$1')
  return plain.split(' - ').map(parseFloat).reduce((a, b) => a - b)
}
const declared = (part: string, selector: string, name: string) => css(part).filter(rule => rule.selectors.includes(selector)).map(rule => rule.decls.get(name)).find(Boolean) ?? ''
/** The end of a `padding-inline` pair, or `padding-inline-end` itself. */
const end = (part: string, selector: string) => declared(part, selector, 'padding-inline-end') || (/ (calc\([^)]*\)[^)]*\)[^)]*\))$/.exec(declared(part, selector, 'padding-inline'))?.[1] ?? '')

describe('room for the scroll bar (#351)', () => {
  it('is more than a Mac’s scroll bar', () => expect(px(token('--desk-scroll-room'))).toBeGreaterThan(SCROLL_BAR))

  it.each([
    ['search', '.desk-search-results', '.desk-search-row'],
    ['search', '.desk-search-results', '.desk-search-group'],
    ['controls', '.desk-popup-list', '.desk-popup-option'],
    ['controls', '.desk-outline', '.desk-outline-row'],
    ['controls', '.desk-sidebar', '.desk-sidebar-item'],
    ['controls', '.desk-sidebar', '.desk-sidebar-heading'],
    ['controls', '.desk-sidebar', '.desk-sidebar-footer'],
  ])('%s: %s leaves it after %s', (part, list, row) => {
    expect(declared(part, list, 'overflow-y')).toBe('auto')
    expect(px(declared(part, list, 'padding')) + px(end(part, row))).toBe(px(token('--desk-scroll-room')))
  })

  it.each([['menus', '.desk-menu'], ['looks', '[data-look="gnome"] .desk-menu'], ['looks', '[data-look="windows"] .desk-menu']])('a menu leaves it in every look: %s, %s', (part, menu) => {
    for (const row of ['.desk-menu-item', '.desk-menu-header'])
      expect(px(declared(part, menu, 'padding')) + px(end('menus', row)), row).toBeGreaterThanOrEqual(px(token('--desk-scroll-room')))
  })

  it('a table’s last column leaves it, as its wrap has no padding', () => {
    expect(declared('controls', '.desk-table-wrap', 'padding')).toBe('')
    expect(end('controls', '.desk-table tr > :last-child')).toBe('var(--desk-scroll-room)')
  })
})
