// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addCommandHandler, bindShortcuts, createDesk, formatShortcut, isApplePlatform, isInstalledApp, isWindowsPlatform, matchesShortcut, parseShortcut } from '../../src/core/index.js'

const key = (key: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
})

describe('parseShortcut', () => {
  it('reads modifiers and names', () => {
    expect(parseShortcut('mod+shift+Z')).toEqual({ key: 'z', mod: true, shift: true, alt: false, ctrl: false })
    expect(parseShortcut('mod+comma').key).toBe(',')
    expect(parseShortcut('esc').key).toBe('escape')
    // `option` is `alt` by its Mac name; `ctrl` is Control everywhere, not `mod`.
    expect(parseShortcut('ctrl+option+return')).toEqual({ key: 'enter', mod: false, shift: false, alt: true, ctrl: true })
    expect([parseShortcut('mod+space').key, parseShortcut('mod+backquote').key]).toEqual([' ', '`'])
  })
})

describe('the super modifier (#225)', () => {
  it('is the Super key off a Mac and ⌘ on one, read only when written', () => {
    expect(parseShortcut('super+ctrl+arrowleft')).toEqual({ key: 'arrowleft', mod: false, shift: false, alt: false, ctrl: true, super: true })
    expect('super' in parseShortcut('mod+z')).toBe(false)
    const linux = parseShortcut('super+mod+arrowright')
    expect(matchesShortcut(key('ArrowRight', { metaKey: true, ctrlKey: true }), linux, false)).toBe(true)
    expect(matchesShortcut(key('ArrowRight', { ctrlKey: true }), linux, false)).toBe(false)
    expect(matchesShortcut(key('ArrowRight', { metaKey: true }), parseShortcut('super+arrowright'), true)).toBe(true)
    expect(formatShortcut('super+mod+arrowright', false, false)).toBe('Super+Ctrl+→')
    expect(formatShortcut('super+mod+arrowright', false, true)).toBe('Win+Ctrl+→')
    expect(formatShortcut('super+ctrl+arrowright', true)).toBe('⌃⌘→')
  })
})

describe('matchesShortcut', () => {
  it('treats mod as ⌘ on Apple devices', () => {
    const undo = parseShortcut('mod+z')
    expect(matchesShortcut(key('z', { metaKey: true }), undo, true)).toBe(true)
    expect(matchesShortcut(key('z', { ctrlKey: true }), undo, true)).toBe(false)
  })

  it('treats mod as Ctrl elsewhere', () => {
    const undo = parseShortcut('mod+z')
    expect(matchesShortcut(key('z', { ctrlKey: true }), undo, false)).toBe(true)
    expect(matchesShortcut(key('z', { metaKey: true }), undo, false)).toBe(false)
  })

  it('falls back to the physical key when a modifier changes the character', () => {
    // ⌥] on a Mac reports key '‘' but code 'BracketRight'.
    expect(matchesShortcut({ ...key('‘', { altKey: true }), code: 'BracketRight' }, parseShortcut('alt+]'), true)).toBe(true)
    // ⌥A types å; a Cyrillic layout types с on the C key.
    expect(matchesShortcut({ ...key('å', { altKey: true }), code: 'KeyA' }, parseShortcut('alt+a'), true)).toBe(true)
    expect(matchesShortcut({ ...key('с', { metaKey: true }), code: 'KeyC' }, parseShortcut('mod+c'), true)).toBe(true)
  })

  it('takes the character typed over the physical key on a layout that moves letters', () => {
    // AZERTY: the key in Q's place types a, the one in W's types z, the one in M's types a comma, and m is where ; is.
    expect(matchesShortcut({ ...key('a', { metaKey: true }), code: 'KeyQ' }, parseShortcut('mod+q'), true)).toBe(false)
    expect(matchesShortcut({ ...key('z', { metaKey: true }), code: 'KeyW' }, parseShortcut('mod+w'), true)).toBe(false)
    expect(matchesShortcut({ ...key('z', { metaKey: true }), code: 'KeyW' }, parseShortcut('mod+z'), true)).toBe(true)
    expect(matchesShortcut({ ...key(',', { metaKey: true }), code: 'KeyM' }, parseShortcut('mod+m'), true)).toBe(false)
    expect(matchesShortcut({ ...key('m', { metaKey: true }), code: 'Semicolon' }, parseShortcut('mod+;'), true)).toBe(false)
    // Its digits need shift, so the digit key still stands for its digit.
    expect(matchesShortcut({ ...key('&', { metaKey: true }), code: 'Digit1' }, parseShortcut('mod+1'), true)).toBe(true)
  })

  it('requires the exact modifiers, so redo is not undo', () => {
    expect(matchesShortcut(key('Z', { metaKey: true, shiftKey: true }), parseShortcut('mod+z'), true)).toBe(false)
    expect(matchesShortcut(key('Z', { metaKey: true, shiftKey: true }), parseShortcut('mod+shift+z'), true)).toBe(true)
  })
})

describe('formatShortcut', () => {
  it('uses glyphs in Apple order', () => {
    expect(formatShortcut('mod+shift+z', true)).toBe('⇧⌘Z')
    expect(formatShortcut('mod+comma', true)).toBe('⌘,')
  })

  it('spells it out elsewhere', () => {
    expect(formatShortcut('mod+shift+z', false)).toBe('Ctrl+Shift+Z')
    expect(formatShortcut('esc', false)).toBe('Esc')
  })
})

describe('bindShortcuts', () => {
  const removers: (() => void)[] = []
  afterEach(() => {
    removers.forEach(remove => remove())
    removers.length = 0
    document.body.innerHTML = ''
  })

  const press = (target: EventTarget, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  }

  it('performs the bound command and prevents the browser default when handled', () => {
    const search = vi.fn()
    removers.push(addCommandHandler(document, 'search', search))
    removers.push(bindShortcuts(createDesk(), { 'mod+k': 'search' }, { target: document, apple: true }))
    const event = press(document.body, { key: 'k', metaKey: true })
    expect(search).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
  })

  it('performs a bound command with its arguments, and a plain one with none', () => {
    const zoom = vi.fn()
    removers.push(addCommandHandler(document, 'zoom', zoom))
    removers.push(bindShortcuts(createDesk(), { 'ctrl+2': { command: 'zoom', args: 2 }, 'ctrl+0': 'zoom' }, { target: document, apple: true }))
    expect(press(document.body, { key: '2', ctrlKey: true }).defaultPrevented).toBe(true)
    press(document.body, { key: '0', ctrlKey: true })
    expect(zoom.mock.calls.map(c => c[0])).toEqual([2, undefined])
  })

  it('keeps arguments that are falsy but given', () => {
    const run = vi.fn()
    removers.push(addCommandHandler(document, 'run', run))
    const keymap = { 'ctrl+1': { command: 'run', args: 0 }, 'ctrl+2': { command: 'run', args: '' }, 'ctrl+3': { command: 'run', args: false }, 'ctrl+4': { command: 'run', args: null } }
    removers.push(bindShortcuts(createDesk(), () => keymap, { target: document, apple: true }))
    for (const k of '1234') press(document.body, { key: k, ctrlKey: true })
    expect(run.mock.calls.map(c => c[0])).toEqual([0, '', false, null])
  })

  it('leaves the browser default alone when nothing handles the command', () => {
    removers.push(bindShortcuts(createDesk(), { 'mod+c': 'copy' }, { target: document, apple: true }))
    expect(press(document.body, { key: 'c', metaKey: true }).defaultPrevented).toBe(false)
  })

  it('does not steal a bare key from a text field', () => {
    const next = vi.fn()
    removers.push(addCommandHandler(document, 'next', next))
    removers.push(bindShortcuts(createDesk(), { j: 'next' }, { target: document, apple: true }))
    document.body.innerHTML = '<input id="field">'
    press(document.getElementById('field') as HTMLElement, { key: 'j' })
    expect(next).not.toHaveBeenCalled()
    press(document.body, { key: 'j' })
    expect(next).toHaveBeenCalledOnce()
  })

  // desk#344: a context menu closing for a key gives the focus back to its field while the key still aims at the menu.
  it('leaves a bare key to a text field that has the focus, wherever the key is aimed', () => {
    const next = vi.fn()
    removers.push(addCommandHandler(document, 'next', next))
    removers.push(bindShortcuts(createDesk(), { j: 'next', 'mod+j': 'next' }, { target: document, apple: true }))
    document.body.innerHTML = '<input id="field"><div id="panel"></div>'
    const field = document.getElementById('field') as HTMLElement
    field.focus()
    press(document.getElementById('panel') as HTMLElement, { key: 'j' })
    expect(next).not.toHaveBeenCalled()
    press(document.getElementById('panel') as HTMLElement, { key: 'j', metaKey: true })
    expect(next).toHaveBeenCalledOnce()
    field.blur()
    press(document.getElementById('panel') as HTMLElement, { key: 'j' })
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('still performs a modified shortcut from a text field', () => {
    const search = vi.fn()
    removers.push(addCommandHandler(document, 'search', search))
    removers.push(bindShortcuts(createDesk(), { 'mod+k': 'search' }, { target: document, apple: true }))
    document.body.innerHTML = '<input id="field">'
    press(document.getElementById('field') as HTMLElement, { key: 'k', metaKey: true })
    expect(search).toHaveBeenCalledOnce()
  })

  it('still performs a shortcut held with Super from a text field: Super is a modifier (#225)', () => {
    const next = vi.fn()
    removers.push(addCommandHandler(document, 'next', next))
    removers.push(bindShortcuts(createDesk(), { 'super+arrowright': 'next' }, { target: document, apple: false }))
    document.body.innerHTML = '<input id="field">'
    press(document.getElementById('field') as HTMLElement, { key: 'ArrowRight', metaKey: true })
    expect(next).toHaveBeenCalledOnce()
  })

  it('leaves a key alone while text is being composed, or once something else has taken it', () => {
    const next = vi.fn()
    removers.push(addCommandHandler(document, 'next', next))
    removers.push(bindShortcuts(createDesk(), { 'mod+j': 'next' }, { target: document, apple: true }))
    press(document.body, { key: 'j', metaKey: true, isComposing: true })
    document.body.addEventListener('keydown', event => event.preventDefault(), { once: true })
    press(document.body, { key: 'j', metaKey: true })
    expect(next).not.toHaveBeenCalled()
  })

  it('reads a keymap given as a function at each press, for menus whose items change', () => {
    const first = vi.fn()
    const second = vi.fn()
    removers.push(addCommandHandler(document, 'first', first))
    removers.push(addCommandHandler(document, 'second', second))
    let keymap: Record<string, string> = { 'mod+j': 'first' }
    removers.push(bindShortcuts(createDesk(), () => keymap, { target: document, apple: true }))
    press(document.body, { key: 'j', metaKey: true })
    keymap = { 'mod+j': 'second' }
    press(document.body, { key: 'j', metaKey: true })
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1])
  })

  it('does not steal a bare key from any editable text, plain-text-only or written in capitals', () => {
    const next = vi.fn()
    removers.push(addCommandHandler(document, 'next', next))
    removers.push(bindShortcuts(createDesk(), { j: 'next' }, { target: document, apple: true }))
    document.body.innerHTML = '<div contenteditable="plaintext-only"><b id="plain">x</b></div><div contenteditable="TRUE" id="caps"></div><div contenteditable="false" id="off"></div>'
    press(document.getElementById('plain') as HTMLElement, { key: 'j' })
    press(document.getElementById('caps') as HTMLElement, { key: 'j' })
    expect(next).not.toHaveBeenCalled()
    press(document.getElementById('off') as HTMLElement, { key: 'j' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('passes over a keydown with no key, as a browser sends choosing an autofill entry', () => {
    let heard: ((event: Event) => void) | undefined
    const target = { addEventListener: (_: string, listener: (event: Event) => void) => (heard = listener), removeEventListener: () => {} }
    removers.push(bindShortcuts(createDesk(), { j: 'next' }, { target: target as unknown as EventTarget, apple: true }))
    expect(() => heard?.(new Event('keydown'))).not.toThrow()
  })
})

describe('the platform', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reads Windows from the same hint as Apple, so About and the modifier agree, and not from "darwin"', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get')
    const seen = (hint: string) => (platform.mockReturnValue(hint), [isApplePlatform(), isWindowsPlatform()])
    expect(seen('Win32')).toEqual([false, true])
    expect(seen('MacIntel')).toEqual([true, false])
    expect(seen('Linux x86_64')).toEqual([false, false])
    expect(seen('darwin')).toEqual([false, false])
    expect(seen('')).toEqual([false, false])
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
    expect(seen('')).toEqual([false, true])
  })

  it('is installed in a standalone window or one with its controls overlaid, and never where nothing can say', () => {
    const installed = (mode: string | null) => {
      vi.stubGlobal('matchMedia', mode === null ? undefined : (query: string) => ({ matches: query === `(display-mode: ${mode})` }))
      return isInstalledApp()
    }
    try {
      expect(installed('standalone')).toBe(true)
      expect(installed('window-controls-overlay')).toBe(true)
      expect(installed('browser')).toBe(false)
      expect(installed(null)).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
