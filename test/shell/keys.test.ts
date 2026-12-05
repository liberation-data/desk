import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { neighbour, platformOf, switchKeyAction, switchKeys } from '../../src/shell/index.js'

describe('the switching keys', () => {
  it('step around each OS’s own workspace keys', () => {
    expect(switchKeys('mac').next).toEqual({ key: 'ArrowRight', ctrl: true, alt: true })
    expect(switchKeys('linux').previous).toEqual({ key: 'ArrowLeft', meta: true, alt: true })
    expect(switchKeys('windows').overview).toEqual({ key: 'ArrowUp', ctrl: true, alt: true })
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
    expect(switchKeyAction({ key: 'ArrowRight', metaKey: true, altKey: true }, linux)).toBe('next')
    expect(switchKeyAction({ key: 'ArrowLeft', meta: true, alt: true }, linux)).toBe('previous')
    expect(switchKeyAction({ key: 'ArrowUp', meta: true, alt: true }, linux)).toBe('overview')
    // GNOME's own: never ours.
    expect(switchKeyAction({ key: 'ArrowRight', ctrlKey: true, altKey: true }, linux)).toBeNull()
    expect(switchKeyAction({ key: 'ArrowRight', metaKey: true, altKey: true, shiftKey: true }, linux)).toBeNull()
  })

  it('switch once per press: Electron’s keyUp, and a page’s keyup, mean nothing', () => {
    const mac = switchKeys('mac')
    expect(switchKeyAction({ type: 'keyDown', key: 'ArrowRight', control: true, alt: true, meta: false, shift: false }, mac)).toBe('next')
    expect(switchKeyAction({ type: 'keyUp', key: 'ArrowRight', control: true, alt: true, meta: false, shift: false }, mac)).toBeNull()
    expect(switchKeyAction({ type: 'keyup', key: 'ArrowRight', ctrlKey: true, altKey: true }, mac)).toBeNull()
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
