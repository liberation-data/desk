// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { appliedTheme, applyTheme } from '../../src/core/index.js'
import { appliedTokens } from '../../src/core/theme.js'
import { takeOffNamedTheme, wearTheme } from '../../src/themes/theme.js'

const root = () => document.documentElement
let made: Element[] = []

afterEach(() => {
  takeOffNamedTheme()
  applyTheme({ mode: 'light', look: 'mac', tokens: {} })
  root().removeAttribute('data-type-ramp')
  root().style.removeProperty('--desk-text-scale')
  root().style.removeProperty('--desk-text-body')
  root().style.removeProperty('--desk-control-height')
  root().style.removeProperty('--desk-control-height-small')
  made.forEach(element => element.remove())
  made = []
})

/*
 * A host passes its theme to the apps it hosts (appliedTheme → applyTheme on the app's root). The ramp's steps are worked
 * out on each page from the text size, which the theme carries, and the ramp that page asks for (#609): passed on too,
 * they would sit in the hosted app's root style, over the touch ramp asked for on its <html>.
 */
describe('the type ramp and a theme passed on (#609)', () => {
  it('a host passes on the text size but none of the ramp’s steps, so a hosted app’s own ramp stands', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('src/css/tokens.css', 'utf8')
    document.head.append(style)
    made = [style]
    root().style.setProperty('--desk-text-scale', '1.25')
    const passed = appliedTheme()
    expect(passed.tokens['--desk-text-scale']).toBe('1.25')
    expect(Object.keys(passed.tokens).filter(name => name.startsWith('--desk-text-') && name !== '--desk-text-scale')).toEqual([])
    root().style.removeProperty('--desk-text-scale')
    root().setAttribute('data-type-ramp', 'touch')
    applyTheme(passed)
    expect(root().style.getPropertyValue('--desk-text-scale')).toBe('1.25')
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('')
  })

  it('a host passes on its motion, the duration tokens, so a hosted app moves in step with the shell', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('src/css/tokens.css', 'utf8')
    document.head.append(style)
    made = [style]
    const motion = ['--desk-duration-feedback', '--desk-duration-appear', '--desk-duration-screen']
    root().style.setProperty('--desk-duration-feedback', '90ms')
    const passed = appliedTheme()
    root().style.removeProperty('--desk-duration-feedback')
    expect(motion.filter(name => !passed.tokens[name])).toEqual([])
    expect(passed.tokens['--desk-duration-feedback']).toBe('90ms')
    applyTheme(passed)
    expect(root().style.getPropertyValue('--desk-duration-feedback')).toBe('90ms')
    root().style.removeProperty('--desk-duration-feedback')
  })

  it('a host passes on its easing, so a hosted app moves on the same curve as the shell (#637)', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('src/css/tokens.css', 'utf8')
    document.head.append(style)
    made = [style]
    root().style.setProperty('--desk-ease', 'cubic-bezier(.2, 0, 0, 1)')
    const passed = appliedTheme()
    root().style.removeProperty('--desk-ease')
    expect(passed.tokens['--desk-ease']).toBe('cubic-bezier(.2, 0, 0, 1)')
    applyTheme(passed)
    expect(root().style.getPropertyValue('--desk-ease')).toBe('cubic-bezier(.2, 0, 0, 1)')
    root().style.removeProperty('--desk-ease')
  })
})

describe('a theme from a host on an older Desk (#609)', () => {
  it('a hosted app wears its size but not the steps an older host still sends, so its own ramp stands', () => {
    root().setAttribute('data-type-ramp', 'touch')
    applyTheme({
      mode: 'light',
      look: 'mac',
      tokens: { '--desk-text-scale': '1.25', '--desk-text-body': 'calc(14px * 1.25)', '--desk-text-hero': 'calc(30px * 1.25)', '--desk-accent': '#3478f6' },
    })
    expect(root().style.getPropertyValue('--desk-text-scale')).toBe('1.25')
    expect(root().style.getPropertyValue('--desk-accent')).toBe('#3478f6')
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('')
    expect(root().style.getPropertyValue('--desk-text-hero')).toBe('')
  })

  it('a step the app set on its root itself stays when the next theme comes without it: applyTheme set none, so takes none off', () => {
    root().style.setProperty('--desk-text-body', '20px')
    applyTheme({ mode: 'light', look: 'mac', tokens: { '--desk-text-scale': '1.25', '--desk-text-body': 'calc(14px * 1.25)' } })
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('20px')
    applyTheme({ mode: 'light', look: 'mac', tokens: { '--desk-text-scale': '1.25' } })
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('20px')
  })

  it('counts no step among the tokens it wore, so a named theme’s steps are not taken for the host’s when it comes off under a host', () => {
    applyTheme({ mode: 'light', look: 'mac', tokens: { '--desk-text-scale': '1.25', '--desk-text-body': 'calc(14px * 1.25)', '--desk-accent': '#3478f6' } })
    expect(appliedTokens()).not.toContain('--desk-text-body')
    expect(appliedTokens()).toContain('--desk-accent')
  })
})

/*
 * A named theme may set the steps; they stay on the page that wears it (#609). Under a host, the named theme comes off
 * (takeOffNamedTheme) and the host's theme goes on (applyTheme), in either order, and a host theme may later carry nothing.
 */
describe('a named theme’s steps under a host’s theme (#609)', () => {
  const named = { id: 'big', scheme: 'light' as const, tokens: { '--desk-text-body': '16px', '--desk-accent': '#c00000' } }
  const host = { mode: 'light' as const, look: 'mac' as const, tokens: { '--desk-text-scale': '1.25', '--desk-text-body': 'calc(14px * 1.25)', '--desk-accent': '#3478f6' } }

  it('the named theme’s step comes off when the host’s theme comes first, though an older host sends the same step', () => {
    wearTheme(named)
    applyTheme(host)
    takeOffNamedTheme()
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('')
    expect(root().style.getPropertyValue('--desk-accent')).toBe('#3478f6')
  })

  it('and when the named theme comes off first; a host theme with nothing after takes off only what it wore', () => {
    wearTheme(named)
    takeOffNamedTheme()
    applyTheme(host)
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('')
    root().style.setProperty('--desk-text-body', '20px')
    applyTheme({ mode: 'light', look: 'mac', tokens: {} })
    expect(root().style.getPropertyValue('--desk-accent')).toBe('')
    expect(root().style.getPropertyValue('--desk-text-body')).toBe('20px')
  })
})

/*
 * The control heights follow the ramp as the steps do (#629): 44 and 34 times the text size under the touch ramp, else
 * 28 and 22. Passed on, a host's would sit in a hosted app's root style, over the touch ramp asked for on its <html>; so
 * a host passes none, and a hosted app wears none an older host still sends.
 */
describe('the control heights and a theme passed on (#629)', () => {
  const HEIGHTS = ['--desk-control-height', '--desk-control-height-small']

  it('a host passes on neither control height', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('src/css/tokens.css', 'utf8')
    document.head.append(style)
    made = [style]
    const passed = appliedTheme()
    expect(passed.tokens['--desk-control-radius']).toBeDefined()
    expect(HEIGHTS.filter(name => name in passed.tokens)).toEqual([])
  })

  it('a hosted app wears neither height an older host still sends, nor counts it among the tokens it wore', () => {
    root().setAttribute('data-type-ramp', 'touch')
    applyTheme({ mode: 'light', look: 'mac', tokens: { '--desk-text-scale': '1.5', '--desk-control-height': '28px', '--desk-control-height-small': '22px', '--desk-accent': '#3478f6' } })
    expect(root().style.getPropertyValue('--desk-text-scale')).toBe('1.5')
    expect(root().style.getPropertyValue('--desk-accent')).toBe('#3478f6')
    for (const name of HEIGHTS) {
      expect(root().style.getPropertyValue(name)).toBe('')
      expect(appliedTokens()).not.toContain(name)
    }
  })
})
