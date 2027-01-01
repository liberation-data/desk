// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import type { DeskTheme, PreferenceStore } from '../../src/core/index.js'
import type { NamedTheme, ThemeSource, ThemeWallpaper } from '../../src/themes/index.js'
import { EASINGS_REFUSED, EASINGS_TAKEN } from '../easings.js'

/*
 * Desk remembers, for as long as its modules live, what it last put on the root: core the host's theme
 * (`appliedTokens`), named themes the tokens worn and the theme last kept. So every test imports them
 * afresh, and passes alone or in any order.
 */
type Core = typeof import('../../src/core/index.js')
type Ui = typeof import('../../src/react/index.js')
type Themes = typeof import('../../src/themes/index.js')
let applyTheme: Core['applyTheme'], connectHost: Core['connectHost'], setPreferenceStore: Core['setPreferenceStore']
let createMemoryHost: typeof import('../../src/host/index.js').createMemoryHost
let AppearanceSettings: Ui['AppearanceSettings'], DeskProvider: Ui['DeskProvider']
let applyNamedTheme: Themes['applyNamedTheme'], checkThemeTokens: Themes['checkThemeTokens'], groundScheme: Themes['groundScheme']
let showWallpaper: Themes['showWallpaper'], themeScript: Themes['themeScript']
let NamedThemeRows: Themes['NamedThemeRows'], useNamedThemes: Themes['useNamedThemes']
let rotationIndex: Themes['rotationIndex'], untilNextRotation: Themes['untilNextRotation']
let THEME_KEY: Themes['THEME_KEY'], THEME_ROTATION_KEY: Themes['THEME_ROTATION_KEY'], THEME_WALLPAPER_KEY: Themes['THEME_WALLPAPER_KEY']

beforeEach(async () => {
  vi.resetModules()
  ;({ applyTheme, connectHost, setPreferenceStore } = await import('../../src/core/index.js'))
  ;({ createMemoryHost } = await import('../../src/host/index.js'))
  ;({ AppearanceSettings, DeskProvider } = await import('../../src/react/index.js'))
  ;({ applyNamedTheme, checkThemeTokens, groundScheme, NamedThemeRows, rotationIndex, useNamedThemes, THEME_KEY, THEME_ROTATION_KEY, THEME_WALLPAPER_KEY, showWallpaper, themeScript, untilNextRotation } = await import('../../src/themes/index.js'))
})

const root = document.documentElement

afterEach(() => {
  cleanup()
  setPreferenceStore()
  localStorage.clear()
  root.removeAttribute('style')
  root.removeAttribute('data-theme')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete root.dataset.look
})

const THEMES: NamedTheme[] = [
  { id: 'paper', name: 'Paper', description: 'Warm and light', scheme: 'light', wallpaper: '/paper.jpg', swatch: ['#f4efe6', '#b5542b'] },
  { id: 'ember', name: 'Ember', description: 'Coals at night', swatch: ['#1a1110', '#ff7a3d'] },
  { id: 'tide', name: 'Tide', swatch: ['rgb(230 240 250)'] },
]
const TOKENS: Record<string, Record<string, string>> = {
  paper: { '--desk-ground': '#f4efe6', '--desk-accent': '#b5542b', '--desk-rule': '#d9cfbf' },
  ember: { '--desk-ground': '#1a1110', '--desk-accent': '#ff7a3d' },
  tide: { '--desk-ground': 'rgb(230 240 250)', '--desk-accent': 'hsl(205 80% 40%)' },
}

function source(overrides: Partial<ThemeSource> = {}): ThemeSource & { applied: ReturnType<typeof vi.fn> } {
  return {
    list: async () => THEMES,
    load: async id => ({ tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }),
    applied: vi.fn(),
    default: 'paper',
    ...overrides,
  } as ThemeSource & { applied: ReturnType<typeof vi.fn> }
}

/* Lets the list and the loads, which are promises, settle. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => {})
}

const token = (name: string) => root.style.getPropertyValue(name)
// A choice's name, from the start: a theme's description is read with it, not as part of it.
const radio = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) }) as HTMLInputElement

async function mount(from: ThemeSource, wallpaper?: ThemeWallpaper) {
  const view = (paper?: ThemeWallpaper) => (
    <AppearanceSettings rows={{ look: true, theme: <NamedThemeRows source={from} {...(paper ? { wallpaper: paper } : {})} /> }} look="auto" />
  )
  const result = render(view(wallpaper))
  await settle()
  return { rerender: async (paper: ThemeWallpaper) => (result.rerender(view(paper)), await settle()) }
}

describe('the named theme rows', () => {
  it('show the picker, rotation and wallpaper for a source of three themes, and put the default on', async () => {
    const from = source()
    await mount(from)
    for (const name of ['Paper', 'Ember', 'Tide']) expect(radio(name)).toBeTruthy()
    expect(screen.getByText('Coals at night')).toBeTruthy()
    expect(screen.getByRole('radiogroup', { name: 'Change theme' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Wallpaper' })).toBeTruthy()
    expect(radio('Paper').checked).toBe(true)
    expect(token('--desk-ground')).toBe('#f4efe6')
    expect(token('--desk-wallpaper')).toBe('url("/paper.jpg")')
    expect(from.applied).toHaveBeenCalledWith('paper')
  })

  it('put a chosen theme on, with light or dark worked out from its ground, and take the last one’s tokens off', async () => {
    const from = source()
    await mount(from)
    expect(token('--desk-rule')).toBe('#d9cfbf')
    fireEvent.click(radio('Ember'))
    await settle()
    expect(token('--desk-ground')).toBe('#1a1110')
    expect(token('--desk-accent')).toBe('#ff7a3d')
    expect(token('--desk-rule')).toBe('')
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(from.applied).toHaveBeenLastCalledWith('ember')
    fireEvent.click(radio('Tide'))
    await settle()
    expect(root.dataset.theme).toBe('light')
    expect(radio('Tide').checked).toBe(true)
  })

  it('keep the theme on when a load fails, and say so in place', async () => {
    const from = source({ load: async id => (id === 'ember' ? Promise.reject(new Error('the network is down')) : { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    await mount(from)
    fireEvent.click(radio('Ember'))
    await settle()
    const said = screen.getByText(/^Couldn’t change to Ember/)
    expect(said.textContent).toBe('Couldn’t change to Ember: the network is down. Paper stays on.')
    expect(said.getAttribute('role')).toBe('status')
    expect(token('--desk-ground')).toBe('#f4efe6')
    expect(root.dataset.theme).toBe('light')
    expect(radio('Paper').checked).toBe(true)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('say a failure in a status that was there before it, so a screen reader hears it come', async () => {
    const from = source({ load: async id => (id === 'ember' ? Promise.reject(new Error('the network is down')) : { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    await mount(from)
    const failure = () => document.querySelector('.desk-help[role="status"]')
    const status = failure()!
    expect(status.textContent).toBe('')
    fireEvent.click(radio('Ember'))
    await settle()
    expect(failure()).toBe(status)
    expect(status.textContent).toMatch(/^Couldn’t change to Ember/)
    fireEvent.click(radio('Tide'))
    await settle()
    expect(status.textContent).toBe('')
  })

  it('leave no gap under the picker while the status has nothing to say: a paragraph’s own margins are taken off', () => {
    const css = readFileSync('src/css/controls.css', 'utf8')
    expect(css.slice(css.indexOf('.desk-help {'), css.indexOf('}', css.indexOf('.desk-help {')))).toMatch(/margin: 0;/)
  })

  it('keep the theme on when none of a theme’s tokens pass', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const from = source({ load: async id => ({ tokens: id === 'ember' ? { '--desk-ground': 'url(https://elsewhere.example/x.png)' } : TOKENS[id]! }) as never })
    await mount(from)
    fireEvent.click(radio('Ember'))
    await settle()
    expect(screen.getByText(/^Couldn’t change to Ember/).textContent).toContain('none of its colours could be used')
    expect(token('--desk-ground')).toBe('#f4efe6')
  })

  it('rotate by the clock, change at the next boundary, and stop when a theme is chosen by hand', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 23, 30) })
    const from = source()
    await mount(from)
    fireEvent.click(radio('Daily'))
    await settle()
    const today = THEMES[rotationIndex('daily', 3)!]!
    expect(radio(today.name).checked).toBe(true)
    expect(localStorage.getItem(THEME_ROTATION_KEY)).toBe('daily')
    await act(async () => void vi.advanceTimersByTime(31 * 60_000))
    await settle()
    const tomorrow = THEMES[rotationIndex('daily', 3)!]!
    expect(tomorrow).not.toBe(today)
    expect(radio(tomorrow.name).checked).toBe(true)
    expect(token('--desk-ground')).toBe(TOKENS[tomorrow.id]!['--desk-ground'])
    const other = THEMES.find(t => t !== tomorrow)!
    fireEvent.click(radio(other.name))
    await settle()
    expect(radio('Off').getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem(THEME_ROTATION_KEY)).toBeNull()
    expect(radio(other.name).checked).toBe(true)
  })

  it('catch up with the clock soon after the computer sleeps through a boundary', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 21, 0) })
    localStorage.setItem(THEME_ROTATION_KEY, 'daily')
    await mount(source())
    const today = THEMES[rotationIndex('daily', 3)!]!
    expect(radio(today.name).checked).toBe(true)
    // Asleep overnight: the clock moves on, but a timer counts only time awake.
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
    await act(async () => void vi.advanceTimersByTime(60_000))
    await settle()
    const tomorrow = THEMES[rotationIndex('daily', 3)!]!
    expect(tomorrow).not.toBe(today)
    expect(radio(tomorrow.name).checked).toBe(true)
  })

  it('ask once a period for a rotated-to theme that fails to load, not each time the clock is checked', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 21, 0) })
    localStorage.setItem(THEME_ROTATION_KEY, 'daily')
    const today = THEMES[rotationIndex('daily', 3)!]!
    const load = vi.fn(async (id: string) => (id === today.id ? Promise.reject(new Error('offline')) : { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }))
    await mount(source({ load }))
    expect(load.mock.calls.filter(([id]) => id === today.id)).toHaveLength(1)
    await act(async () => void vi.advanceTimersByTime(5 * 60_000))
    await settle()
    expect(load.mock.calls.filter(([id]) => id === today.id)).toHaveLength(1)
  })

  it('put the clock’s theme back on when rotation is turned on again after another tab chose one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 21, 0) })
    localStorage.setItem(THEME_ROTATION_KEY, 'daily')
    await mount(source())
    const today = THEMES[rotationIndex('daily', 3)!]!
    expect(radio(today.name).checked).toBe(true)
    // Another tab chooses a theme by hand, which turns rotation off there and here.
    const other = THEMES.find(t => t !== today)!
    const kept = JSON.stringify({ id: other.id, scheme: 'light', tokens: TOKENS[other.id] })
    localStorage.setItem(THEME_KEY, kept)
    localStorage.removeItem(THEME_ROTATION_KEY)
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: kept })))
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: THEME_ROTATION_KEY, newValue: null })))
    await settle()
    expect(radio(other.name).checked).toBe(true)
    fireEvent.click(radio('Daily'))
    await settle()
    expect(radio(today.name).checked).toBe(true)
    expect(token('--desk-ground')).toBe(TOKENS[today.id]!['--desk-ground'])
  })

  it('ask again for a rotated-to theme that failed when the person turns rotation on again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 21, 0) })
    localStorage.setItem(THEME_ROTATION_KEY, 'daily')
    const today = THEMES[rotationIndex('daily', 3)!]!
    const other = THEMES.find(t => t !== today)!
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: other.id, scheme: 'light', tokens: TOKENS[other.id] }))
    let down = true
    const load = vi.fn(async (id: string) => (id === today.id && down ? Promise.reject(new Error('offline')) : { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }))
    await mount(source({ load }))
    expect(radio(other.name).checked).toBe(true)
    down = false
    fireEvent.click(radio('Off'))
    await settle()
    fireEvent.click(radio('Daily'))
    await settle()
    expect(radio(today.name).checked).toBe(true)
  })

  it('follow a theme put on in another tab', async () => {
    await mount(source())
    const ember = JSON.stringify({ id: 'ember', scheme: 'dark', tokens: TOKENS.ember })
    localStorage.setItem(THEME_KEY, ember)
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: ember })))
    expect(token('--desk-ground')).toBe('#1a1110')
    expect(token('--desk-rule')).toBe('')
    expect(root.dataset.theme).toBe('dark')
    expect(radio('Ember').checked).toBe(true)
  })

  it('offer the theme’s picture, the person’s own, or none', async () => {
    const paper: ThemeWallpaper = { choose: vi.fn(), clear: vi.fn() }
    const view = await mount(source(), paper)
    expect(radio('The theme’s own').checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    expect(paper.choose).toHaveBeenCalled()
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('Your own picture').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
    fireEvent.click(radio('None'))
    expect(token('--desk-wallpaper')).toBe('')
    fireEvent.click(radio('The theme’s own'))
    expect(token('--desk-wallpaper')).toBe('url("/paper.jpg")')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Picture' }))
    expect(paper.clear).toHaveBeenCalled()
  })

  it('make the theme’s own picture unavailable, saying why, for a theme with none', async () => {
    await mount(source({ default: 'tide' }))
    const own = radio('The theme’s own')
    expect(own.disabled).toBe(true)
    expect(document.getElementById(own.getAttribute('aria-describedby')!)!.textContent).toBe('Tide has no picture.')
  })
  it('let a later choice win over a slower earlier one, saying nothing of the earlier', async () => {
    let release!: () => void
    const slow = new Promise<void>(resolve => (release = resolve))
    const from = source({ load: async id => (id === 'ember' && (await slow), { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    await mount(from)
    fireEvent.click(radio('Ember'))
    fireEvent.click(radio('Tide'))
    await settle()
    release()
    await settle()
    expect(token('--desk-ground')).toBe('rgb(230 240 250)')
    expect(radio('Tide').checked).toBe(true)
    expect(screen.queryByText(/^Couldn’t change/)).toBeNull()
  })

  it('say nothing of an earlier ask for a theme chosen again after another, while the later ask loads', async () => {
    const gates: (() => void)[] = []
    const from = source({ load: async id => (id === 'ember' && (await new Promise<void>(go => gates.push(go))), { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    await mount(from)
    fireEvent.click(radio('Ember'))
    fireEvent.click(radio('Tide'))
    fireEvent.click(radio('Ember'))
    await settle()
    gates[0]!()
    await settle()
    expect(screen.queryByText(/^Couldn’t change/)).toBeNull()
    gates[1]!()
    await settle()
    expect(token('--desk-ground')).toBe('#1a1110')
    expect(screen.queryByText(/^Couldn’t change/)).toBeNull()
  })

  it('put the default on when the kept theme is no longer listed, and nothing without a default', async () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'gone', scheme: 'dark', tokens: { '--desk-ground': '#000000' } }))
    await mount(source())
    expect(radio('Paper').checked).toBe(true)
    expect(token('--desk-ground')).toBe('#f4efe6')
    cleanup()
    localStorage.clear()
    root.removeAttribute('style')
    const { default: _, ...from } = source()
    await mount(from)
    expect(THEMES.some(t => radio(t.name).checked)).toBe(false)
    expect(token('--desk-ground')).toBe('')
    expect(from.applied).not.toHaveBeenCalled()
  })

  it('take a kept theme the source no longer lists off, and forget it, with no default to wear', async () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'gone', scheme: 'dark', tokens: { '--desk-ground': '#000000', '--desk-gone': '#111111' } }))
    const { default: _, ...from } = source()
    await mount(from)
    expect(token('--desk-ground')).toBe('')
    expect(token('--desk-gone')).toBe('')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('give the person’s scheme back when a forgotten theme was worn, as a reload would', async () => {
    const gone = JSON.stringify({ id: 'gone', scheme: 'dark', tokens: { '--desk-ground': '#000000' } })
    localStorage.setItem(THEME_KEY, gone)
    new Function(themeScript())()
    expect(root.dataset.theme).toBe('dark')
    const { default: _, ...from } = source()
    await mount(from)
    expect(root.dataset.theme).toBeUndefined()
    expect(root.style.colorScheme).toBe('')
    cleanup()
    localStorage.setItem('desk.scheme', 'light')
    localStorage.setItem(THEME_KEY, gone)
    new Function(themeScript())()
    await mount(from)
    expect(root.dataset.theme).toBe('light')
  })

  it('draw no choices, and nothing on, for a source that lists none or fails to list', async () => {
    await mount(source({ list: async () => [] }))
    expect(screen.getByRole('group', { name: 'Theme' })).toBeTruthy()
    expect(screen.queryAllByRole('radio', { name: /^(Paper|Ember|Tide)/ })).toEqual([])
    cleanup()
    await mount(source({ list: () => Promise.reject(new Error('offline')) }))
    expect(screen.queryAllByRole('radio', { name: /^(Paper|Ember|Tide)/ })).toEqual([])
    expect(token('--desk-ground')).toBe('')
  })

  it('stop the rotation timer when unmounted', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 10, 30) })
    localStorage.setItem(THEME_ROTATION_KEY, 'hourly')
    const load = vi.fn(async (id: string) => ({ tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }))
    await mount(source({ load }))
    const loads = load.mock.calls.length
    cleanup()
    await act(async () => void vi.advanceTimersByTime(31 * 60_000))
    expect(load.mock.calls.length).toBe(loads)
  })

  it('follow another tab’s theme only as far as it passes the check', async () => {
    await mount(source())
    const many = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`--desk-x${i}`, '#000000']))
    const odd = JSON.stringify({
      id: 'ember',
      scheme: 'dark; color: red',
      tokens: { ...many, '--desk-ground': 'url(https://elsewhere.example/x)', '--desk-text-scale': '9', '--other': 'red' },
      wallpaper: 'url("https://elsewhere.example/a"), url("b")',
    })
    localStorage.setItem(THEME_KEY, odd)
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: odd })))
    expect(root.dataset.theme).toBe('light')
    expect(token('--desk-ground')).toBe('#f4efe6')
    const ok = JSON.stringify({ id: 'ember', scheme: 'dark', tokens: { ...many, '--desk-ground': 'url(x)', '--desk-text-scale': '9', '--other': 'red' }, wallpaper: 'url(https://elsewhere.example/a)' })
    localStorage.setItem(THEME_KEY, ok)
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: ok })))
    expect(root.dataset.theme).toBe('dark')
    expect(token('--desk-ground')).toBe('')
    expect(token('--desk-text-scale')).toBe('')
    expect(token('--other')).toBe('')
    expect(token('--desk-x399')).toBe('#000000')
    expect(token('--desk-x400')).toBe('')
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('wear a kept theme whose wallpaper isn’t text without its wallpaper, as the head script does', async () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'ember', scheme: 'dark', tokens: { '--desk-ground': '#1a1110' }, wallpaper: 5 }))
    new Function(themeScript())()
    render(<AppearanceSettings rows={{ theme: <NamedThemeRows source={source({ list: async () => [] })} /> }} look="auto" />)
    await settle()
    expect(root.dataset.theme).toBe('dark')
    expect(token('--desk-ground')).toBe('#1a1110')
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('keep the wallpaper chosen when the person’s picture arrives late, and offer their own only once there is one', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'none')
    const paper: ThemeWallpaper = { choose: vi.fn(), clear: vi.fn() }
    const view = await mount(source(), paper)
    expect(radio('Your own picture').disabled).toBe(true)
    // The app's copy of the picture loads after the page: not a choice of the person's.
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('None').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('')
    // A picture chosen with the button is what it was chosen for.
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    expect(paper.choose).toHaveBeenCalled()
    await view.rerender({ ...paper, own: '/new.jpg' })
    expect(radio('Your own picture').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('url("/new.jpg")')
  })

  it('take a picture that arrives after a cancelled Choose Picture… as unasked, when the app says it was cancelled', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'none')
    const paper: ThemeWallpaper = { choose: vi.fn(async () => false), clear: vi.fn() }
    const view = await mount(source(), paper)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    await settle()
    // The app's copy loads late, after the person cancelled the chooser: not the picture they asked for.
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('None').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('take a cancel from a chooser that returns a thenable, not a Promise', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'none')
    const cancelled: PromiseLike<boolean> = { then: (done => Promise.resolve(done?.(false))) as PromiseLike<boolean>['then'] }
    const paper: ThemeWallpaper = { choose: vi.fn(() => cancelled), clear: vi.fn() }
    const view = await mount(source(), paper)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    await settle()
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('None').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('end only the ask that was cancelled, not a newer Choose Picture…', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'none')
    let cancel = () => {}
    const asks = [new Promise<boolean>(resolve => (cancel = () => resolve(false))), new Promise<boolean>(() => {})]
    const paper: ThemeWallpaper = { choose: vi.fn(() => asks.shift()!), clear: vi.fn() }
    const view = await mount(source(), paper)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    // The first chooser says it was cancelled after the second was asked for: the second still stands.
    cancel()
    await settle()
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('Your own picture').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
  })

  it('show the person’s own picture after a reload with no theme on', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'own')
    const { default: _, ...from } = source()
    await mount(from, { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() })
    expect(radio('Your own picture').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
  })

  it('keep the person’s own picture when a kept theme no longer listed comes off', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'own')
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'gone', scheme: 'dark', tokens: { '--desk-ground': '#000' }, wallpaper: 'url("/me.jpg")' }))
    const { default: _, ...from } = source()
    await mount(from, { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() })
    expect(token('--desk-ground')).toBe('')
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
  })

  it('let a wallpaper chosen after Choose Picture… stand over a picture that arrives later', async () => {
    const paper: ThemeWallpaper = { choose: vi.fn(), clear: vi.fn() }
    const view = await mount(source(), paper)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    fireEvent.click(radio('None'))
    await view.rerender({ ...paper, own: '/me.jpg' })
    expect(radio('None').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('show a picture that replaces the person’s own, though it arrives unasked', async () => {
    localStorage.setItem(THEME_WALLPAPER_KEY, 'none')
    const paper: ThemeWallpaper = { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() }
    const view = await mount(source(), paper)
    expect(radio('None').checked).toBe(true)
    await view.rerender({ ...paper, own: '/other.jpg' })
    expect(radio('Your own picture').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('url("/other.jpg")')
  })

  it('show the wallpaper chosen while a theme loads, not the one chosen before, once it is on', async () => {
    let go = () => {}
    const from = source({ load: async id => (id === 'paper' && (await new Promise<void>(resolve => (go = resolve))), { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'ember', scheme: 'dark', tokens: TOKENS.ember }))
    await mount(from)
    fireEvent.click(radio('Paper'))
    await settle()
    fireEvent.click(radio('None'))
    go()
    await settle()
    expect(token('--desk-ground')).toBe('#f4efe6')
    expect(radio('None').checked).toBe(true)
    expect(token('--desk-wallpaper')).toBe('')
    expect(JSON.parse(localStorage.getItem(THEME_KEY)!).wallpaper).toBeUndefined()
  })

  it('leave a picture removed while a theme loads off once it is on', async () => {
    let go = () => {}
    const from = source({ load: async id => (id === 'tide' && (await new Promise<void>(resolve => (go = resolve))), { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    localStorage.setItem(THEME_WALLPAPER_KEY, 'own')
    const paper: ThemeWallpaper = { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() }
    const view = await mount(from, paper)
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
    fireEvent.click(radio('Tide'))
    await settle()
    const { own: _, ...cleared } = paper
    await view.rerender(cleared)
    go()
    await settle()
    expect(token('--desk-ground')).toBe('rgb(230 240 250)')
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('show a picture chosen while a theme loads, not the one before it, once the theme is on', async () => {
    let go = () => {}
    const from = source({ load: async id => (id === 'tide' && (await new Promise<void>(resolve => (go = resolve))), { tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }) })
    localStorage.setItem(THEME_WALLPAPER_KEY, 'own')
    const paper: ThemeWallpaper = { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() }
    const view = await mount(from, paper)
    fireEvent.click(radio('Tide'))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Choose Picture…' }))
    await view.rerender({ ...paper, own: '/new.jpg' })
    go()
    await settle()
    expect(token('--desk-ground')).toBe('rgb(230 240 250)')
    expect(token('--desk-wallpaper')).toBe('url("/new.jpg")')
    expect(JSON.parse(localStorage.getItem(THEME_KEY)!).wallpaper).toBe('url("/new.jpg")')
  })

  it('keep the keyboard in the wallpaper row when Remove Picture goes with the picture', async () => {
    const paper: ThemeWallpaper = { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() }
    const view = await mount(source(), paper)
    const remove = screen.getByRole('button', { name: 'Remove Picture' })
    remove.focus()
    fireEvent.click(remove)
    expect(paper.clear).toHaveBeenCalled()
    const { own: _, ...cleared } = paper
    await view.rerender(cleared)
    expect(screen.queryByRole('button', { name: 'Remove Picture' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose Picture…' }))
  })

  it('take the person’s picture away when it is removed, showing the theme’s own again', async () => {
    const paper: ThemeWallpaper = { own: '/me.jpg', choose: vi.fn(), clear: vi.fn() }
    localStorage.setItem(THEME_WALLPAPER_KEY, 'own')
    const view = await mount(source(), paper)
    expect(token('--desk-wallpaper')).toBe('url("/me.jpg")')
    const { own: _, ...cleared } = paper
    await view.rerender(cleared)
    expect(radio('The theme’s own').checked).toBe(true)
    expect(localStorage.getItem(THEME_WALLPAPER_KEY)).toBeNull()
    expect(token('--desk-wallpaper')).toBe('url("/paper.jpg")')
  })

  it('say nothing changed when a load fails with no theme on, and why when the source gives no reason', async () => {
    const { default: _, ...from } = source({ load: () => Promise.reject('offline') })
    await mount(from)
    fireEvent.click(radio('Ember'))
    await settle()
    expect(screen.getByText(/^Couldn’t change to Ember/).textContent).toBe('Couldn’t change to Ember: it could not be loaded. Nothing changed.')
  })

  it('leave nothing of a kept theme the head script refused, once another is on', async () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'x', scheme: 'sepia', tokens: { '--desk-shade': '#123456' } }))
    new Function(themeScript())()
    await mount(source())
    expect(token('--desk-ground')).toBe('#f4efe6')
    expect(token('--desk-shade')).toBe('')
  })

  it('draw no choices, and nothing on, for a source whose list throws rather than rejects', async () => {
    await mount(source({ list: () => { throw new Error('offline') } }))
    expect(screen.getByRole('group', { name: 'Theme' })).toBeTruthy()
    expect(screen.queryAllByRole('radio', { name: /^(Paper|Ember|Tide)/ })).toEqual([])
    expect(token('--desk-ground')).toBe('')
  })

  it('leave the rotation row out when asked to', async () => {
    render(<AppearanceSettings rows={{ theme: <NamedThemeRows source={source()} rotation={false} /> }} look="auto" />)
    await settle()
    expect(radio('Paper').checked).toBe(true)
    expect(screen.queryByRole('radiogroup', { name: 'Change theme' })).toBeNull()
  })

  it('draw the theme as radios with pictures, each swatch the picture before its label, as HIG §6 says', async () => {
    await mount(source({ list: async () => [...THEMES, { id: 'plain', name: 'Plain' }] }))
    // A RadioGroup is a fieldset, so its role is group: its pictures mark it, and no choice card is drawn.
    const group = screen.getByRole('group', { name: 'Theme' })
    expect(group.matches('.desk-radiogroup[data-pictures]')).toBe(true)
    expect(group.querySelector('.desk-choice')).toBeNull()
    const choices = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(choices.map(r => r.labels![0]!.textContent)).toEqual(['Paper', 'Ember', 'Tide', 'Plain'])
    const pictures = choices.map(r => r.closest('.desk-check-row')!.querySelector('.desk-radio-picture')!)
    // Each swatch as many colours as the theme gives; a theme with none keeps an empty square, so the labels stay in line.
    expect(pictures.map(p => p.firstElementChild?.children.length ?? 0)).toEqual([2, 2, 1, 0])
    expect(pictures[3]!.hasAttribute('data-empty')).toBe(true)
    // Painted in the theme's own colours, in the order it gives them.
    expect([...pictures[0]!.firstElementChild!.children].map(c => (c as HTMLElement).style.background)).toEqual(['rgb(244, 239, 230)', 'rgb(181, 84, 43)'])
    expect(pictures.every(p => p.getAttribute('aria-hidden') === 'true')).toBe(true)
    // The description is the radio's, read with it.
    expect(document.getElementById(choices[1]!.getAttribute('aria-describedby')!)!.textContent).toBe('Coals at night')
    expect(choices[2]!.hasAttribute('aria-describedby')).toBe(false)
    // The picture chooses, as the label does.
    fireEvent.click(pictures[1]!)
    await settle()
    expect(choices[1]!.checked).toBe(true)
    expect(token('--desk-ground')).toBe('#1a1110')
  })

  it('show only plain colours in a swatch', async () => {
    await mount(source({ list: async () => [{ id: 'paper', name: 'Paper', swatch: ['#f4efe6', 'url(https://elsewhere.example/x)'] }] }))
    const picture = radio('Paper').closest('.desk-check-row')!.querySelector('.desk-radio-picture')!
    expect(picture.firstElementChild!.children.length).toBe(1)
    expect(picture.innerHTML).not.toContain('elsewhere')
  })
  it('draw a list of the wrong shape as far as it reads, and wear only what passes', async () => {
    await mount(source({ list: async () => ({ paper: THEMES[0] }) as never }))
    expect(screen.queryAllByRole('radio', { name: /^Paper/ })).toEqual([])
    cleanup()
    const odd = [
      null,
      'paper',
      { id: 7, name: 'Seven' },
      { id: 'nameless', name: { text: 'Nameless' } },
      { id: 'tide', name: 'Tide', description: { text: 'Sea' }, swatch: 'rgb(0 0 0)', wallpaper: 7, scheme: 'blue' },
      { id: 'ember', name: 'Ember', swatch: [7, { colour: 'red' }, '#1a1110'] },
    ]
    await mount(source({ list: async () => odd as never, default: 'tide' }))
    expect(screen.queryAllByRole('radio', { name: /^(Seven|Nameless)/ })).toEqual([])
    expect(radio('Tide').checked).toBe(true)
    expect(root.dataset.theme).toBe('light')
    expect(token('--desk-wallpaper')).toBe('')
    expect(radio('Ember').closest('.desk-check-row')!.querySelector('.desk-radio-picture')!.firstElementChild!.children.length).toBe(1)
  })
})

describe('putting a named theme on', () => {
  it('drops a token that fails the check, says which, and never sets it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tokens = { '--desk-ground': '#ffffff', '--desk-accent': 'url(https://elsewhere.example/x)', '--brand': 'red', '--desk-wallpaper': '#000', '--desk-ink': 'red; color: blue' }
    const result = await applyNamedTheme(source({ load: async () => ({ tokens }) as never }), THEMES[2]!)
    expect(result).toEqual({ ok: true, id: 'tide', scheme: 'light', dropped: ['--desk-accent', '--brand', '--desk-wallpaper', '--desk-ink'] })
    expect(token('--desk-ground')).toBe('#ffffff')
    expect(token('--desk-accent')).toBe('')
    expect(token('--brand')).toBe('')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('--desk-accent'))
    expect(checkThemeTokens({ '--desk-ground': '#fff' })).toEqual({ tokens: { '--desk-ground': '#fff' }, dropped: [] })
  })

  it('works out light or dark from the ground, and keeps the scheme on when the ground can’t be read', async () => {
    expect(groundScheme({ '--desk-ground': '#000' })).toBe('dark')
    expect(groundScheme({ '--desk-ground': '#f8f8f8ff' })).toBe('light')
    expect(groundScheme({ '--desk-ground': 'rgb(20, 24, 30)' })).toBe('dark')
    expect(groundScheme({ '--desk-ground': 'rgba(250 250 250 / 0.9)' })).toBe('light')
    expect(groundScheme({ '--desk-ground': 'hsl(220 30% 12%)' })).toBe('dark')
    expect(groundScheme({ '--desk-ground': 'hsl(40deg, 60%, 92%)' })).toBe('light')
    expect(groundScheme({ '--desk-ground': 'var(--desk-paper)', '--desk-paper': '#fffef8' })).toBe('light')
    expect(groundScheme({ '--desk-ground': 'oklch(0.2 0.02 250)' })).toBeNull()
    // Numbers that aren't numbers can't be read either, rather than reading as light.
    for (const ground of ['rgb(. . .)', 'hsl(. 50% 50%)', 'rgb(1.2.3 4 5)']) expect(groundScheme({ '--desk-ground': ground })).toBeNull()
    expect(groundScheme({})).toBeNull()
    root.dataset.theme = 'dark'
    const result = await applyNamedTheme(source({ load: async () => ({ tokens: { '--desk-ground': 'oklch(0.2 0.02 250)' } }) }), { id: 'dusk', name: 'Dusk' })
    expect(result.ok && result.scheme).toBe('dark')
  })

  it('wears only light or dark, and a picture only of text, from a theme given straight from an unchecked list', async () => {
    const odd = { id: 'tide', name: 'Tide', scheme: 'blue', wallpaper: { url: '/tide.jpg' } } as unknown as NamedTheme
    const result = await applyNamedTheme(source(), odd)
    expect(result.ok && result.scheme).toBe('light')
    expect(root.dataset.theme).toBe('light')
    expect(token('--desk-wallpaper')).toBe('')
  })

  it('keeps the theme through the preference store, and the head script puts it on before the app loads', async () => {
    const kept: Record<string, string | null> = {}
    const store: PreferenceStore = { get: key => kept[key] ?? null, set: (key, value) => void (kept[key] = value) }
    setPreferenceStore(store)
    await applyNamedTheme(source(), THEMES[0]!)
    expect(JSON.parse(kept[THEME_KEY]!)).toEqual({ id: 'paper', scheme: 'light', tokens: TOKENS.paper, wallpaper: 'url("/paper.jpg")' })
    // The head script reads this browser's copy.
    expect(localStorage.getItem(THEME_KEY)).toBe(kept[THEME_KEY])
    root.removeAttribute('style')
    root.removeAttribute('data-theme')
    new Function(themeScript())()
    expect(token('--desk-ground')).toBe('#f4efe6')
    expect(token('--desk-accent')).toBe('#b5542b')
    expect(token('--desk-wallpaper')).toBe('url("/paper.jpg")')
    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
  })

  it('in the head script, checks a kept theme again, as a copy from elsewhere may not have been', () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({
      id: 'x',
      scheme: 'dark',
      tokens: { '--desk-ground': '#101010', '--desk-accent': 'url(https://elsewhere.example/x)', '--desk-text-scale': '9', '--other': 'red' },
      wallpaper: 'url(https://elsewhere.example/a) , url("x")',
    }))
    new Function(themeScript())()
    expect(token('--desk-ground')).toBe('#101010')
    expect(token('--desk-accent')).toBe('')
    expect(token('--desk-text-scale')).toBe('')
    expect(token('--other')).toBe('')
    expect(token('--desk-wallpaper')).toBe('')
    expect(root.dataset.theme).toBe('dark')
    localStorage.setItem(THEME_KEY, 'not json')
    expect(() => new Function(themeScript())()).not.toThrow()
  })
  it('in the head script, takes an easing of four numbers and refuses any other, as isPlainValue does (#637)', () => {
    for (const [ease, taken] of [...EASINGS_TAKEN.map(e => [e, true] as const), ...EASINGS_REFUSED.map(e => [e, false] as const)]) {
      root.removeAttribute('style')
      localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'x', scheme: 'dark', tokens: { '--desk-ground': '#101010', '--desk-ease': ease } }))
      new Function(themeScript())()
      expect(token('--desk-ground')).toBe('#101010')
      expect([ease, token('--desk-ease')]).toEqual([ease, taken ? ease : ''])
      expect(checkThemeTokens({ '--desk-ease': ease }).dropped).toEqual(taken ? [] : ['--desk-ease'])
    }
  })
  it('in the head script, takes no more tokens than a theme may carry, no odd scheme, and no wallpaper with anything to escape', () => {
    const many = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`--desk-x${i}`, '#000000']))
    for (const wallpaper of ['url("a\\"), url(b")', 'url("a\\a")', 'url(x)']) {
      root.removeAttribute('style')
      localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'x', scheme: 'dark', tokens: many, wallpaper }))
      new Function(themeScript())()
      expect(token('--desk-wallpaper')).toBe('')
    }
    expect(token('--desk-x399')).toBe('#000000')
    expect(token('--desk-x400')).toBe('')
    // A theme with an odd scheme, or no id, is no theme: none of it goes on.
    for (const odd of [{ id: 'x', scheme: 'dark;color:red' }, { scheme: 'dark' }]) {
      root.removeAttribute('style')
      root.removeAttribute('data-theme')
      localStorage.setItem(THEME_KEY, JSON.stringify({ ...odd, tokens: many }))
      new Function(themeScript())()
      expect(token('--desk-x0')).toBe('')
      expect(root.dataset.theme).toBeUndefined()
    }
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'x', scheme: 'light', tokens: {}, wallpaper: 'linear-gradient(#000, #fff)' }))
    new Function(themeScript())()
    expect(token('--desk-wallpaper')).toBe('linear-gradient(#000, #fff)')
  })

  it('splits light from dark where black and white text contrast equally', () => {
    expect(groundScheme({ '--desk-ground': '#767676' })).toBe('light')
    expect(groundScheme({ '--desk-ground': '#757575' })).toBe('dark')
  })

  it('says only that a theme could not be loaded when the load gives back something other than tokens, or throws', async () => {
    await applyNamedTheme(source(), THEMES[0]!)
    const odd = [null, undefined, 'paper', [], { tokens: null }, { tokens: 'paper' }, { tokens: [] }]
    const loads: ThemeSource['load'][] = [...odd.map(loaded => async () => loaded as never), () => { throw new TypeError('load is not a function') }]
    for (const [i, load] of loads.entries()) {
      const result = await applyNamedTheme(source({ load }), { id: `odd${i}`, name: 'Odd' })
      expect(result).toEqual({ ok: false, id: `odd${i}`, reason: i === odd.length ? 'load is not a function' : 'it could not be loaded' })
      expect(token('--desk-ground')).toBe('#f4efe6')
      expect(root.dataset.theme).toBe('light')
    }
  })

  it('takes the last theme’s tokens off for a theme with none, and keeps its scheme', async () => {
    await applyNamedTheme(source(), THEMES[0]!)
    const result = await applyNamedTheme(source({ load: async () => ({ tokens: {} }) }), { id: 'bare', name: 'Bare' })
    expect(result).toEqual({ ok: true, id: 'bare', scheme: 'light', dropped: [] })
    expect(token('--desk-ground')).toBe('')
  })

  it('shows a picture only when it is an image by reference or a plain value', () => {
    // A `blob:` URL too: it dies with the page, so the next first paint would show nothing.
    for (const picture of ['red; background: url(https://elsewhere.example/x)', 'image-set("x.png" 1x)', 'url(https://elsewhere.example/x)', 'blob:https://app.example/1']) {
      showWallpaper(picture)
      expect(token('--desk-wallpaper')).toBe('')
    }
    showWallpaper('/a")b.png')
    expect(token('--desk-wallpaper')).toBe('url("/a%22)b.png")')
  })

  it('shows a picture with a quote in it, such as an SVG, now and again on the next first paint', async () => {
    const svg = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'
    await applyNamedTheme(source(), { ...THEMES[0]!, wallpaper: svg })
    const shown = 'url("data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22/>")'
    expect(token('--desk-wallpaper')).toBe(shown)
    root.removeAttribute('style')
    new Function(themeScript())()
    expect(token('--desk-wallpaper')).toBe(shown)
    // A backslash would be read as an escape, not as part of the address: refused rather than changed.
    showWallpaper('/a\\b.png')
    expect(token('--desk-wallpaper')).toBe('')
  })
})

describe('rotation', () => {
  it('is the same all through a period, and moves on at its local boundary', () => {
    const at = (h: number, d = 7) => new Date(2026, 11, d, h, 0)
    expect(rotationIndex('hourly', 3, new Date(2026, 11, 7, 10, 1))).toBe(rotationIndex('hourly', 3, new Date(2026, 11, 7, 10, 59)))
    expect(rotationIndex('hourly', 3, at(11))).toBe((rotationIndex('hourly', 3, at(10))! + 1) % 3)
    expect(rotationIndex('daily', 3, at(0))).toBe(rotationIndex('daily', 3, at(23)))
    // 7 December 2026 is a Monday: a week starts there, not on the Sunday before.
    expect(rotationIndex('weekly', 3, new Date(2026, 11, 6, 23, 59))).not.toBe(rotationIndex('weekly', 3, at(0)))
    expect(rotationIndex('weekly', 3, at(0))).toBe(rotationIndex('weekly', 3, new Date(2026, 11, 13, 23, 59)))
    expect(rotationIndex('off', 3)).toBeNull()
    expect(rotationIndex('daily', 0)).toBeNull()
    expect(untilNextRotation('hourly', new Date(2026, 11, 7, 10, 30))).toBe(30 * 60_000)
    expect(untilNextRotation('daily', new Date(2026, 11, 7, 23, 0))).toBe(60 * 60_000)
  })
})

describe('the look row', () => {
  it('says what each look is, and which one Automatic gives on this device', () => {
    vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })
    render(<AppearanceSettings rows={{ look: true }} look="auto" />)
    const look = within(screen.getByRole('group', { name: 'Look' }))
    const description = (name: string) => document.getElementById((look.getByRole('radio', { name }) as HTMLInputElement).getAttribute('aria-describedby')!)!.textContent
    expect(description('Automatic')).toBe('GNOME on this device.')
    expect(description('Mac')).toBe('Coloured window buttons on the left.')
    expect(description('Windows')).toBe('Square buttons on the right, the title at the start.')
  })
})

describe('a desk that wears its host’s theme', () => {
  // Kept by this app on its own, and put on by the head script: `--desk-rule` is the named theme’s alone.
  const keepPaper = () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'paper', scheme: 'light', tokens: TOKENS.paper, wallpaper: 'url("/paper.jpg")' }))
    new Function(themeScript())()
    expect(token('--desk-rule')).toBe('#d9cfbf')
  }
  const hostTheme: DeskTheme = { mode: 'dark', look: 'windows', tokens: { '--desk-ground': '#101010', '--desk-accent': '#ff8800' }, wallpaper: '#203040' }
  const expectHostOnly = () => {
    expect(token('--desk-rule')).toBe('')
    expect(token('--desk-ground')).toBe('#101010')
    expect(token('--desk-accent')).toBe('#ff8800')
    expect(token('--desk-wallpaper')).toBe('#203040')
    expect(root.dataset.theme).toBe('dark')
  }
  function Keeper({ from }: { readonly from: ThemeSource }) {
    useNamedThemes(from)
    return null
  }
  // The keeper mounted at once, or only when asked, so the host’s theme can come before it.
  function Later({ from, now }: { readonly from: ThemeSource; readonly now: boolean }) {
    const [on, setOn] = useState(now)
    return on ? <Keeper from={from} /> : <button onClick={() => setOn(true)}>keep</button>
  }

  it('takes off a theme worn before a frame’s theme came, keeps the frame’s tokens, and none of a theme still loading', async () => {
    let finish = () => {}
    const from = source({ load: id => new Promise(resolve => (finish = () => resolve({ tokens: TOKENS[id]! as Record<`--desk-${string}`, string> }))) })
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'paper', scheme: 'light', tokens: TOKENS.paper, wallpaper: '#eeeeee' }))
    // The frame bridge, as `APP_BRIDGE_SCRIPT` makes it: it sets the frame's tokens itself, then says so.
    const themed: ((theme: unknown) => void)[] = []
    const bridge = { theme: null as unknown, onTheme: (handler: (theme: unknown) => void) => void themed.push(handler) }
    vi.stubGlobal('desk', bridge)
    render(
      <DeskProvider host={null}>
        <Keeper from={from} />
      </DeskProvider>,
    )
    await settle()
    expect(token('--desk-rule')).toBe('#d9cfbf')
    act(() => {
      bridge.theme = { mode: 'dark', tokens: { '--desk-accent': '#ff8800' } }
      root.style.setProperty('--desk-accent', '#ff8800')
      themed.forEach(handler => handler(bridge.theme))
    })
    await settle()
    finish()
    await settle()
    expect(token('--desk-rule')).toBe('')
    expect(token('--desk-ground')).toBe('')
    expect(token('--desk-wallpaper')).toBe('')
    expect(token('--desk-accent')).toBe('#ff8800')
    expect(from.applied).not.toHaveBeenCalled()
  })

  it('wears only the host’s theme when the keeper looks first, declared with themeFromHost', async () => {
    keepPaper()
    const from = source()
    render(
      <DeskProvider app={{ name: 'Garage', themeFromHost: true }}>
        <Later from={from} now />
      </DeskProvider>,
    )
    await settle()
    expect(token('--desk-rule')).toBe('')
    expect(token('--desk-wallpaper')).toBe('')
    act(() => applyTheme(hostTheme))
    await settle()
    expectHostOnly()
    expect(from.applied).not.toHaveBeenCalled()
  })

  it('wears only the host’s theme when the theme comes through the host bridge first', async () => {
    keepPaper()
    const host = createMemoryHost()
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] }))
    const from = source()
    render(
      <DeskProvider host={host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <Later from={from} now={false} />
      </DeskProvider>,
    )
    act(() => primary.publish('theme', hostTheme))
    await settle()
    expect(token('--desk-accent')).toBe('#ff8800')
    fireEvent.click(screen.getByRole('button', { name: 'keep' }))
    await settle()
    expectHostOnly()
    expect(from.applied).not.toHaveBeenCalled()
  })

  it('runs no rotation, and puts no default on', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 7, 23, 30) })
    localStorage.setItem(THEME_ROTATION_KEY, 'hourly')
    const from = source()
    render(
      <DeskProvider app={{ name: 'Garage', themeFromHost: true }}>
        <Keeper from={from} />
      </DeskProvider>,
    )
    await settle()
    await act(async () => void vi.advanceTimersByTime(2 * 3_600_000))
    await settle()
    expect(from.applied).not.toHaveBeenCalled()
    expect(token('--desk-ground')).toBe('')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('in the head script, does nothing in a page with the frame bridge', () => {
    localStorage.setItem(THEME_KEY, JSON.stringify({ id: 'paper', scheme: 'light', tokens: TOKENS.paper, wallpaper: 'url("/paper.jpg")' }))
    vi.stubGlobal('desk', { theme: null })
    new Function(themeScript())()
    expect(root.getAttribute('style')).toBeNull()
    expect(root.dataset.theme).toBeUndefined()
  })
})
