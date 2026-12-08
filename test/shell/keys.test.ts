import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { formatSwitchKey, linuxDesktopOf, neighbour, platformOf, switchKeyAction, switchKeys } from '../../src/shell/index.js'

describe('the switching keys', () => {
  it('step around each OS’s own workspace keys, per Linux desktop (#221)', () => {
    // A Mac: Ctrl+⌘, off Ctrl+Option, which is VoiceOver's.
    expect(switchKeys('mac')).toEqual({
      previous: { key: 'ArrowLeft', ctrl: true, meta: true },
      next: { key: 'ArrowRight', ctrl: true, meta: true },
      overview: { key: 'ArrowUp', ctrl: true, meta: true },
    })
    // GNOME, Xfce and a desktop not known: Super+Ctrl (GNOME takes Super+Alt and Ctrl+Alt arrows, Xfce Ctrl+Alt).
    for (const desktop of ['gnome', 'xfce', 'other'] as const) expect(switchKeys('linux', desktop).next).toEqual({ key: 'ArrowRight', ctrl: true, meta: true })
    expect(switchKeys('linux')).toEqual(switchKeys('linux', 'gnome'))
    // KDE, COSMIC and Pop!_OS take Super+Ctrl arrows for their own desktops: Ctrl+Alt there.
    for (const desktop of ['kde', 'cosmic', 'pop'] as const) expect(switchKeys('linux', desktop).previous).toEqual({ key: 'ArrowLeft', ctrl: true, alt: true })
    // Windows: Ctrl+Alt (Ctrl+Win is its virtual desktops).
    expect(switchKeys('windows').overview).toEqual({ key: 'ArrowUp', ctrl: true, alt: true })
    expect(switchKeys('windows', 'kde')).toEqual(switchKeys('windows'))
  })

  it('know the Linux desktop from XDG_CURRENT_DESKTOP, a list, in any case (#221)', () => {
    expect(linuxDesktopOf('GNOME')).toBe('gnome')
    expect(linuxDesktopOf('ubuntu:GNOME')).toBe('gnome')
    expect(linuxDesktopOf('KDE')).toBe('kde')
    expect(linuxDesktopOf('COSMIC')).toBe('cosmic')
    expect(linuxDesktopOf('XFCE')).toBe('xfce')
    expect(linuxDesktopOf('X-Cinnamon')).toBe('other')
    expect(linuxDesktopOf('')).toBe('other')
    expect(linuxDesktopOf(undefined)).toBe('other')
    // A part, not a substring: "gnome-flashback" names no GNOME Shell keys.
    expect(linuxDesktopOf('GNOME-Flashback:GNOME')).toBe('gnome')
    expect(linuxDesktopOf('Budgie:GNOME')).toBe('gnome')
    // Pop!_OS's shell takes Super+Ctrl+↑/↓ for its workspaces: its own group, ahead of the GNOME it names.
    expect(linuxDesktopOf('pop:GNOME')).toBe('pop')
    expect(linuxDesktopOf('kde')).toBe('kde')
    // KDE or COSMIC listed with GNOME: their keys, as they take Super+Ctrl arrows.
    expect(linuxDesktopOf('GNOME:KDE')).toBe('kde')
    expect(linuxDesktopOf('GNOME:COSMIC')).toBe('cosmic')
    for (const other of ['Unity', 'Pantheon', 'MATE', 'LXQt']) expect(linuxDesktopOf(other)).toBe('other')
  })

  it('show the keys as a person reads them, for a tooltip or Settings (#221)', () => {
    expect(formatSwitchKey(switchKeys('mac').next, 'mac')).toBe('⌃⌘→')
    expect(formatSwitchKey(switchKeys('linux').previous, 'linux')).toBe('Super+Ctrl+←')
    expect(formatSwitchKey(switchKeys('linux', 'kde').overview, 'linux')).toBe('Ctrl+Alt+↑')
    expect(formatSwitchKey(switchKeys('windows').next, 'windows')).toBe('Ctrl+Alt+→')
    expect(formatSwitchKey({ key: 'PageDown', meta: true, shift: true }, 'windows')).toBe('Win+Shift+PageDown')
    expect(formatSwitchKey({ key: 'k', ctrl: true, alt: true, shift: true, meta: true }, 'mac')).toBe('⌃⌥⇧⌘K')
    expect(formatSwitchKey({ key: 'PageUp', ctrl: true, meta: true }, 'linux')).toBe('Super+Ctrl+PageUp')
    expect(formatSwitchKey({ key: ' ', ctrl: true }, 'mac')).toBe('⌃Space')
    // A key with no glyph keeps its own name.
    expect(formatSwitchKey({ key: 'F5', ctrl: true, alt: true }, 'linux')).toBe('Ctrl+Alt+F5')
    expect(formatSwitchKey({ key: 'Tab', ctrl: true, meta: true }, 'mac')).toBe('⌃⌘Tab')
  })

  it('know the platform from a browser or from Node', () => {
    expect(platformOf('MacIntel')).toBe('mac')
    expect(platformOf('darwin')).toBe('mac')
    expect(platformOf('Win32')).toBe('windows')
    expect(platformOf('win32')).toBe('windows')
    expect(platformOf('Linux x86_64')).toBe('linux')
    expect(platformOf('linux')).toBe('linux')
  })

  it('read a page’s key event and Electron’s input alike, modifiers exactly', () => {
    const linux = switchKeys('linux')
    expect(switchKeyAction({ key: 'ArrowRight', metaKey: true, ctrlKey: true }, linux)).toBe('next')
    expect(switchKeyAction({ key: 'ArrowLeft', meta: true, control: true }, linux)).toBe('previous')
    expect(switchKeyAction({ key: 'ArrowUp', meta: true, control: true }, linux)).toBe('overview')
    // GNOME's own (Ctrl+Alt and Super+Alt arrows): never ours.
    expect(switchKeyAction({ key: 'ArrowRight', ctrlKey: true, altKey: true }, linux)).toBeNull()
    expect(switchKeyAction({ key: 'ArrowRight', metaKey: true, altKey: true }, linux)).toBeNull()
    expect(switchKeyAction({ key: 'ArrowRight', metaKey: true, ctrlKey: true, shiftKey: true }, linux)).toBeNull()
  })

  it('switch once per press: Electron’s keyUp, and a page’s keyup, mean nothing', () => {
    const mac = switchKeys('mac')
    expect(switchKeyAction({ type: 'keyDown', key: 'ArrowRight', control: true, alt: false, meta: true, shift: false }, mac)).toBe('next')
    expect(switchKeyAction({ type: 'keyUp', key: 'ArrowRight', control: true, alt: false, meta: true, shift: false }, mac)).toBeNull()
    expect(switchKeyAction({ type: 'keyup', key: 'ArrowRight', ctrlKey: true, metaKey: true }, mac)).toBeNull()
    // VoiceOver's Ctrl+Option arrows: never ours.
    expect(switchKeyAction({ type: 'keyDown', key: 'ArrowRight', control: true, alt: true }, mac)).toBeNull()
  })
})

describe('neighbour', () => {
  const ws = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('steps in order and does not wrap', () => {
    expect(neighbour(ws, 'b', 'next')?.id).toBe('c')
    expect(neighbour(ws, 'b', 'previous')?.id).toBe('a')
    expect(neighbour(ws, 'c', 'next')).toBeNull()
    expect(neighbour(ws, 'a', 'previous')).toBeNull()
    expect(neighbour(ws, 'x', 'next')).toBeNull()
  })
})

describe('the shell entry', () => {
  it('is imported by nothing in core or react: apps never load it', () => {
    const sources = ['src/core', 'src/react'].flatMap(dir =>
      readdirSync(dir, { recursive: true }).filter(f => /\.tsx?$/.test(f)).map(f => `${dir}/${f}`),
    )
    expect(sources.length).toBeGreaterThan(20)
    // Any module specifier naming the shell: imports, re-exports, side-effect and dynamic imports alike.
    const shell = /['"](?:[^'"\s]*\/shell(?:\/[^'"\s]*)?|@liberation-data\/desk\/shell)['"]/
    for (const line of ["export * from '../shell/index.js'", "export { HostShell } from '../shell'", "import '../shell/keys.js'", "await import('@liberation-data/desk/shell')"])
      expect(shell.test(line)).toBe(true)
    expect(shell.test(`<CodeBlock language="shell" />`)).toBe(false)
    expect(sources.filter(f => shell.test(readFileSync(f, 'utf8')))).toEqual([])
  })
})
