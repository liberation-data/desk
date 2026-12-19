// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, hex, mix } from '../contrast.js'
import { parse } from '../stylesheet.js'

/*
 * The line round a window (#345). In dark, two windows' title bars are the same near-black and a black shadow doesn't
 * show on it, so the line alone tells one from the other; the rule's colour, a separator's, is about 1.3:1 there.
 */

const css = (part: string) => parse([{ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }])
const tokens = css('tokens')
const dark = tokens.filter(rule => rule.selectors.some(s => s.includes('dark') || s.includes(':not([data-theme="light"])')))
const token = (name: string) => dark.map(rule => rule.decls.get(name)).find(Boolean) ?? ''

describe('the window edge (#345)', () => {
  it('is 2:1 or more in dark on what a window sits over, where the rule is not', () => {
    const rule = hex(token('--desk-rule'))
    const edge = mix(hex(token('--desk-ink')), rule, parseFloat(token('--desk-window-edge-ink')) / 100)
    for (const name of ['--desk-titlebar', '--desk-surface', '--desk-ground']) {
      expect(contrast(edge, hex(token(name))), name).toBeGreaterThanOrEqual(2)
      expect(contrast(rule, hex(token(name))), name).toBeLessThan(2)
    }
  })

  it('is the same whether dark is the device\'s or chosen, and the rule itself in light', () => {
    const shares = tokens.filter(rule => rule.decls.has('--desk-window-edge-ink')).map(rule => rule.decls.get('--desk-window-edge-ink'))
    expect(shares).toEqual(['0%', token('--desk-window-edge-ink'), token('--desk-window-edge-ink')])
  })

  it('is every window\'s, worked out on the window, the key one\'s in each look too', () => {
    const at = (part: string, selector: string, name: string) => css(part).find(rule => rule.selectors.includes(selector) && rule.decls.has(name) && rule.at.length === 0)?.decls.get(name)
    expect(at('windows', '.desk-window', '--desk-window-edge')).toBe('color-mix(in srgb, var(--desk-ink) var(--desk-window-edge-ink), var(--desk-rule))')
    expect(at('windows', '.desk-window', 'border')).toBe('1px solid var(--desk-window-edge)')
    expect(at('windows', '.desk-window[data-focused]', 'border-color')).toContain('var(--desk-window-edge)')
    expect(at('looks', ':where([data-look="gnome"]) .desk-window[data-focused]', 'border-color')).toBe('var(--desk-window-edge)')
  })

  it('is not drawn round a filled window, key or not, in any look', () => {
    const style = document.createElement('style')
    style.textContent = ['tokens', 'windows', 'looks'].map(part => readFileSync(`src/css/${part}.css`, 'utf8')).join('\n')
    document.head.append(style)
    const edge = (attributes: string) => {
      document.body.innerHTML = `<section class="desk-window" ${attributes}></section>`
      return getComputedStyle(document.body.firstElementChild!).borderTopColor
    }
    const clear = edge('style="border-color: transparent"')
    try {
      for (const look of ['mac', 'gnome', 'windows']) {
        document.documentElement.dataset.look = look
        expect(edge('data-mode="filled"'), look).toBe(clear)
        expect(edge('data-mode="filled" data-focused'), look).toBe(clear)
        expect(edge('data-mode="floating" data-focused'), look).not.toBe(clear)
      }
    } finally {
      delete document.documentElement.dataset.look
      document.body.innerHTML = ''
      style.remove()
    }
  })
})
