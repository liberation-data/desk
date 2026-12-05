// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { COLOR_SCHEME_KEY, COLOR_SCHEME_SCRIPT, LOOK_KEY, setPreferenceStore } from '../../src/core/index.js'
import type { PreferenceStore } from '../../src/core/index.js'
import { DeskShell, setLookChoice, useColorScheme, useLookChoice } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  setPreferenceStore()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})

function Shown() {
  return (
    <p>
      {useColorScheme()} {useLookChoice() ?? 'none'}
    </p>
  )
}

describe('DeskShell’s preferences', () => {
  it('reads and writes the app’s store, and applies what arrives from it live', () => {
    const kept: Record<string, string | null> = { [LOOK_KEY]: 'gnome' }
    let tell: (key: string | null) => void = () => {}
    const store: PreferenceStore = {
      get: key => kept[key] ?? null,
      set: (key, value) => void (kept[key] = value),
      subscribe: listener => ((tell = listener), () => {}),
    }
    render(<DeskShell preferences={store}><Shown /></DeskShell>)
    expect(screen.getByText('system gnome')).toBeTruthy()
    act(() => setLookChoice('mac'))
    expect(kept[LOOK_KEY]).toBe('mac')
    act(() => {
      kept[COLOR_SCHEME_KEY] = 'dark'
      tell(COLOR_SCHEME_KEY)
    })
    expect(screen.getByText('dark mac')).toBeTruthy()
  })

  it('with a store still loading, opens on the scheme last seen, as the head script did, not the default', () => {
    localStorage.setItem(COLOR_SCHEME_KEY, 'dark')
    new Function(COLOR_SCHEME_SCRIPT)()
    expect(document.documentElement.dataset.theme).toBe('dark')
    let value: string | null | undefined
    let tell: (key: string | null) => void = () => {}
    const store: PreferenceStore = { get: () => value, set: () => {}, subscribe: listener => ((tell = listener), () => {}) }
    const seen: string[] = []
    function Record() {
      seen.push(useColorScheme())
      return null
    }
    render(<DeskShell preferences={store}><Record /></DeskShell>)
    expect(new Set(seen)).toEqual(new Set(['dark']))
    act(() => {
      value = 'light'
      tell(null)
    })
    expect(seen.at(-1)).toBe('light')
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('light')
  })

  it('puts localStorage back when the shell goes', () => {
    const store: PreferenceStore = { get: () => 'dark', set: () => {} }
    const { unmount } = render(<DeskShell preferences={store}><Shown /></DeskShell>)
    unmount()
    localStorage.setItem(COLOR_SCHEME_KEY, 'light')
    render(<DeskShell><Shown /></DeskShell>)
    expect(screen.getByText('light none')).toBeTruthy()
  })
})

describe('two shells with stores', () => {
  it('keep the one still mounted in use when the other goes, in either order', () => {
    const one: PreferenceStore = { get: () => 'dark', set: () => {} }
    const two: PreferenceStore = { get: () => 'light', set: () => {} }
    const first = render(<DeskShell preferences={one}><Shown /></DeskShell>)
    const second = render(<DeskShell preferences={two}><Shown /></DeskShell>)
    second.unmount()
    expect(screen.getByText('dark none')).toBeTruthy()
    const third = render(<DeskShell preferences={two}><Shown /></DeskShell>)
    first.unmount()
    expect(screen.getByText('light none')).toBeTruthy()
    third.unmount()
  })

  it('keep the store in use through strict mode’s second mount, and the first shell’s when its prop is taken away', () => {
    const one: PreferenceStore = { get: () => 'dark', set: () => {} }
    const two: PreferenceStore = { get: () => 'light', set: () => {} }
    render(<StrictMode><DeskShell preferences={one}><Shown /></DeskShell></StrictMode>)
    const second = render(<StrictMode><DeskShell preferences={two}><Shown /></DeskShell></StrictMode>)
    expect(screen.getAllByText('light none')).toHaveLength(2)
    second.rerender(<StrictMode><DeskShell><Shown /></DeskShell></StrictMode>)
    expect(screen.getAllByText('dark none')).toHaveLength(2)
    cleanup()
    localStorage.setItem(COLOR_SCHEME_KEY, 'light')
    render(<DeskShell><Shown /></DeskShell>)
    expect(screen.getByText('light none')).toBeTruthy()
  })
})
