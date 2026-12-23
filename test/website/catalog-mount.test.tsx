// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkThemeTokens, groundScheme, luminance, parseColour } from '../../src/themes/theme.js'
import { catalogHeadScript, CATALOG_LOOK_KEY, CATALOG_SCHEME_KEY, CATALOG_THEME_KEY } from '../../website/src/catalog/choices.js'
import { ExampleBoundary, mountCatalog } from '../../website/src/catalog/mount.js'
import { catalogTheme, THEME_CHOICES, THEME_IDS } from '../../website/src/catalog/themes.js'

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

  it('still lets an example hear the keys it uses', async () => {
    const { slots } = page('Button:rest:0')
    await mount()
    const button = slots[0]!.querySelector('button')!
    const heard: string[] = []
    button.addEventListener('keydown', event => heard.push(event.key))
    act(() => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      button.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true }))
    })
    expect(heard).toEqual(['Enter', '='])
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
