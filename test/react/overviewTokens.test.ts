// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { applyTheme } from '../../src/core/index.js'
import { checkTheme } from '../../src/host/index.js'

/*
 * The overview's background: three tokens derived from the theme in CSS. jsdom cascades custom
 * properties (it does not compute color-mix), so these check what each look and scheme resolves to,
 * and that a theme's own values win.
 */

const TOKENS = ['--desk-overview-fog', '--desk-overview-fog-far', '--desk-overview-shadow'] as const
const css = readFileSync('src/css/tokens.css', 'utf8') + readFileSync('src/css/looks.css', 'utf8')
const root = document.documentElement
/** As computed, without whitespace: jsdom and browsers space a value's commas differently. */
const value = (name: string) => getComputedStyle(root).getPropertyValue(name).replace(/\s/g, '')

let style: HTMLStyleElement
beforeAll(() => {
  style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
})
afterAll(() => style.remove())
afterEach(() => {
  root.removeAttribute('style')
  delete root.dataset.theme
  delete root.dataset.look
})

describe('the overview tokens', () => {
  for (const look of ['mac', 'gnome', 'windows']) {
    for (const scheme of ['light', 'dark'] as const) {
      it(`resolve in the ${look} look, ${scheme}`, () => {
        root.dataset.look = look
        root.dataset.theme = scheme
        // The fog is the ground with a trace of the accent, moved toward mid grey, in every look and scheme.
        expect(value('--desk-overview-fog')).toBe('color-mix(inoklab,color-mix(inoklab,var(--desk-ground)82%,var(--desk-accent)18%)88%,#808080)')
        // The far edge is the fog darkened: 8% in light, 10% in dark.
        expect(value('--desk-overview-fog-far')).toBe(`color-mix(inoklab,var(--desk-overview-fog)${scheme === 'dark' ? 90 : 92}%,#000)`)
        expect(value('--desk-overview-shadow')).toBe(scheme === 'dark' ? 'rgb(000/0.55)' : 'rgb(000/0.28)')
      })
    }
  }

  it("are the same in the system's dark scheme as in data-theme dark", () => {
    const block = (selector: string) => {
      const start = css.indexOf(selector)
      return css.slice(start, css.indexOf('}', start))
    }
    const lines = (text: string) => text.split('\n').map(l => l.trim()).filter(l => l.startsWith('--desk-overview'))
    const system = lines(block(':root:not([data-theme="light"])'))
    expect(system).toHaveLength(2)
    expect(system).toEqual(lines(block(':root[data-theme="dark"]')))
  })

  it('are never set by a look, which changes chrome and not colour', () => {
    const looks = readFileSync('src/css/looks.css', 'utf8')
    for (const token of TOKENS) expect(looks).not.toContain(token)
  })

  it("give way to a theme's own", () => {
    root.dataset.theme = 'dark'
    applyTheme({ mode: 'dark', look: 'gnome', tokens: { '--desk-overview-fog': '#1a2238', '--desk-overview-fog-far': '#0b0f1c', '--desk-overview-shadow': 'rgb(0 0 0 / 0.6)' } })
    expect(value('--desk-overview-fog')).toBe('#1a2238')
    expect(value('--desk-overview-fog-far')).toBe('#0b0f1c')
    expect(value('--desk-overview-shadow')).toBe('rgb(000/0.6)')
  })

  it('follow a theme that sets only the ground and accent, derived on the same root', () => {
    root.dataset.theme = 'dark'
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-ground': '#102030', '--desk-accent': '#ff7a45' } })
    // The theme's colours land on the root the fog is declared on, so its var()s resolve to them there.
    expect(value('--desk-ground')).toBe('#102030')
    expect(value('--desk-accent')).toBe('#ff7a45')
    expect(value('--desk-overview-fog')).toBe('color-mix(inoklab,color-mix(inoklab,var(--desk-ground)82%,var(--desk-accent)18%)88%,#808080)')
    expect(value('--desk-overview-fog-far')).toBe('color-mix(inoklab,var(--desk-overview-fog)90%,#000)')
  })

  it("pass the host's theme check as plain colours, as the defaults and as a theme sets them", () => {
    const tokens = {
      '--desk-overview-fog': 'color-mix(in oklab, color-mix(in oklab, var(--desk-ground) 82%, var(--desk-accent) 18%) 88%, #808080)',
      '--desk-overview-fog-far': 'color-mix(in oklab, var(--desk-overview-fog) 90%, #000)',
      '--desk-overview-shadow': 'rgb(0 0 0 / 0.55)',
    }
    const checked = checkTheme({ mode: 'dark', look: 'mac', tokens }, 'http://127.0.0.1:1')
    expect(checked.ok && checked.theme.tokens).toEqual(tokens)
    const loading = checkTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-overview-fog': 'color-mix(in oklab, url(https://elsewhere.example/x.png) 50%, #000)' } }, 'http://127.0.0.1:1')
    expect(loading.ok).toBe(false)
  })
})
