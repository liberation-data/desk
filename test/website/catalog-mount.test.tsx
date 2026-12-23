// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { readdirSync } from 'node:fs'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkThemeTokens, groundScheme, luminance, parseColour } from '../../src/themes/theme.js'
import { catalogHeadScript, CATALOG_LOOK_KEY, CATALOG_SCHEME_KEY, CATALOG_THEME_KEY } from '../../website/src/catalog/choices.js'
import { ExampleBoundary, mountCatalog } from '../../website/src/catalog/mount.js'
import { catalogTheme, THEME_CHOICES, THEME_IDS } from '../../website/src/catalog/themes.js'
import { isShown, STATES } from '../../website/src/catalog/types.js'
import type { CatalogEntry } from '../../website/src/catalog/types.js'

/*
 * The catalog's live examples (website/src/catalog/mount.tsx, desk#442): one root draws every placeholder through
 * portals, an example that throws breaks only itself, and the switches keep their choices under the catalog's own
 * keys, never the person's `desk.scheme`, `desk.look` and `desk.theme`, which every Desk app on the origin shares.
 * And the catalog's themes (themes.ts) and its head script (choices.ts).
 */

const root = document.documentElement

function reset() {
  cleanup()
  document.body.replaceChildren()
  localStorage.clear()
  root.removeAttribute('style')
  for (const name of ['theme', 'look', 'catalogReady']) delete root.dataset[name]
}

beforeEach(reset)
afterEach(reset)

/** A page as the Astro pages leave it: the switches' bar, and a placeholder per example. */
function page(...mounts: string[]) {
  const switches = document.createElement('div')
  switches.dataset.catalogSwitches = ''
  const slots = mounts.map(name => {
    const slot = document.createElement('div')
    slot.dataset.catalogMount = name
    return slot
  })
  document.body.append(switches, ...slots)
  return { switches, slots }
}

async function mount() {
  await act(async () => {
    await mountCatalog()
  })
  await vi.waitFor(() => expect(root.dataset.catalogReady).toBe(''))
}

const option = (switches: HTMLElement, group: string, value: string) =>
  switches.querySelector<HTMLElement>(`[role=radiogroup][aria-label="${group}"] [data-value="${value}"]`)!

describe('the catalog’s mount', () => {
  it('draws each placeholder it can find an example for, in its own place, and leaves the rest empty', async () => {
    const { switches, slots } = page('Button:rest:0', 'Toggle:rest:0', 'Button:empty:0', 'Gauge:rest:0', 'Button:rest:99')
    await mount()
    const [button, toggle, empty, unknown, beyond] = slots as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement]
    expect(button.querySelector('button')?.textContent).toBe('Add a bike')
    expect(toggle.querySelector('[role=switch], input')).not.toBeNull()
    expect(empty.childElementCount).toBe(0)
    expect(unknown.childElementCount).toBe(0)
    expect(beyond.childElementCount).toBe(0)
    expect([...switches.querySelectorAll('[role=radiogroup]')].map(g => g.getAttribute('aria-label'))).toEqual(['Light or dark', 'Look', 'Theme'])
  })

  it('shows each switch’s name before it, as its accessible name says, and reads it only once', async () => {
    const { switches } = page('Button:rest:0')
    await mount()
    const rows = [...switches.querySelectorAll('.catalog-switch')]
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      const [shown, group] = [...row.children] as [HTMLElement, HTMLElement]
      expect(row.childElementCount).toBe(2)
      expect(shown.matches('.catalog-switch-label')).toBe(true)
      expect(shown.getAttribute('aria-hidden')).toBe('true')
      expect(group).toBe(row.querySelector('[role=radiogroup]'))
      expect(group.getAttribute('aria-label')).toBe(shown.textContent)
    }
  })

  it('keeps an example that throws to its own place: the others still draw', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = document.createElement('div')
    const fine = document.createElement('div')
    document.body.append(broken, fine)
    const Throws = () => {
      throw new Error('no ride to show')
    }
    render(
      <>
        {createPortal(<ExampleBoundary><Throws /></ExampleBoundary>, broken)}
        {createPortal(<ExampleBoundary><button>Save ride</button></ExampleBoundary>, fine)}
      </>,
    )
    expect(broken.querySelector('[role=alert]')?.textContent).toContain('This example couldn’t be drawn: no ride to show.')
    expect(fine.querySelector('button')?.textContent).toBe('Save ride')
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it('keeps the switches’ choices under its own keys, and leaves the person’s Desk choices as they were', async () => {
    // What a Desk app on the same origin keeps: the catalog must neither change these nor forget the theme.
    const theirs = { 'desk.scheme': 'dark', 'desk.look': 'gnome', 'desk.theme': JSON.stringify({ id: 'nord', scheme: 'dark', tokens: { '--desk-accent': '#88c0d0' } }) }
    for (const [key, value] of Object.entries(theirs)) localStorage.setItem(key, value)
    const { switches } = page('Button:rest:0')
    await mount()
    act(() => option(switches, 'Light or dark', 'light').click())
    expect(root.dataset.theme).toBe('light')
    act(() => option(switches, 'Look', 'windows').click())
    expect(root.dataset.look).toBe('windows')
    act(() => option(switches, 'Theme', 'ember').click())
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.getPropertyValue('--desk-accent')).toBe('#f97316')
    expect({ scheme: localStorage.getItem(CATALOG_SCHEME_KEY), look: localStorage.getItem(CATALOG_LOOK_KEY), theme: localStorage.getItem(CATALOG_THEME_KEY) }).toEqual({ scheme: 'light', look: 'windows', theme: 'ember' })
    for (const [key, value] of Object.entries(theirs)) expect(localStorage.getItem(key), key).toBe(value)
  })

  it('takes a theme off for Desk’s own, with its colours and its light or dark', async () => {
    localStorage.setItem(CATALOG_SCHEME_KEY, 'light')
    const { switches } = page('Button:rest:0')
    await mount()
    act(() => option(switches, 'Theme', 'ember').click())
    expect((option(switches, 'Light or dark', 'light') as HTMLButtonElement).disabled).toBe(true)
    act(() => option(switches, 'Theme', 'desk').click())
    expect(root.style.getPropertyValue('--desk-accent')).toBe('')
    expect(root.style.colorScheme).toBe('')
    expect(root.dataset.theme).toBe('light')
    expect(localStorage.getItem(CATALOG_THEME_KEY)).toBeNull()
  })

  it('leaves ⌘= ⌘- ⌘0 to the browser’s zoom: the person’s text size in their Desk apps is theirs', async () => {
    localStorage.setItem('desk.textScale', '1.25')
    const { slots } = page('Button:rest:0')
    await mount()
    const button = slots[0]!.querySelector('button')!
    for (const key of ['=', '-', '0']) {
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
        const press = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifier })
        act(() => {
          button.dispatchEvent(press)
        })
        expect(press.defaultPrevented, `${key} ${Object.keys(modifier)[0]}`).toBe(false)
      }
    }
    expect(localStorage.getItem('desk.textScale')).toBe('1.25')
    expect(root.style.getPropertyValue('--desk-text-scale')).toBe('1.25')
  })

  it('goes back to the system’s light or dark', async () => {
    localStorage.setItem(CATALOG_SCHEME_KEY, 'dark')
    const { switches } = page('Button:rest:0')
    await mount()
    expect(root.dataset.theme).toBe('dark')
    act(() => option(switches, 'Light or dark', 'system').click())
    expect(root.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem(CATALOG_SCHEME_KEY)).toBeNull()
  })
})

/*
 * The whole page at once, every example of every component and the switches, used every way a visitor can: what it
 * leaves outside the page. A DeskProvider sets up app-wide things (passes 1 and 2 found two that reached the person's
 * Desk apps on the origin), so this holds the page to an inventory rather than one case at a time: a listener, a
 * key, a message or a sound that Desk starts adding under the catalog shows up here first.
 */
describe('the catalog, every example at once', () => {
  const pages = readdirSync('website/src/catalog/components', { recursive: true }).filter(f => f.endsWith('.tsx')).map(f => f.slice(0, -4))

  /** Every placeholder every page has: each state's examples, then the do and don't pairs. */
  async function everyPlaceholder(): Promise<string[]> {
    const entries = await Promise.all(pages.map(async name => [name, ((await import(`../../website/src/catalog/components/${name}.tsx`)) as { default: CatalogEntry }).default] as const))
    return entries.flatMap(([name, entry]) => [
      ...STATES.flatMap(id => {
        const state = entry.states[id]
        return isShown(state) ? state.examples.map((_, at) => `${name}:${id}:${at}`) : []
      }),
      ...(entry.doDont ?? []).flatMap((_, at) => [`${name}:do:${at}`, `${name}:dont:${at}`]),
    ])
  }

  /** The browser's own keys, which nothing on a docs page may take: find, address bar, settings, back, reload, zoom, tabs. */
  const BROWSER_KEYS = ['f', 'g', 'l', 'r', 't', 'w', 'p', 's', ',', '[', ']', '=', '-', '0', '+'].flatMap(key => [{ key, metaKey: true }, { key, ctrlKey: true }])
  // Plain ones too: F5 reloads, F3 finds again, / and ' start Firefox's quick find, Escape stops a load. And back and
  // forward: Alt+← → (⌘← → on a Mac), which a focused control's arrow keys must leave alone.
  const PLAIN_KEYS = [
    ...['F5', 'F3', 'F11', '/', "'", 'Escape'].map(key => ({ key })),
    ...['ArrowLeft', 'ArrowRight'].flatMap(key => [{ key, altKey: true }, { key, metaKey: true }]),
  ]

  const snapshot = (storage: Storage) => Object.fromEntries(Array.from({ length: storage.length }, (_, i) => storage.key(i)!).map(key => [key, storage.getItem(key)]))

  it('changes nothing outside the page but its own keys, and takes none of the browser’s', async () => {
    // What the person's Desk apps on liberation-data.com keep: theirs, across the origin and in this tab's session.
    const theirs = {
      'desk.scheme': 'dark',
      'desk.look': 'gnome',
      'desk.textScale': '1.25',
      'desk.theme': JSON.stringify({ id: 'nord', scheme: 'dark', tokens: { '--desk-accent': '#88c0d0' } }),
      'desk.split.sidebar': '240',
      'desk.widgets.clock': 'front',
    }
    for (const [key, value] of Object.entries(theirs)) localStorage.setItem(key, value)
    sessionStorage.setItem('desk.session', 'theirs')
    const session = snapshot(sessionStorage)
    document.title = 'Button · Desk components'
    const { href } = location
    const entries = history.length

    // Every kind of reach outside the page a desk has, watched: listeners on the window and document, messages,
    // channels, a database, sounds.
    const listening: string[] = []
    for (const [where, target] of [['window', window], ['document', document]] as const) {
      const add = target.addEventListener.bind(target)
      vi.spyOn(target, 'addEventListener').mockImplementation((type, ...rest) => {
        listening.push(`${where}:${type}`)
        add(type, ...rest)
      })
    }
    const posted = vi.spyOn(window, 'postMessage')
    const reached = vi.fn()
    vi.stubGlobal('BroadcastChannel', class { constructor() { reached('BroadcastChannel') } })
    vi.stubGlobal('indexedDB', { open: () => reached('indexedDB') })
    vi.stubGlobal('AudioContext', class { constructor() { reached('AudioContext') } })
    vi.stubGlobal('Audio', class { constructor() { reached('Audio') } })

    try {
      const { switches } = page(...(await everyPlaceholder()))
      await mount()

      // Every control, every way: each option of each switch and example, typed in, slid, ticked.
      const controls = () => [...document.querySelectorAll<HTMLElement>('button, [role=radio], [role=switch], input')].filter(c => !(c as HTMLButtonElement).disabled)
      for (const control of controls()) {
        act(() => {
          if (control instanceof HTMLInputElement && (control.type === 'text' || control.type === 'email' || control.type === 'search' || control.type === '')) fireEvent.change(control, { target: { value: 'Ride to work' } })
          else if (control instanceof HTMLInputElement && control.type === 'range') fireEvent.change(control, { target: { value: control.max || '100' } })
          else control.click()
        })
      }
      // Every switch back to where it started, so a choice put back is tried too.
      for (const value of ['system', 'mac', 'desk']) act(() => option(switches, value === 'system' ? 'Light or dark' : value === 'mac' ? 'Look' : 'Theme', value).click())

      // The browser's keys, pressed on the page and on every control.
      const pressed: string[] = []
      for (const target of [document.body, ...controls()])
        for (const keys of [...BROWSER_KEYS, ...PLAIN_KEYS]) {
          const press = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...keys })
          act(() => {
            target.focus()
            target.dispatchEvent(press)
          })
          if (press.defaultPrevented) pressed.push(`${Object.keys(keys).filter(k => k !== 'key').join('+') || 'plain'} ${keys.key} on ${target.tagName.toLowerCase()}${target.getAttribute('aria-label') ? ` "${target.getAttribute('aria-label')}"` : ''}`)
        }
      expect(pressed, 'browser keys taken').toEqual([])

      const now = snapshot(localStorage)
      const changed = Object.keys({ ...theirs, ...now }).filter(key => now[key] !== (theirs as Record<string, string>)[key])
      expect(changed.filter(key => !key.startsWith('desk.catalog.')), 'keys outside the catalog’s own').toEqual([])
      expect(snapshot(sessionStorage)).toEqual(session)
      expect({ title: document.title, href: location.href, entries: history.length }).toEqual({ title: 'Button · Desk components', href, entries })
      expect(posted).not.toHaveBeenCalled()
      expect(reached).not.toHaveBeenCalled()
      // What the page listens to outside its own elements. Each was read in the audit (desk#448): `storage` follows the
      // catalog's choices in another tab; React's `selectionchange` is the page's own. No keydown: the desk is told
      // `textSizeKeys={false}`, so the browser's zoom keys are the browser's. Nothing on leaving the page, on another
      // window's messages, or on history.
      const ALLOWED = new Set(['window:storage', 'document:selectionchange'])
      expect([...new Set(listening)].filter(type => !ALLOWED.has(type)), 'listeners outside the page’s elements').toEqual([])
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
      sessionStorage.clear()
      document.title = ''
    }
  })
})

describe('the catalog’s head script', () => {
  const run = () => new Function(catalogHeadScript())()

  it('wears the kept theme, its tokens and its light or dark, over the kept scheme, and the kept look', () => {
    localStorage.setItem(CATALOG_SCHEME_KEY, 'dark')
    localStorage.setItem(CATALOG_THEME_KEY, 'harbour')
    localStorage.setItem(CATALOG_LOOK_KEY, 'gnome')
    run()
    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
    expect(root.style.getPropertyValue('--desk-accent')).toBe(catalogTheme('harbour')!.tokens['--desk-accent'])
    expect(root.dataset.look).toBe('gnome')
  })

  it('wears the kept scheme with no theme, and nothing it doesn’t know', () => {
    localStorage.setItem(CATALOG_SCHEME_KEY, 'dark')
    localStorage.setItem(CATALOG_THEME_KEY, '__proto__')
    localStorage.setItem(CATALOG_LOOK_KEY, 'amiga')
    run()
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.length).toBe(0)
    expect(root.hasAttribute('data-look')).toBe(false)
  })

  it('reads none of the person’s Desk choices but the text size', () => {
    localStorage.setItem('desk.scheme', 'dark')
    localStorage.setItem('desk.look', 'windows')
    localStorage.setItem('desk.theme', JSON.stringify({ id: 'nord', scheme: 'dark', tokens: { '--desk-accent': '#88c0d0' } }))
    localStorage.setItem('desk.textScale', '1.25')
    run()
    expect(root.hasAttribute('data-theme')).toBe(false)
    expect(root.hasAttribute('data-look')).toBe(false)
    expect(root.style.getPropertyValue('--desk-accent')).toBe('')
    expect(root.style.getPropertyValue('--desk-text-scale')).toBe('1.25')
  })
})

describe('the catalog’s themes', () => {
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(parseColour(a)!), luminance(parseColour(b)!)].sort((p, q) => q - p) as [number, number]
    return (x + 0.05) / (y + 0.05)
  }

  it('are listed after Desk’s own, each light or dark', () => {
    expect(THEME_CHOICES[0]).toEqual({ value: 'desk', label: 'Desk' })
    expect(THEME_CHOICES.slice(1).map(t => t.value)).toEqual(THEME_IDS)
    for (const choice of THEME_CHOICES.slice(1)) expect(['light', 'dark'], choice.value).toContain(choice.scheme)
    expect(catalogTheme(null)).toBeNull()
    expect(catalogTheme('desk')).toBeNull()
  })

  it.each(THEME_IDS)('%s sets only tokens a theme may, and is the light or dark its ground is', id => {
    const theme = catalogTheme(id)!
    expect(checkThemeTokens(theme.tokens).dropped).toEqual([])
    expect(groundScheme(theme.tokens)).toBe(theme.scheme)
  })

  it.each(THEME_IDS)('%s assigns the colour roles, and its words read on its layers (HIG.md §2 Colour)', id => {
    const { tokens } = catalogTheme(id)!
    for (const role of ['ground', 'surface', 'titlebar', 'ink', 'muted', 'rule', 'accent', 'page']) expect(tokens, role).toHaveProperty(`--desk-${role}`)
    for (const layer of ['surface', 'titlebar', 'ground', 'page'] as const)
      for (const words of ['ink', 'muted'] as const)
        expect(contrast(tokens[`--desk-${words}`]!, tokens[`--desk-${layer}`]!), `${words} on ${layer}`).toBeGreaterThanOrEqual(4.5)
  })
})
