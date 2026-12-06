// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setPreferenceStore } from '../../src/core/index.js'
import type { PreferenceStore } from '../../src/core/index.js'
import { AppearanceSettings } from '../../src/react/index.js'
import {
  applyNamedTheme,
  checkThemeTokens,
  groundScheme,
  NamedThemeRows,
  rotationIndex,
  THEME_KEY,
  THEME_ROTATION_KEY,
  themeScript,
  untilNextRotation,
} from '../../src/themes/index.js'
import type { NamedTheme, ThemeSource, ThemeWallpaper } from '../../src/themes/index.js'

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
// A choice card's name runs on into its description: the name is what it starts with.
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
    fireEvent.click(radio('Your own picture'))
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
    expect(groundScheme({})).toBeNull()
    root.dataset.theme = 'dark'
    const result = await applyNamedTheme(source({ load: async () => ({ tokens: { '--desk-ground': 'oklch(0.2 0.02 250)' } }) }), { id: 'dusk', name: 'Dusk' })
    expect(result.ok && result.scheme).toBe('dark')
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
