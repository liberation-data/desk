// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addCommandHandler,
  applyTheme,
  applyThemeBasics,
  bindShortcuts,
  createDesk,
  colorSchemeScript,
  setTextScale,
  showTextScale,
  steppedTextScale,
  TEXT_SCALE_KEY,
  TEXT_SCALES,
  textScale,
  textScaleOf,
  textSizeKey,
  watchTextSizeKeys,
} from '../../src/core/index.js'
import { readdirSync, readFileSync } from 'node:fs'

const root = document.documentElement
const shown = () => root.style.getPropertyValue('--desk-text-scale')

afterEach(() => {
  localStorage.clear()
  root.removeAttribute('style')
})

describe('the type scale', () => {
  it('derives every text size from --desk-text-scale, with body text at 14px', () => {
    const tokens = readFileSync('src/css/tokens.css', 'utf8')
    expect(tokens).toContain('--desk-text-scale: 1;')
    const sizes = [...tokens.matchAll(/--desk-text-(\w+): ([^;]+);/g)].filter(([, name]) => name !== 'scale')
    // Seven steps, each set on the root and again by the touch ramp an app asks for (desk#609).
    expect(new Set(sizes.map(([, name]) => name)).size).toBe(7)
    expect(sizes.length).toBe(14)
    for (const [, , value] of sizes) expect(value).toMatch(/^calc\(\d+px \* var\(--desk-text-scale\)\)$/)
    expect(tokens).toContain('--desk-text-body: calc(14px * var(--desk-text-scale));')
  })

  it('scales every fixed height of a rule that sets a text size, so text is not cropped at 150%', () => {
    for (const file of readdirSync('src/css', { recursive: true }).filter(name => name.endsWith('.css'))) {
      for (const [rule] of readFileSync(`src/css/${file}`, 'utf8').matchAll(/[^{}]*\{[^}]*\}/g)) {
        if (/font-size:\s*var\(--desk-text-/.test(rule)) expect(rule, `${file}: ${rule}`).not.toMatch(/(^|[\s;{])(height|line-height):\s*\d+px/)
      }
    }
  })

  it('keeps a chosen card\'s ✓ in its label\'s line and clear of the words at every text size (desk#300)', () => {
    const css = readFileSync('src/css/controls.css', 'utf8')
    const mark = css.match(/\n\.desk-choice-mark \{[^}]*\}/)?.[0] ?? ''
    expect(mark).toContain('flex: none')
    expect(mark).not.toMatch(/(^|[\s;{])(width|line-height):\s*\d+px/)
  })
})

describe('the chosen text size', () => {
  it('is 1 until chosen, is remembered as one of the steps, and 1 forgets it', () => {
    expect(textScale()).toBe(1)
    setTextScale(1.25)
    expect(textScale()).toBe(1.25)
    expect(localStorage.getItem(TEXT_SCALE_KEY)).toBe('1.25')
    setTextScale(1)
    expect(localStorage.getItem(TEXT_SCALE_KEY)).toBeNull()
    expect(() => setTextScale(1.2)).toThrow(RangeError)
  })

  it('reads a kept value that is not a step as 1', () => {
    localStorage.setItem(TEXT_SCALE_KEY, '7')
    expect(textScale()).toBe(1)
    localStorage.setItem(TEXT_SCALE_KEY, 'big')
    expect(textScale()).toBe(1)
  })

  it('steps up and down along the steps, staying at the ends, and from between two steps to the next', () => {
    expect(TEXT_SCALES).toEqual([0.9, 1, 1.1, 1.25, 1.5])
    expect(steppedTextScale(1, 1)).toBe(1.1)
    expect(steppedTextScale(1, -1)).toBe(0.9)
    expect(steppedTextScale(0.9, -1)).toBe(0.9)
    expect(steppedTextScale(1.5, 1)).toBe(1.5)
    expect(steppedTextScale(1.2, 1)).toBe(1.25)
    expect(steppedTextScale(1.2, -1)).toBe(1.1)
    expect(steppedTextScale(1.8, -1)).toBe(1.5)
    expect(steppedTextScale(0.8, 1)).toBe(0.9)
  })

  it('goes on the root, and 1 takes it off so the stylesheet’s stands', () => {
    showTextScale(1.5)
    expect(shown()).toBe('1.5')
    showTextScale(1)
    expect(shown()).toBe('')
  })

  it('reaches the head script, which puts a remembered step on before the app loads, and nothing else', () => {
    localStorage.setItem(TEXT_SCALE_KEY, '1.25')
    new Function(colorSchemeScript())()
    expect(shown()).toBe('1.25')
    root.removeAttribute('style')
    localStorage.setItem(TEXT_SCALE_KEY, '9; color: red')
    new Function(colorSchemeScript())()
    expect(shown()).toBe('')
  })

  it('puts each step on from the head script, and 1 as nothing', () => {
    for (const step of TEXT_SCALES) {
      root.removeAttribute('style')
      localStorage.setItem(TEXT_SCALE_KEY, String(step))
      new Function(colorSchemeScript())()
      expect(shown()).toBe(step === 1 ? '' : String(step))
    }
  })
})

describe('a host’s text size', () => {
  it('is worn with the basics of its theme, within limits; a theme without one leaves the app’s', () => {
    applyThemeBasics({ mode: 'dark', look: 'mac', tokens: { '--desk-text-scale': '1.25' } })
    expect(shown()).toBe('1.25')
    applyThemeBasics({ mode: 'dark', look: 'mac', tokens: { '--desk-text-scale': '40' } })
    expect(shown()).toBe('1.25')
    applyThemeBasics({ mode: 'dark', look: 'mac' })
    expect(shown()).toBe('1.25')
  })

  it('is held to the same limits when the whole theme is worn', () => {
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-text-scale': '1.25' } })
    expect(shown()).toBe('1.25')
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-text-scale': '40' } })
    expect(shown()).toBe('1.25')
  })

  it('is a number from 0.75 to 2', () => {
    expect(textScaleOf('1.1')).toBe(1.1)
    expect(textScaleOf(' 2 ')).toBe(2)
    for (const bad of ['', 'calc(1)', '0.5', '3', 'NaN', null, undefined, {}]) expect(textScaleOf(bad)).toBeNull()
  })
})

describe('the keys', () => {
  const key = (key: string, more: Partial<KeyboardEvent> = {}) => textSizeKey({ key, code: '', altKey: false, shiftKey: false, ...more })

  it('= and + step up, - steps down, 0 resets; the numpad’s too', () => {
    expect(key('=')).toBe(1)
    expect(key('+', { shiftKey: true })).toBe(1)
    expect(key('-')).toBe(-1)
    expect(key('0')).toBe(0)
    expect(key('', { code: 'NumpadAdd' })).toBe(1)
    expect(key('', { code: 'NumpadSubtract' })).toBe(-1)
    expect(key('', { code: 'Numpad0' })).toBe(0)
  })

  it('resets on the 0 key where it types something else unshifted: à on AZERTY', () => {
    expect(key('à', { code: 'Digit0' })).toBe(0)
    expect(key('0', { code: 'Digit0', shiftKey: true })).toBeNull()
  })

  it('leaves other keys, and Alt or Shift with - and 0, alone', () => {
    expect(key('a')).toBeNull()
    expect(key('=', { altKey: true })).toBeNull()
    expect(key('_', { shiftKey: true })).toBeNull()
    expect(key(')', { shiftKey: true })).toBeNull()
  })
})

describe('the keys before a desk', () => {
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true })
    dispatchEvent(event)
    return event
  }

  it('step the text size in place of the browser’s zoom until stopped', () => {
    const stop = watchTextSizeKeys()
    expect(press('=').defaultPrevented).toBe(true)
    expect(textScale()).toBe(steppedTextScale(1, 1))
    // On the page too: before a desk, nothing else puts it there.
    expect(shown()).toBe(String(steppedTextScale(1, 1)))
    press('0')
    expect(textScale()).toBe(1)
    expect(shown()).toBe('')
    stop()
    expect(press('=').defaultPrevented).toBe(false)
    expect(textScale()).toBe(1)
  })

  it('take ⌘ alone on a Mac and Ctrl alone elsewhere: the other modifier, or both, leave the browser its own', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get')
    const stop = watchTextSizeKeys()
    const press = (modifiers: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key: '=', cancelable: true, ...modifiers })
      dispatchEvent(event)
      return event.defaultPrevented
    }
    platform.mockReturnValue('MacIntel')
    expect([press({ ctrlKey: true }), press({ metaKey: true, ctrlKey: true })]).toEqual([false, false])
    expect(press({ metaKey: true })).toBe(true)
    setTextScale(1)
    platform.mockReturnValue('Linux x86_64')
    expect([press({ metaKey: true }), press({ metaKey: true, ctrlKey: true })]).toEqual([false, false])
    expect(textScale()).toBe(1)
    stop()
    platform.mockRestore()
  })

  it('step once with two watching: one of its own before the desk, and the desk’s', () => {
    const stops = [watchTextSizeKeys(), watchTextSizeKeys()]
    press('=')
    expect(textScale()).toBe(steppedTextScale(1, 1))
    stops.forEach(stop => stop())
  })

  it('come before an app’s shortcuts bound after them, so they are stopped as the desk mounts', () => {
    const stop = watchTextSizeKeys()
    const zoomed: string[] = []
    const unbind = [addCommandHandler(document, 'zoomIn', () => void zoomed.push('in')), bindShortcuts(createDesk(), { 'mod+=': 'zoomIn' }, { apple: false })]
    press('=')
    expect(zoomed).toEqual([])
    setTextScale(1)
    stop()
    press('=')
    expect(zoomed).toEqual(['in'])
    expect(textScale()).toBe(1)
    unbind.forEach(remove => remove())
  })
})
