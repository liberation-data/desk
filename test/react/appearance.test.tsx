// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId, THEME_CHANGE } from '../../src/core/index.js'
import { createFx } from '../../src/fx/index.js'
import {
  AppearanceSettings,
  colorScheme,
  COLOR_SCHEME_SCRIPT,
  colorSchemeScript,
  Desktop,
  DeskProvider,
  DeskShell,
  Dock,
  dockItem,
  MenuBar,
  menuCommand,
  useCommand,
  setColorScheme,
  setLookChoice,
  setTextScale,
} from '../../src/react/index.js'
import type { DeskApp, Menu } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  delete (window as { desk?: unknown }).desk
  vi.restoreAllMocks()
})

const MENUS: Menu[] = [{ id: 'app', label: 'Garage', emphasis: true, items: [] }]
const BASE: DeskApp = { name: 'Garage', version: '1.0' }

function mount(app: DeskApp, look: 'auto' | 'mac' = 'auto') {
  const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
  const view = (next: DeskApp) => (
    <DeskProvider desk={desk} app={next} look={look}>
      <MenuBar menus={MENUS} />
      <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} />
      <Dock entries={[dockItem({ id: 'rides', label: 'Rides', icon: <i /> })]} />
    </DeskProvider>
  )
  const { rerender } = render(view(app))
  return { desk, update: (next: DeskApp) => rerender(view(next)) }
}

const dockNames = () => within(screen.getByRole('toolbar', { name: 'Dock' })).getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent)
const settingsWindow = () => document.querySelector<HTMLElement>('[data-desk-window="settings"]')!
const ctrlComma = () => fireEvent.keyDown(document.body, { key: ',', ctrlKey: true })

describe('Appearance', () => {
  it('alone gives an app Settings, with light, dark and the system to choose from', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    expect(dockNames()).toEqual(['Rides', 'Settings', 'About'])
    ctrlComma()
    expect(focusedId(desk.getState())).toBe('settings')
    const settings = within(settingsWindow())
    expect(settings.getByRole('heading', { name: 'Appearance' })).toBeTruthy()
    expect((settings.getByRole('radio', { name: 'Follow the system' }) as HTMLInputElement).checked).toBe(true)
    expect(settings.queryByRole('group', { name: 'Look' })).toBeNull()
  })

  it('puts the chosen scheme on the page and remembers it; the system’s takes the attribute away', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    act(() => desk.open('settings'))
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('desk.scheme')).toBe('dark')
    expect(colorScheme()).toBe('dark')
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Follow the system' }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem('desk.scheme')).toBeNull()
  })

  it('where the browser will not keep it, still applies the choice until the page closes, the system’s too', () => {
    localStorage.setItem('desk.scheme', 'light')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    act(() => desk.open('settings'))
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Follow the system' }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(colorScheme()).toBe('system')
  })

  it('follows a scheme chosen in another tab', () => {
    mount({ ...BASE, settings: { appearance: true } })
    localStorage.setItem('desk.scheme', 'dark')
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'desk.scheme', newValue: 'dark' })))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('applies a remembered scheme as the desk mounts, and the head script does the same before it', () => {
    localStorage.setItem('desk.scheme', 'light')
    new Function(COLOR_SCHEME_SCRIPT)()
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    document.documentElement.removeAttribute('data-theme')
    mount({ ...BASE, settings: { appearance: true } })
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('ignores a kept scheme or look that is none of the choices: the defaults stand, and nothing odd goes on the page', () => {
    localStorage.setItem('desk.scheme', 'purple')
    localStorage.setItem('desk.look', 'beos')
    const { desk } = mount({ ...BASE, settings: { appearance: { scheme: true, look: true } } }, 'mac')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(document.documentElement.dataset.look).toBe('mac')
    act(() => desk.open('settings'))
    const settings = within(settingsWindow())
    expect((settings.getByRole('radio', { name: 'Follow the system' }) as HTMLInputElement).checked).toBe(true)
    expect((settings.getByRole('radio', { name: 'Mac' }) as HTMLInputElement).checked).toBe(true)
  })

  it('leaves the page’s theme alone in an app that does not offer the scheme', () => {
    setColorScheme('dark')
    mount({ ...BASE, settings: { appearance: { look: true } } })
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('offers only the rows the app chose: the look, sounds, and a theme picker of its own, without light and dark', () => {
    const fx = createFx({ storageKey: 'test.sounds' })
    const { desk } = mount({ ...BASE, settings: { appearance: { look: true, sounds: fx, soundsDescription: 'When a ride needs you', theme: <p>Ember theme</p> } } }, 'mac')
    act(() => desk.open('settings'))
    const settings = within(settingsWindow())
    expect(settings.queryByRole('radio', { name: 'Dark' })).toBeNull()
    expect(settings.getByText('Ember theme')).toBeTruthy()
    expect(settings.getByRole('switch', { name: /Sounds/ })).toBeTruthy()
    expect(settings.getByText('When a ride needs you')).toBeTruthy()
    expect(document.documentElement.dataset.look).toBe('mac')
    fireEvent.click(settings.getByRole('radio', { name: 'GNOME' }))
    expect(document.documentElement.dataset.look).toBe('gnome')
    expect(localStorage.getItem('desk.look')).toBe('gnome')
  })

  it('has no theme row for a picker left out as `false`, so with no other row there is no Settings', () => {
    const offersThemes = false
    mount({ ...BASE, settings: { appearance: { theme: offersThemes && <p>Ember theme</p> } } })
    expect(dockNames()).toEqual(['Rides', 'About'])
  })

  it('has no theme row for a picker left out as an empty string, which draws nothing either', () => {
    const themeName = ''
    mount({ ...BASE, settings: { appearance: { theme: themeName && <p>Ember theme</p> } } })
    expect(dockNames()).toEqual(['Rides', 'About'])
  })

  it('comes before the app’s own sections', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true, sections: [{ id: 'units', title: 'Units', content: <p>km</p> }] } })
    act(() => desk.open('settings'))
    const headings = within(settingsWindow()).getAllByRole('heading', { level: 3 }).map(h => h.textContent)
    expect(headings).toEqual(['Appearance', 'Units'])
  })
})

describe('when a host sets the theme', () => {
  it('Appearance alone goes, and with it the gear and the menu item', () => {
    setColorScheme('dark')
    const { desk } = mount({ ...BASE, themeFromHost: true, settings: { appearance: { scheme: true, look: true } } })
    expect(dockNames()).toEqual(['Rides', 'About'])
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Garage' }))
    expect(screen.queryByRole('menuitem', { name: /^Settings…/ })).toBeNull()
    ctrlComma()
    expect(desk.getState().windows).toEqual([])
    // Nor is the remembered choice put over the host's.
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('the app’s own sections and its sounds stay; the scheme, the look and its theme go', () => {
    const fx = createFx({ storageKey: 'test.sounds' })
    const { desk } = mount({
      ...BASE,
      themeFromHost: true,
      settings: { appearance: { scheme: true, look: true, sounds: fx, theme: <p>Ember theme</p> }, sections: [{ id: 'units', title: 'Units', content: <p>km</p> }] },
    })
    act(() => desk.open('settings'))
    const settings = within(settingsWindow())
    expect(settings.getByRole('heading', { name: 'Units' })).toBeTruthy()
    expect(settings.getByRole('switch', { name: /Sounds/ })).toBeTruthy()
    expect(settings.queryByRole('radio', { name: 'Dark' })).toBeNull()
    expect(settings.queryByRole('radio', { name: 'GNOME' })).toBeNull()
    expect(settings.queryByText('Ember theme')).toBeNull()
  })

  it('finds it from the bridge, once the host sends a theme', () => {
    const handlers: ((theme: unknown) => void)[] = []
    ;(window as { desk?: unknown }).desk = { theme: null, onTheme: (handler: (theme: unknown) => void) => handlers.push(handler) }
    mount({ ...BASE, settings: { appearance: true } })
    expect(dockNames()).toEqual(['Rides', 'Settings', 'About'])
    act(() => handlers.forEach(handler => handler({ mode: 'dark', tokens: {} })))
    expect(dockNames()).toEqual(['Rides', 'About'])
  })

  // As the real bridge does: the host's mode on the root first, then the handlers.
  const bridge = (theme: { mode: string } | null) => {
    const handlers: ((theme: unknown) => void)[] = []
    const desk = {
      theme,
      onTheme: (handler: (theme: unknown) => void) => {
        handlers.push(handler)
        if (desk.theme) handler(desk.theme)
      },
    }
    ;(window as { desk?: unknown }).desk = desk
    return (next: { mode: string }) => {
      desk.theme = next
      document.documentElement.setAttribute('data-theme', next.mode)
      handlers.forEach(handler => handler(next))
    }
  }

  it('leaves the host’s theme on the page as Appearance hides', () => {
    setColorScheme('light')
    const send = bridge(null)
    mount({ ...BASE, settings: { appearance: true } })
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    act(() => send({ mode: 'dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('takes the remembered look away with the scheme, and the app’s own look stands', () => {
    setLookChoice('gnome')
    const send = bridge(null)
    mount({ ...BASE, settings: { appearance: { scheme: true, look: true } } }, 'mac')
    expect(document.documentElement.dataset.look).toBe('gnome')
    act(() => send({ mode: 'dark' }))
    expect(document.documentElement.dataset.look).toBe('mac')
  })

  it('never puts the remembered scheme over a theme the host sent before the desk mounted', () => {
    setColorScheme('light')
    bridge({ mode: 'dark' })
    document.documentElement.setAttribute('data-theme', 'dark')
    mount({ ...BASE, settings: { appearance: true } })
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(dockNames()).toEqual(['Rides', 'About'])
  })
})

describe('Appearance’s default scheme', () => {
  const DARK: DeskApp = { ...BASE, settings: { appearance: { scheme: true, defaultScheme: 'dark' } } }

  it('applies while nothing is chosen, and is shown as the choice', () => {
    const { desk } = mount(DARK)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(colorScheme()).toBe('dark')
    act(() => desk.open('settings'))
    expect((within(settingsWindow()).getByRole('radio', { name: 'Dark' }) as HTMLInputElement).checked).toBe(true)
  })

  it('gives way to a choice, the system’s too, and choosing the default forgets the choice', () => {
    const { desk } = mount(DARK)
    act(() => desk.open('settings'))
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Follow the system' }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem('desk.scheme')).toBe('system')
    fireEvent.click(within(settingsWindow()).getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('desk.scheme')).toBeNull()
  })

  it('is shown as the choice in the app’s own Settings window, whose rows need not repeat it', () => {
    render(
      <DeskProvider app={{ ...BASE, settings: { open: () => {}, appearance: { scheme: true, defaultScheme: 'dark' } } }}>
        <AppearanceSettings rows={{ scheme: true }} look="auto" />
      </DeskProvider>,
    )
    const dark = screen.getByRole('radio', { name: 'Dark' }) as HTMLInputElement
    expect(dark.checked).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }))
    fireEvent.click(dark)
    expect(dark.checked).toBe(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('stands down when the desk goes: the system’s is the default again', () => {
    mount(DARK)
    expect(colorScheme()).toBe('dark')
    cleanup()
    expect(colorScheme()).toBe('system')
  })

  it('reaches the head script, which applies it before the app loads, and a remembered choice over it', () => {
    const root = document.documentElement
    new Function(colorSchemeScript('dark'))()
    expect(root.getAttribute('data-theme')).toBe('dark')
    localStorage.setItem('desk.scheme', 'system')
    new Function(colorSchemeScript('dark'))()
    expect(root.hasAttribute('data-theme')).toBe(false)
    localStorage.setItem('desk.scheme', 'light')
    new Function(colorSchemeScript('dark'))()
    expect(root.getAttribute('data-theme')).toBe('light')
    localStorage.clear()
    new Function(COLOR_SCHEME_SCRIPT)()
    expect(root.hasAttribute('data-theme')).toBe(false)
  })
})

describe('Text size', () => {
  const scale = () => document.documentElement.style.getPropertyValue('--desk-text-scale')
  const sizes = () => within(settingsWindow()).getByRole('radiogroup', { name: 'Text size' })
  const size = (name: string) => within(sizes()).getByRole('radio', { name })
  afterEach(() => document.documentElement.style.removeProperty('--desk-text-scale'))

  it('is offered with Appearance’s other rows as its five sizes, and the desk follows a press at once', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    act(() => desk.open('settings'))
    expect(within(sizes()).getAllByRole('radio').map(r => r.textContent)).toEqual(['90%', '100%', '110%', '125%', '150%'])
    expect(size('100%').getAttribute('aria-checked')).toBe('true')
    // Labelled on screen as a field is, the label hidden from a screen reader, which hears the group's own name.
    const label = sizes().previousElementSibling
    expect([label?.textContent, label?.getAttribute('aria-hidden'), label?.parentElement?.className]).toEqual(['Text size', 'true', 'desk-field'])
    fireEvent.click(size('150%'))
    expect(size('150%').getAttribute('aria-checked')).toBe('true')
    expect(scale()).toBe('1.5')
    expect(localStorage.getItem('desk.textScale')).toBe('1.5')
    fireEvent.click(size('100%'))
    expect(scale()).toBe('')
    expect(localStorage.getItem('desk.textScale')).toBeNull()
  })

  it('follows the arrow keys, and ⌘= ⌘- ⌘0 pressed while it is open', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    act(() => desk.open('settings'))
    // One tab stop: the selection.
    expect(within(sizes()).getAllByRole('radio').map(r => r.tabIndex)).toEqual([-1, 0, -1, -1, -1])
    fireEvent.keyDown(size('100%'), { key: 'ArrowRight' })
    expect(size('110%').getAttribute('aria-checked')).toBe('true')
    expect(scale()).toBe('1.1')
    fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })
    expect(size('125%').getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(document.body, { key: '0', ctrlKey: true })
    expect(size('100%').getAttribute('aria-checked')).toBe('true')
  })

  it('is no slider, which the page widening under the pointer held back (desk#306)', () => {
    const { desk } = mount({ ...BASE, settings: { appearance: true } })
    act(() => desk.open('settings'))
    expect(within(settingsWindow()).queryByRole('slider', { name: 'Text size' })).toBeNull()
  })

  it('can be left out, or offered alone', () => {
    const { desk, update } = mount({ ...BASE, settings: { appearance: { scheme: true, textSize: false } } })
    act(() => desk.open('settings'))
    expect(within(settingsWindow()).queryByRole('radiogroup', { name: 'Text size' })).toBeNull()
    update({ ...BASE, settings: { appearance: { textSize: true } } })
    expect(sizes()).toBeTruthy()
  })

  it('applies a remembered size as the desk mounts', () => {
    localStorage.setItem('desk.textScale', '1.25')
    mount(BASE)
    expect(scale()).toBe('1.25')
  })

  it('steps with ⌘= ⌘- ⌘0 (Ctrl here), in place of the browser’s zoom', () => {
    mount(BASE)
    const press = (key: string) => fireEvent.keyDown(document.body, { key, ctrlKey: true })
    expect(press('=')).toBe(false)
    expect(scale()).toBe('1.1')
    expect(localStorage.getItem('desk.textScale')).toBe('1.1')
    press('=')
    press('=')
    press('=')
    expect(scale()).toBe('1.5')
    press('-')
    expect(scale()).toBe('1.25')
    press('0')
    expect(scale()).toBe('')
    // Without the modifier, or with Alt, the keys are the page's.
    fireEvent.keyDown(document.body, { key: '=' })
    fireEvent.keyDown(document.body, { key: '=', ctrlKey: true, altKey: true })
    expect(scale()).toBe('')
  })

  it('leaves ⌘= ⌘- ⌘0 to the browser’s zoom with textSizeKeys={false}, writing nothing, and still shows the person’s size', () => {
    localStorage.setItem('desk.textScale', '1.25')
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const view = (keys: boolean) => <DeskProvider desk={desk} app={{ ...BASE, settings: { appearance: true } }} {...(keys ? {} : { textSizeKeys: false })}>{null}</DeskProvider>
    const { rerender } = render(view(false))
    expect(scale()).toBe('1.25')
    for (const key of ['=', '-', '0', '+'])
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
        const press = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifier })
        document.body.dispatchEvent(press)
        expect(press.defaultPrevented, `${key} ${Object.keys(modifier)[0]}`).toBe(false)
      }
    expect(localStorage.getItem('desk.textScale')).toBe('1.25')
    expect(scale()).toBe('1.25')
    // Read on every render: turned back on, the keys step the size again.
    rerender(view(true))
    expect(fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })).toBe(false)
    expect(localStorage.getItem('desk.textScale')).toBe('1.5')
    rerender(view(false))
    expect(fireEvent.keyDown(document.body, { key: '-', ctrlKey: true })).toBe(true)
    expect(localStorage.getItem('desk.textScale')).toBe('1.5')
  })

  it('passes textSizeKeys on from DeskShell', () => {
    localStorage.setItem('desk.textScale', '1.25')
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const view = (keys?: boolean) => <DeskShell desk={desk} host={null} {...(keys === undefined ? {} : { textSizeKeys: keys })}>{null}</DeskShell>
    const { rerender } = render(view(false))
    expect(scale()).toBe('1.25')
    expect(fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })).toBe(true)
    expect(localStorage.getItem('desk.textScale')).toBe('1.25')
    rerender(view())
    expect(fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })).toBe(false)
    expect(localStorage.getItem('desk.textScale')).toBe('1.5')
  })

  it('is the host’s when a host sets the theme: no choice, no keys, and the remembered size is not put on', () => {
    localStorage.setItem('desk.textScale', '1.5')
    const { desk } = mount({ ...BASE, themeFromHost: true, settings: { appearance: true, sections: [{ id: 'units', title: 'Units', content: <p>km</p> }] } })
    expect(scale()).toBe('')
    fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })
    expect(scale()).toBe('')
    act(() => desk.open('settings'))
    expect(within(settingsWindow()).queryByRole('radiogroup', { name: 'Text size' })).toBeNull()
  })
})

describe('Text size, further', () => {
  const scale = () => document.documentElement.style.getPropertyValue('--desk-text-scale')
  afterEach(() => document.documentElement.style.removeProperty('--desk-text-scale'))

  it('leaves an app’s own ⌘= ⌘- ⌘0 menu shortcuts to the app', () => {
    const zoomed: string[] = []
    function Canvas() {
      useCommand('canvas.zoomIn', () => void zoomed.push('in'))
      return null
    }
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    render(
      <DeskProvider desk={desk} app={{ ...BASE, settings: { appearance: true } }}>
        <MenuBar menus={[{ id: 'view', label: 'View', items: [menuCommand('Zoom In', 'canvas.zoomIn', { shortcut: 'mod+=' })] }]} />
        <Canvas />
      </DeskProvider>,
    )
    fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })
    expect(zoomed).toEqual(['in'])
    expect(scale()).toBe('')
    fireEvent.keyDown(document.body, { key: '-', ctrlKey: true })
    expect(scale()).toBe('0.9')
  })

  it('takes ⌘ on an Apple device, and leaves Ctrl there alone', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    mount({ ...BASE, settings: { appearance: true } })
    fireEvent.keyDown(document.body, { key: '=', ctrlKey: true })
    expect(scale()).toBe('')
    fireEvent.keyDown(document.body, { key: '=', metaKey: true })
    expect(scale()).toBe('1.1')
    fireEvent.keyDown(document.body, { key: '=', metaKey: true, ctrlKey: true })
    expect(scale()).toBe('1.1')
  })

  it('goes as a host takes over and comes back as it lets go, one desk-themechange each, StrictMode too', () => {
    localStorage.setItem('desk.textScale', '1.25')
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const view = (app: DeskApp) => <StrictMode><DeskProvider desk={desk} app={app} host={null}>{null}</DeskProvider></StrictMode>
    const { rerender, unmount } = render(view(BASE))
    expect(scale()).toBe('1.25')
    const events: unknown[] = []
    const record = () => void events.push(1)
    document.addEventListener(THEME_CHANGE, record)
    rerender(view({ ...BASE, themeFromHost: true }))
    expect(scale()).toBe('')
    rerender(view({ ...BASE, themeFromHost: false }))
    expect(scale()).toBe('1.25')
    act(() => setTextScale(1.5))
    expect(scale()).toBe('1.5')
    unmount()
    expect(scale()).toBe('')
    document.removeEventListener(THEME_CHANGE, record)
    expect(events).toHaveLength(4)
  })

  it('leaves the host’s size on the page as the host takes over', () => {
    localStorage.setItem('desk.textScale', '1.5')
    const handlers: ((theme: unknown) => void)[] = []
    const bridge = { theme: null as unknown, onTheme: (handler: (theme: unknown) => void) => void handlers.push(handler) }
    ;(window as { desk?: unknown }).desk = bridge
    mount(BASE)
    expect(scale()).toBe('1.5')
    // As the real bridge does: the host's basics on the root first, then the handlers.
    act(() => {
      bridge.theme = { mode: 'dark', tokens: { '--desk-text-scale': '1.1' } }
      document.documentElement.style.setProperty('--desk-text-scale', '1.1')
      handlers.forEach(handler => handler(bridge.theme))
    })
    expect(scale()).toBe('1.1')
    cleanup()
    expect(scale()).toBe('1.1')
  })
})

describe('The scroll bar’s room (desk#497)', () => {
  const token = () => document.documentElement.style.getPropertyValue('--desk-scroll-bar')

  it('stays on the root while another DeskProvider on the page still holds it, StrictMode too', () => {
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const view = () => <StrictMode><DeskProvider desk={desk} app={BASE} host={null}>{null}</DeskProvider></StrictMode>
    const outer = render(view())
    const inner = render(view())
    expect(token()).toBe('0px')
    inner.unmount()
    expect(token(), 'the first provider still holds it').toBe('0px')
    outer.unmount()
    expect(token()).toBe('')
  })
})
