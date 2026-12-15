// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from '../stylesheet.js'
import { COLOR_SCHEME_KEY, COLOR_SCHEME_SCRIPT, createDesk, focusedId, LOOK_KEY, perform, syncWithLocation } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import {
  aboutText,
  appWindowTitle,
  Desktop,
  DeskProvider,
  Dock,
  dockAbout,
  dockItem,
  dockSeparator,
  dockSettings,
  dockStack,
  MenuBar,
  menuAction,
  openAbout,
  openSettings,
  PANEL_LIMITS,
  setColorScheme,
  SettingsCommand,
  SIDEBAR_LIMITS,
  useDocumentTitle,
  useOpenSettings,
  useWindowMenus,
} from '../../src/react/index.js'
import type { AboutSection, DeskApp, DockEntry, HostMenu, Menu, MenuHost, SettingsSection } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const UNITS: SettingsSection = { id: 'units', title: 'Units', content: <p>Kilometres</p> }
const REMINDERS: SettingsSection = { id: 'reminders', title: 'Reminders', content: <p>Warn me</p> }

const GARAGE: DeskApp = {
  name: 'Garage',
  icon: <svg data-testid="garage-icon" />,
  version: '2.1.0',
  description: 'Rides, bikes and what they need next.',
  links: [
    { label: 'Website', url: 'https://example.com' },
    { label: 'Report an Issue', url: 'https://example.com/issues' },
  ],
}

/** Garage as a Windows app has it: About at the end of Help. */
const WINDOWS: DeskApp = { ...GARAGE, aboutIn: 'help' }

const ENTRIES: DockEntry[] = [
  dockItem({ id: 'rides', label: 'Rides', icon: <i /> }),
  dockSeparator('system'),
  dockItem({ id: 'memory', label: 'Memory', icon: <i /> }),
]

const MENUS: Menu[] = [
  { id: 'garage', label: 'Garage', emphasis: true, items: [menuAction('Reload', () => {})] },
  { id: 'window', label: 'Window', items: [] },
]

interface Mount {
  readonly app?: DeskApp
  readonly entries?: readonly DockEntry[]
  readonly menus?: readonly Menu[]
  readonly host?: MenuHost
  readonly render?: (id: string) => React.ReactNode
}

function tree(desk: Desk, { app, entries = ENTRIES, menus = MENUS, host, render: renderWindow = id => <p>{id} window</p> }: Mount) {
  return (
    <DeskProvider desk={desk} {...(app ? { app } : {})}>
      <MenuBar menus={menus} {...(host ? { host } : {})} />
      <Desktop layout="desktop" title={id => `${id} title`} renderWindow={renderWindow} />
      <Dock entries={entries} />
    </DeskProvider>
  )
}

function mount(options: Mount = {}) {
  const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
  const { rerender } = render(tree(desk, options))
  return { desk, update: (next: Mount) => rerender(tree(desk, next)) }
}

const dockNames = () => within(screen.getByRole('toolbar', { name: 'Dock' })).getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent)
const dockButton = (name: RegExp) => within(screen.getByRole('toolbar', { name: 'Dock' })).getByRole('button', { name })
const separators = () => screen.getByRole('toolbar', { name: 'Dock' }).querySelectorAll('[role="separator"]').length
const openMenu = (name: string) => fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name }))
const menuLabels = () => [...screen.getByRole('menu').querySelectorAll('[role="menuitem"], [role="separator"]')].map(e => (e.getAttribute('role') === 'separator' ? '—' : (e.querySelector('.desk-menu-label')?.textContent ?? e.textContent)))
const windowOf = (id: string) => document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)
const ctrlComma = () => fireEvent.keyDown(document.body, { key: ',', ctrlKey: true })

describe('an app that declares nothing', () => {
  it('keeps its dock and menus as it gave them, and ⌘, does nothing', () => {
    const { desk } = mount()
    expect(dockNames()).toEqual(['Rides', 'Memory'])
    expect(within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Garage', 'Window'])
    openMenu('Garage')
    expect(menuLabels()).toEqual(['Reload'])
    expect(perform(desk, SettingsCommand)).toBe(false)
  })

  it('drops a Settings marker, having nothing to put there', () => {
    mount({ entries: [...ENTRIES, dockSettings()] })
    expect(dockNames()).toEqual(['Rides', 'Memory'])
  })
})

describe('About', () => {
  it('is the last dock item, in the system group, and the first item of the app menu', () => {
    mount({ app: GARAGE })
    expect(dockNames()).toEqual(['Rides', 'Memory', 'About'])
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage', '—', 'Reload'])
  })

  it('starts a system group of its own when the app has none', () => {
    mount({ app: GARAGE, entries: [dockItem({ id: 'rides', label: 'Rides', icon: <i /> })] })
    expect(dockNames()).toEqual(['Rides', 'About'])
    expect(separators()).toBe(1)
  })

  it('ends the system group, not the dock, when other entries follow it', () => {
    mount({ app: GARAGE, entries: [...ENTRIES, dockSeparator('kept'), dockItem({ id: 'notes', label: 'Notes', icon: <i /> })] })
    expect(dockNames()).toEqual(['Rides', 'Memory', 'About', 'Notes'])
  })

  it('gives an app without an app menu one, named for it, in front', () => {
    mount({ app: GARAGE, menus: [{ id: 'window', label: 'Window', items: [] }] })
    const titles = within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)
    expect(titles).toEqual(['Garage', 'Window'])
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage'])
  })

  it('puts About in the app menu alone on a Mac or Linux, and at the end of Help alone on Windows', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get')
    const menus = [{ id: 'garage', label: 'Garage', emphasis: true, items: [menuAction('Export', () => {})] }]
    for (const [name, app, help] of [['MacIntel', ['About Garage', '—', 'Export'], null], ['Linux x86_64', ['About Garage', '—', 'Export'], null], ['Win32', ['Export'], ['About Garage']]] as const) {
      platform.mockReturnValue(name)
      mount({ app: GARAGE, menus })
      openMenu('Garage')
      expect(menuLabels(), name).toEqual(app)
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      if (help) {
        openMenu('Help')
        expect(menuLabels(), name).toEqual(help)
      } else expect(within(screen.getByRole('menubar')).queryByRole('menuitem', { name: 'Help' }), name).toBeNull()
      cleanup()
    }
    platform.mockRestore()
  })

  it('keeps About in the app menu alone on Windows with aboutIn app', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    mount({ app: { ...GARAGE, aboutIn: 'app' }, menus: [] })
    expect(within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Garage'])
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage'])
    platform.mockRestore()
  })

  it('puts About in both with aboutIn both, and on Windows makes no empty app menu for an app with no settings', () => {
    mount({ app: { ...GARAGE, aboutIn: 'both' }, menus: [] })
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage'])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    openMenu('Help')
    expect(menuLabels()).toEqual(['About Garage'])
    cleanup()
    mount({ app: WINDOWS, menus: [] })
    expect(within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Help'])
    cleanup()
    mount({ app: { ...WINDOWS, settings: { sections: [UNITS] } }, menus: [] })
    openMenu('Garage')
    expect(menuLabels()).toEqual(['Settings…'])
  })

  it('ends the Help menu, after a separator, where Windows apps keep it', () => {
    const { desk } = mount({ app: WINDOWS, menus: [{ id: 'help', label: 'Help', items: [{ type: 'action', label: 'Shortcuts', onSelect: () => {} }] }] })
    const titles = within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)
    expect(titles).toEqual(['Help'])
    openMenu('Help')
    expect(menuLabels()).toEqual(['Shortcuts', '—', 'About Garage'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'About Garage' }))
    expect(focusedId(desk.getState())).toBe('about')
  })

  it('gives an app without a Help menu one, last, holding About', () => {
    mount({ app: WINDOWS, menus: [{ id: 'window', label: 'Window', items: [] }] })
    openMenu('Help')
    expect(menuLabels()).toEqual(['About Garage'])
  })

  it('adds no second separator to a Help menu that ends in one, and none to an empty one', () => {
    const { update } = mount({ app: WINDOWS, menus: [{ id: 'help', label: 'Help', items: [menuAction('Shortcuts', () => {}), { type: 'separator' }] }] })
    openMenu('Help')
    expect(menuLabels()).toEqual(['Shortcuts', '—', 'About Garage'])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    update({ app: WINDOWS, menus: [{ id: 'help', label: 'Help', items: [] }] })
    expect(within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Help'])
    openMenu('Help')
    expect(menuLabels()).toEqual(['About Garage'])
  })

  it("keeps the Help it adds last, after the front window's menus", () => {
    function Notes() {
      useWindowMenus(useMemo(() => [{ id: 'notes/format', label: 'Format', items: [] }], []))
      return null
    }
    const { desk } = mount({ app: WINDOWS, menus: [{ id: 'garage', label: 'Garage', emphasis: true, items: [] }], render: () => <Notes /> })
    act(() => desk.open('notes'))
    expect(within(screen.getByRole('menubar')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Garage', 'Format', 'Help'])
  })

  it('reads a Help menu given as a function when it opens, with About at the end', () => {
    let extra = 'Shortcuts'
    mount({ app: WINDOWS, menus: [{ id: 'help', label: 'Help', items: () => [{ type: 'action', label: extra, onSelect: () => {} }] }] })
    extra = 'Guide'
    openMenu('Help')
    expect(menuLabels()).toEqual(['Guide', '—', 'About Garage'])
  })

  it('opens as a panel of one size, with the name, icon, version and links', () => {
    const { desk } = mount({ app: GARAGE })
    fireEvent.click(dockButton(/^About/))
    expect(focusedId(desk.getState())).toBe('about')
    const about = windowOf('about')!
    expect(about.style.maxWidth).toBe(`${PANEL_LIMITS.maxWidth}px`)
    expect(within(about).getByRole('heading', { name: 'About' })).toBeTruthy()
    expect(within(about).getByRole('heading', { name: 'Garage' })).toBeTruthy()
    expect(within(about).getByText('Version 2.1.0')).toBeTruthy()
    expect(within(about).getByTestId('garage-icon')).toBeTruthy()
    const link = within(about).getByRole('link', { name: 'Report an Issue' })
    expect(link.getAttribute('href')).toBe('https://example.com/issues')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('shows the description under the name and the small print at its foot', () => {
    const { desk } = mount({ app: { ...GARAGE, legal: '© 2026 Garage. MIT licence.' } })
    act(() => desk.open('about'))
    const about = within(windowOf('about')!)
    expect(about.getByText('Rides, bikes and what they need next.')).toBeTruthy()
    expect(about.getByText('© 2026 Garage. MIT licence.')).toBeTruthy()
  })

  it('without facts, has no Copy', () => {
    const { desk } = mount({ app: GARAGE })
    act(() => desk.open('about'))
    expect(within(windowOf('about')!).queryByRole('button', { name: 'Copy' })).toBeNull()
  })

  it('with facts, lists them and copies all but those marked not to be copied', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const facts = (): readonly AboutSection[] => [
      { facts: [{ name: 'Engine', value: 'Vulkan', note: 'The faster one' }] },
      { title: 'This machine', facts: [{ name: 'System', value: 'Linux 7.3' }, { name: 'Home', value: '/home/someone', copy: false }] },
    ]
    const { desk } = mount({ app: { ...GARAGE, facts } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByText('The faster one')).toBeTruthy()
    expect(within(about).getByText('/home/someone')).toBeTruthy()
    expect(within(about).getByRole('heading', { name: 'This machine' })).toBeTruthy()
    await act(async () => fireEvent.click(within(about).getByRole('button', { name: 'Copy' })))
    expect(writeText).toHaveBeenCalledWith('Garage 2.1.0\n\nEngine: Vulkan\n\nThis machine\nSystem: Linux 7.3')
    expect(within(about).getByRole('status').textContent).toBe('Copied, for a bug report')
  })

  it('without a clipboard, selects what Copy would copy, leaving out what is not to be copied', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true })
    const facts = (): readonly AboutSection[] => [{ facts: [{ name: 'System', value: 'Linux 7.3' }, { name: 'Home', value: '/home/someone', copy: false }] }]
    const { desk } = mount({ app: { ...GARAGE, facts } })
    act(() => desk.open('about'))
    await act(async () => fireEvent.click(within(windowOf('about')!).getByRole('button', { name: 'Copy' })))
    expect(window.getSelection()?.toString()).toBe('Garage 2.1.0\n\nSystem: Linux 7.3')
    Reflect.deleteProperty(document, 'execCommand')
  })

  it('says the facts are still being read, with nothing to copy yet, then shows them as they come', () => {
    let ready = false
    const { desk, update } = mount({ app: { ...GARAGE, facts: () => (ready ? [{ facts: [{ name: 'Java', value: '25' }] }] : null) } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByText('Reading what is running')).toBeTruthy()
    expect(within(about).queryByRole('button', { name: 'Copy' })).toBeNull()
    ready = true
    update({ app: { ...GARAGE, facts: () => [{ facts: [{ name: 'Java', value: '25' }] }] } })
    expect(within(about).getByText('25')).toBeTruthy()
    expect(within(about).getByRole('button', { name: 'Copy' })).toBeTruthy()
  })

  it('takes facts from a hook, so they can follow state', () => {
    function useFacts(): readonly AboutSection[] {
      const [count] = useState(3)
      return [{ facts: [{ name: 'Models', value: String(count) }] }]
    }
    const { desk } = mount({ app: { ...GARAGE, facts: useFacts } })
    act(() => desk.open('about'))
    expect(within(windowOf('about')!).getByText('3')).toBeTruthy()
  })

  it('takes facts added or taken away while it is open, though they are a hook', () => {
    function useFacts(): readonly AboutSection[] {
      const [count] = useState(3)
      return [{ facts: [{ name: 'Models', value: String(count) }] }]
    }
    const { desk, update } = mount({ app: GARAGE })
    act(() => desk.open('about'))
    update({ app: { ...GARAGE, facts: useFacts } })
    expect(within(windowOf('about')!).getByText('3')).toBeTruthy()
    update({ app: GARAGE })
    expect(within(windowOf('about')!).queryByText('3')).toBeNull()
    expect(within(windowOf('about')!).getByRole('heading', { name: 'Garage' })).toBeTruthy()
  })

  it('shows facts, and sections, that share a name each once, as they change', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    let current: readonly AboutSection[] = [
      { title: 'GPU', facts: [{ name: 'Device', value: 'Radeon' }, { name: 'Device', value: 'Arc' }] },
      { title: 'GPU', facts: [{ name: 'Device', value: 'Iris' }] },
    ]
    const app = (): DeskApp => ({ ...GARAGE, facts: () => current })
    const { desk, update } = mount({ app: app() })
    act(() => desk.open('about'))
    const values = () => [...windowOf('about')!.querySelectorAll('.desk-about-facts dd')].map(dd => dd.textContent)
    expect(values()).toEqual(['Radeon', 'Arc', 'Iris'])
    current = [{ title: 'GPU', facts: [{ name: 'Device', value: 'Arc' }] }, { title: 'GPU', facts: [{ name: 'Device', value: 'Iris' }, { name: 'Device', value: 'Radeon' }] }]
    update({ app: app() })
    expect(values()).toEqual(['Arc', 'Iris', 'Radeon'])
    expect(errors.mock.calls.filter(call => String(call[0]).includes('same key'))).toEqual([])
  })

  it('as text: the name and version, then each section, leaving out what is not to be copied', () => {
    expect(aboutText({ name: 'Garage' }, [])).toBe('Garage')
    expect(aboutText(GARAGE, [{ title: 'Private', facts: [{ name: 'Account', value: 'me', copy: false }] }])).toBe('Garage 2.1.0')
  })

  it('names itself in the browser tab', () => {
    function Title() {
      useDocumentTitle(id => `${id} title`, { app: 'Garage' })
      return null
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk} app={GARAGE}>
        <Title />
      </DeskProvider>,
    )
    act(() => desk.open('about'))
    expect(document.title).toBe('About — Garage')
    expect(appWindowTitle(GARAGE, 'about')).toBe('About')
    expect(appWindowTitle(null, 'about')).toBeNull()
  })
})

describe('Settings', () => {
  it('without settings: no gear, no menu item and no ⌘,', () => {
    const { desk } = mount({ app: GARAGE })
    expect(dockNames()).not.toContain('Settings')
    openMenu('Garage')
    expect(menuLabels()).not.toContain('Settings…')
    ctrlComma()
    expect(desk.getState().windows).toEqual([])
  })

  it('without settings, leaves a window of the app’s own named settings to the app', () => {
    const { desk } = mount({ app: GARAGE, render: id => <p>{id} drawn by the app</p> })
    act(() => desk.open('settings'))
    expect(within(windowOf('settings')!).getByText('settings drawn by the app')).toBeTruthy()
    expect(within(windowOf('settings')!).getByRole('heading', { name: 'settings title' })).toBeTruthy()
  })

  it('with an empty list of sections: none of it either', () => {
    mount({ app: { ...GARAGE, settings: { sections: [] } } })
    expect(dockNames()).toEqual(['Rides', 'Memory', 'About'])
  })

  it('with sections: a gear just before About, and Settings… after About in the app menu', () => {
    mount({ app: { ...GARAGE, settings: { sections: [UNITS] } } })
    expect(dockNames()).toEqual(['Rides', 'Memory', 'Settings', 'About'])
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage', '—', 'Settings…', '—', 'Reload'])
  })

  it('opens from the gear, the menu and Ctrl+, as one panel with the sections on one page', () => {
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS, REMINDERS] } } })
    ctrlComma()
    expect(focusedId(desk.getState())).toBe('settings')
    const settings = windowOf('settings')!
    expect(settings.style.maxWidth).toBe(`${PANEL_LIMITS.maxWidth}px`)
    expect(within(settings).getByRole('heading', { name: 'Units' })).toBeTruthy()
    expect(within(settings).getByRole('heading', { name: 'Reminders' })).toBeTruthy()

    act(() => desk.open('rides'))
    openMenu('Garage')
    fireEvent.click(screen.getByRole('menuitem', { name: /^Settings…/ }))
    expect(focusedId(desk.getState())).toBe('settings')

    act(() => desk.open('rides'))
    fireEvent.click(dockButton(/^Settings/))
    expect(focusedId(desk.getState())).toBe('settings')
    expect(desk.getState().windows.filter(w => w.id === 'settings')).toHaveLength(1)
  })

  it('keeps an app menu that is read on opening read on opening, and adds no second separator', () => {
    let label = 'Reload'
    const menus: Menu[] = [{ id: 'garage', label: 'Garage', emphasis: true, items: () => [{ type: 'separator' }, menuAction(label, () => {})] }]
    mount({ app: { ...GARAGE, settings: { sections: [UNITS] } }, menus })
    label = 'Reload now'
    openMenu('Garage')
    expect(menuLabels()).toEqual(['About Garage', '—', 'Settings…', '—', 'Reload now'])
  })

  it('on one page, scrolls a section a link asks for into view', () => {
    const scrolled: string[] = []
    // jsdom has no scrolling: this records what would be scrolled to.
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: function (this: HTMLElement) {
        scrolled.push(this.dataset.settingsSection ?? '')
      },
    })
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS, REMINDERS] } } })
    act(() => desk.open('settings', { route: 'reminders' }))
    expect(scrolled).toEqual(['reminders'])
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })

  it('with a MenuBar, opens once for one press of Ctrl+,: the menu item shows the shortcut and Desk binds it', () => {
    const own = vi.fn()
    mount({ app: { ...GARAGE, settings: { open: own } } })
    ctrlComma()
    expect(own).toHaveBeenCalledTimes(1)
    openMenu('Garage')
    expect(screen.getByRole('menuitem', { name: /^Settings…/ }).textContent).toContain('Ctrl+,')
  })

  it('without a MenuBar, still opens on Ctrl+,', () => {
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    render(
      <DeskProvider desk={desk} app={{ ...GARAGE, settings: { sections: [UNITS] } }}>
        <Desktop layout="desktop" title={id => `${id} title`} renderWindow={id => <p>{id} window</p>} />
      </DeskProvider>,
    )
    ctrlComma()
    expect(focusedId(desk.getState())).toBe('settings')
  })

  it('brings an open panel forward where it is, rather than filling it again', () => {
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS] } } })
    ctrlComma()
    act(() => desk.float('settings', { x: 10, y: 10, width: 400, height: 300 }))
    act(() => desk.open('rides'))
    ctrlComma()
    expect(focusedId(desk.getState())).toBe('settings')
    expect(desk.getState().windows.find(w => w.id === 'settings')?.mode).toBe('floating')
  })

  it('takes the size the Desktop gives About and Settings, where it gives one, over the panel’s', () => {
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const app: DeskApp = { ...GARAGE, settings: { sections: [UNITS] } }
    render(
      <DeskProvider desk={desk} app={app}>
        <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} limits={id => (id === 'settings' ? { maxWidth: 700 } : null)} />
      </DeskProvider>,
    )
    act(() => desk.open('settings', { mode: 'filled' }))
    act(() => desk.open('about', { mode: 'filled' }))
    expect(windowOf('settings')!.style.maxWidth).toBe('700px')
    expect(windowOf('about')!.style.maxWidth).toBe(`${PANEL_LIMITS.maxWidth}px`)
  })

  it('puts the gear where the app places it among its system items', () => {
    mount({
      app: { ...GARAGE, settings: { sections: [UNITS] } },
      entries: [dockSeparator('system'), dockSettings(), dockItem({ id: 'memory', label: 'Memory', icon: <i /> })],
    })
    expect(dockNames()).toEqual(['Settings', 'Memory', 'About'])
  })

  it('carries a badge on the gear', () => {
    mount({ app: { ...GARAGE, settings: { sections: [UNITS], badge: 2 } } })
    expect(dockButton(/^Settings/).textContent).toContain('2')
  })

  it('in the sidebar layout: a list of sections in groups, a bigger window, and a link to one section', () => {
    const plugin: SettingsSection = { id: 'maps', title: 'Maps', group: 'Plugins', content: <p>Map tiles</p> }
    const app: DeskApp = { ...GARAGE, settings: { layout: 'sidebar', sections: [UNITS, plugin, REMINDERS] } }
    const { desk } = mount({ app })
    act(() => desk.open('settings', { route: 'maps' }))
    const settings = windowOf('settings')!
    expect(settings.style.minWidth).toBe(`min(${SIDEBAR_LIMITS.minWidth}px, 100%)`)
    const list = within(settings).getByRole('navigation', { name: 'Settings' })
    expect(within(list).getByText('Plugins')).toBeTruthy()
    expect(within(settings).getByText('Map tiles')).toBeTruthy()
    expect(within(settings).queryByText('Kilometres')).toBeNull()
    fireEvent.click(within(list).getByRole('button', { name: 'Reminders' }))
    expect(within(settings).getByText('Warn me')).toBeTruthy()
    expect(desk.getState().routes?.settings).toBe('reminders')
  })

  it('in the sidebar layout, lists a section with its icon and its badge', () => {
    const plugin: SettingsSection = { id: 'maps', title: 'Maps', group: 'Plugins', icon: <svg data-testid="maps-icon" />, badge: 2, content: <p>Map tiles</p> }
    const { desk } = mount({ app: { ...GARAGE, settings: { layout: 'sidebar', sections: [UNITS, plugin] } } })
    act(() => desk.open('settings'))
    const list = within(within(windowOf('settings')!).getByRole('navigation', { name: 'Settings' }))
    const row = list.getByRole('button', { name: /Maps/ })
    expect(within(row).getByTestId('maps-icon')).toBeTruthy()
    expect(row.textContent).toContain('2')
  })

  it('in the sidebar layout, opens on the first section as listed, also for a link to one that has gone', () => {
    const plugin: SettingsSection = { id: 'maps', title: 'Maps', group: 'Plugins', content: <p>Map tiles</p> }
    const { desk } = mount({ app: { ...GARAGE, settings: { layout: 'sidebar', sections: [plugin, UNITS] } } })
    act(() => desk.open('settings'))
    const settings = windowOf('settings')!
    const listed = within(within(settings).getByRole('navigation', { name: 'Settings' })).getAllByRole('button').map(b => b.textContent)
    expect(listed[0]).toBe('Units')
    expect(within(settings).getByText('Kilometres')).toBeTruthy()
    act(() => desk.open('settings', { route: 'gone' }))
    expect(within(settings).getByText('Kilometres')).toBeTruthy()
  })

  it('opens on the section the Settings command names, and moves an open panel to another', () => {
    const plugin: SettingsSection = { id: 'maps', title: 'Maps', group: 'Plugins', content: <p>Map tiles</p> }
    const { desk } = mount({ app: { ...GARAGE, settings: { layout: 'sidebar', sections: [UNITS, plugin, REMINDERS] } } })
    act(() => {
      perform(desk, SettingsCommand, 'maps')
    })
    expect(within(windowOf('settings')!).getByText('Map tiles')).toBeTruthy()
    act(() => desk.float('settings', { x: 10, y: 10, width: 700, height: 500 }))
    act(() => {
      perform(desk, SettingsCommand, 'reminders')
    })
    expect(within(windowOf('settings')!).getByText('Warn me')).toBeTruthy()
    expect(desk.getState().routes?.settings).toBe('reminders')
    expect(desk.getState().windows.find(w => w.id === 'settings')?.mode).toBe('floating')
  })

  it('takes sections added while it runs, such as a group that grows with plugins', () => {
    const app: DeskApp = { ...GARAGE, settings: { layout: 'sidebar', sections: [UNITS] } }
    const { desk, update } = mount({ app })
    act(() => desk.open('settings'))
    const added: SettingsSection = { id: 'weather', title: 'Weather', group: 'Plugins', content: <p>Weather key</p> }
    update({ app: { ...app, settings: { layout: 'sidebar', sections: [UNITS, added] } } })
    act(() => desk.open('settings', { route: 'weather' }))
    expect(within(windowOf('settings')!).getByText('Weather key')).toBeTruthy()
  })

  it('opens through the app when its Settings window is its own, and leaves that window to the app', () => {
    const own = vi.fn((route?: string) => route)
    const { desk } = mount({
      app: { ...GARAGE, settings: { open: own } },
      render: id => <p>{id} drawn by the app</p>,
    })
    expect(dockNames()).toContain('Settings')
    ctrlComma()
    expect(own).toHaveBeenCalledWith(undefined)
    fireEvent.click(dockButton(/^Settings/))
    expect(own).toHaveBeenCalledTimes(2)
    act(() => {
      perform(desk, SettingsCommand, 'plugins')
    })
    expect(own).toHaveBeenLastCalledWith('plugins')
    act(() => desk.open('settings'))
    expect(within(windowOf('settings')!).getByText('settings drawn by the app')).toBeTruthy()
    expect(within(windowOf('settings')!).getByRole('heading', { name: 'settings title' })).toBeTruthy()
  })
})

describe('in a native menu bar', () => {
  function fakeHost() {
    const published: (readonly HostMenu[])[] = []
    let listener: ((id: string) => void) | null = null
    const host: MenuHost = {
      publish: menus => published.push(menus),
      onSelect: l => {
        listener = l
        return () => (listener = null)
      },
    }
    const items = () => (published.at(-1) ?? []).flatMap(m => m.items)
    const pick = (label: string) => act(() => listener?.(items().find(i => i.label === label)!.id!))
    return { host, items, pick }
  }

  it('publishes Settings… and About once, with ⌘, for the host to own, and runs them when chosen', async () => {
    const { host, items, pick } = fakeHost()
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS] } }, host })
    await act(async () => {})
    expect(items().filter(i => i.label === 'About Garage')).toHaveLength(1)
    const settings = items().filter(i => i.label === 'Settings…')
    expect(settings).toHaveLength(1)
    expect(settings[0]).toMatchObject({ shortcut: 'mod+comma', enabled: true })
    expect(settings[0]?.showOnly).toBeFalsy()
    // The host owns ⌘,: the page binds nothing of its own, so it is not done twice.
    ctrlComma()
    expect(desk.getState().windows).toEqual([])
    pick('Settings…')
    expect(focusedId(desk.getState())).toBe('settings')
    pick('About Garage')
    expect(focusedId(desk.getState())).toBe('about')
  })

  it('publishes About once, at the end of Help, with aboutIn help, and runs it when chosen', async () => {
    const { host, pick } = fakeHost()
    const published: (readonly HostMenu[])[] = []
    const { desk } = mount({ app: WINDOWS, host: { ...host, publish: m => (published.push(m), host.publish(m)) } })
    await act(async () => {})
    const about = (published.at(-1) ?? []).filter(m => m.items.some(i => i.label === 'About Garage'))
    expect(about.map(m => m.label)).toEqual(['Help'])
    expect(about[0]!.items.filter(i => i.label === 'About Garage')).toHaveLength(1)
    pick('About Garage')
    expect(focusedId(desk.getState())).toBe('about')
  })

  it('leaves Ctrl+, to the page, once, when the host gives it no key', async () => {
    const { host } = fakeHost()
    const own = vi.fn()
    mount({ app: { ...GARAGE, settings: { open: own } }, host: { ...host, ownsShortcut: () => false } })
    await act(async () => {})
    ctrlComma()
    expect(own).toHaveBeenCalledTimes(1)
  })

  it('takes Ctrl+, back once the host’s menu bar is gone', () => {
    const { host } = fakeHost()
    const own = vi.fn()
    const app: DeskApp = { ...GARAGE, settings: { open: own } }
    const { update } = mount({ app, host })
    ctrlComma()
    expect(own).not.toHaveBeenCalled()
    update({ app })
    ctrlComma()
    expect(own).toHaveBeenCalledTimes(1)
  })

})

describe('for an app switching over', () => {
  it('opens About as a panel from a link, with openAbout, and Settings on a section with useOpenSettings', () => {
    let open: ((route?: string) => void) | null = null
    function Link() {
      open = useOpenSettings()
      return null
    }
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    render(
      <DeskProvider desk={desk} app={{ ...GARAGE, settings: { sections: [UNITS, REMINDERS] } }}>
        <Link />
        <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    act(() => openAbout(desk))
    expect(desk.getState().windows.find(w => w.id === 'about')?.mode).toBe('filled')
    expect(windowOf('about')?.dataset.centred).toBeDefined()
    act(() => open?.('reminders'))
    expect(focusedId(desk.getState())).toBe('settings')
    expect(desk.getState().routes?.settings).toBe('reminders')
  })

  it('useOpenSettings does nothing in an app with no Settings to show', () => {
    let open: ((route?: string) => void) | null = null
    function Link() {
      open = useOpenSettings()
      return null
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk} app={GARAGE}>
        <Link />
      </DeskProvider>,
    )
    act(() => open?.())
    expect(desk.getState().windows).toEqual([])
  })

  it('useOpenSettings does nothing when a host themes the app and Appearance was all its Settings', () => {
    let open: ((route?: string) => void) | null = null
    function Link() {
      open = useOpenSettings()
      return null
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk} app={{ ...GARAGE, themeFromHost: true, settings: { appearance: { scheme: true } } }}>
        <Link />
      </DeskProvider>,
    )
    act(() => open?.())
    expect(desk.getState().windows).toEqual([])
  })

  it('useOpenSettings opens the app’s own Settings window on the route, not Desk’s panel', () => {
    let open: ((route?: string) => void) | null = null
    function Link() {
      open = useOpenSettings()
      return null
    }
    const own = vi.fn()
    const desk = createDesk()
    render(
      <DeskProvider desk={desk} app={{ ...GARAGE, settings: { open: own } }}>
        <Link />
      </DeskProvider>,
    )
    act(() => open?.('plugins'))
    expect(own).toHaveBeenCalledWith('plugins')
    expect(desk.getState().windows).toEqual([])
  })

  it('the head script reads the scheme where Appearance writes it', () => {
    const root = document.documentElement
    try {
      setColorScheme('dark')
      root.removeAttribute('data-theme')
      new Function(COLOR_SCHEME_SCRIPT)()
      expect(root.getAttribute('data-theme')).toBe('dark')
      setColorScheme('system')
      root.removeAttribute('data-theme')
      new Function(COLOR_SCHEME_SCRIPT)()
      expect(root.hasAttribute('data-theme')).toBe(false)
    } finally {
      setColorScheme('system')
      root.removeAttribute('data-theme')
    }
  })

  it('has the scheme’s and the look’s keys and the head script in the core entry, with no React', () => {
    expect(COLOR_SCHEME_KEY).toBe('desk.scheme')
    expect(LOOK_KEY).toBe('desk.look')
    expect(COLOR_SCHEME_SCRIPT).toContain(JSON.stringify(COLOR_SCHEME_KEY))
    expect(readFileSync('src/core/scheme.ts', 'utf8')).not.toMatch(/from 'react'/)
  })
})

describe('About, as an app fills it', () => {
  it('with no facts to report: no Copy and no wait, and a note under the links that is not copied', () => {
    const { desk } = mount({ app: { ...GARAGE, facts: () => [], note: 'The desktop app reports what is running.' } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByText('The desktop app reports what is running.')).toBeTruthy()
    expect(within(about).queryByRole('button', { name: 'Copy' })).toBeNull()
    expect(within(about).queryByText('Reading what is running')).toBeNull()
  })

  it('follows facts as they change: a wait while null, Copy with facts, none again at []', () => {
    let current: readonly AboutSection[] | null = null
    const app = (): DeskApp => ({ ...GARAGE, facts: () => current })
    const { desk, update } = mount({ app: app() })
    act(() => desk.open('about'))
    const about = () => within(windowOf('about')!)
    expect(about().getByText('Reading what is running')).toBeTruthy()
    current = [{ facts: [{ name: 'Engine', value: 'Vulkan' }] }]
    update({ app: app() })
    expect(about().getByRole('button', { name: 'Copy' })).toBeTruthy()
    expect(about().queryByText('Reading what is running')).toBeNull()
    current = []
    update({ app: app() })
    expect(about().queryByRole('button', { name: 'Copy' })).toBeNull()
    expect(about().queryByText('Reading what is running')).toBeNull()
    expect(windowOf('about')!.querySelector('.desk-about-sections')).toBeNull()
  })

  it('with facts none of which may be copied: no Copy', () => {
    const { desk } = mount({ app: { ...GARAGE, facts: () => [{ facts: [{ name: 'Account', value: 'me', copy: false }] }] } })
    act(() => desk.open('about'))
    expect(within(windowOf('about')!).queryByRole('button', { name: 'Copy' })).toBeNull()
  })

  it('draws a fact’s link after its note, and copies neither', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const facts = (): readonly AboutSection[] => [
      { facts: [{ name: 'GPU engine', value: 'Vulkan', note: 'Another engine is faster here.', link: { label: 'How to set it up', url: 'https://example.com/guide' } }] },
    ]
    const { desk } = mount({ app: { ...GARAGE, facts, note: 'A browser build' } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    const link = within(about).getByRole('link', { name: 'How to set it up' })
    expect(link.getAttribute('href')).toBe('https://example.com/guide')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    await act(async () => fireEvent.click(within(about).getByRole('button', { name: 'Copy' })))
    expect(writeText).toHaveBeenCalledWith('Garage 2.1.0\n\nGPU engine: Vulkan')
  })

  it('lays every section’s facts in one grid, so the names are one column', () => {
    const facts = (): readonly AboutSection[] => [
      { facts: [{ name: 'Engine', value: 'Vulkan' }] },
      { title: 'This machine', facts: [{ name: 'Display GPU', value: 'Radeon' }] },
    ]
    const { desk } = mount({ app: { ...GARAGE, facts } })
    act(() => desk.open('about'))
    const grid = windowOf('about')!.querySelector('.desk-about-sections')!
    expect([...grid.children].map(c => c.querySelectorAll('dt').length)).toEqual([1, 1])
    const css = readFileSync('src/css/apps.css', 'utf8')
    expect(css).toMatch(/\.desk-about-facts \{[^}]*grid-template-columns: subgrid/)
  })
})

describe('panel height', () => {
  it('fits About and the one-page Settings to their content, up to the panel’s height; the sidebar layout keeps its size', () => {
    const { desk, update } = mount({ app: { ...GARAGE, settings: { sections: [UNITS] } } })
    act(() => desk.open('about'))
    act(() => desk.open('settings'))
    expect(windowOf('about')?.dataset.fit).toBeDefined()
    expect(windowOf('settings')?.dataset.fit).toBeDefined()
    expect(windowOf('settings')?.style.maxHeight).toBe(`${PANEL_LIMITS.maxHeight}px`)
    update({ app: { ...GARAGE, settings: { sections: [UNITS], layout: 'sidebar' } } })
    expect(windowOf('settings')?.dataset.fit).toBeUndefined()
  })

  it('fits only while centred: a panel dragged free takes the height it is given', () => {
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS] } } })
    act(() => desk.open('settings'))
    act(() => desk.float('settings', { x: 10, y: 10, width: 400, height: 300 }))
    expect(windowOf('settings')?.dataset.fit).toBeUndefined()
  })

  it('is any window’s to ask for, through its limits', () => {
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} limits={() => ({ maxWidth: 500, maxHeight: 400, fitContent: true })} />
      </DeskProvider>,
    )
    act(() => desk.open('form'))
    expect(windowOf('form')?.dataset.fit).toBeDefined()
    const css = readFileSync('src/css/windows.css', 'utf8')
    expect(css).toMatch(/\.desk-window\[data-fit\] \{\s*height: fit-content;/)
  })
})

describe('Settings and About in a stack of the app’s', () => {
  const SYSTEM = (items = [{ id: 'shortcuts', label: 'Shortcuts', icon: <i /> }, dockSettings(), dockAbout()]) => [
    dockItem({ id: 'rides', label: 'Rides', icon: <i /> }),
    dockSeparator('system'),
    dockStack({ id: 'tools', label: 'System', items }),
  ]
  const stackNames = () => {
    fireEvent.click(dockButton(/^System/))
    return within(screen.getByRole('dialog', { name: 'System' })).getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent)
  }

  it('go where the app put them, and Desk adds no loose ones', () => {
    const { desk } = mount({ app: { ...GARAGE, settings: { sections: [UNITS], badge: 3 } }, entries: SYSTEM() })
    expect(dockNames()).toEqual(['Rides', expect.stringMatching(/^System/)])
    expect(separators()).toBe(1)
    expect(stackNames()).toEqual(['Shortcuts', expect.stringMatching(/Settings$/), 'About'])
    // The gear's badge is on the stack too, as any item's is.
    expect(dockButton(/^System/).textContent).toContain('3')
    fireEvent.click(within(screen.getByRole('dialog', { name: 'System' })).getByRole('button', { name: /^Settings/ }))
    expect(focusedId(desk.getState())).toBe('settings')
  })

  it('places only what it marks: About in the stack, and the gear loose at the end of the system group', () => {
    mount({ app: { ...GARAGE, settings: { sections: [UNITS] } }, entries: SYSTEM([{ id: 'shortcuts', label: 'Shortcuts', icon: <i /> }, dockAbout()]) })
    expect(dockNames()).toEqual(['Rides', expect.stringMatching(/^System/), 'Settings'])
  })

  it('drops the gear from the stack in an app with no settings, and the markers in an app that declares nothing', () => {
    mount({ app: GARAGE, entries: SYSTEM() })
    expect(stackNames().some(n => n?.startsWith('Settings'))).toBe(false)
    cleanup()
    mount({ entries: SYSTEM([dockSettings(), dockAbout()]) })
    // A stack left empty goes with them.
    expect(dockNames()).toEqual(['Rides'])
  })

  it('takes dockAbout() among the dock’s own items too', () => {
    mount({ app: GARAGE, entries: [dockAbout(), dockItem({ id: 'rides', label: 'Rides', icon: <i /> })] })
    expect(dockNames()).toEqual(['About', 'Rides'])
    expect(separators()).toBe(0)
  })

  it('places a marker given twice once, where it first stands', () => {
    mount({ app: { ...GARAGE, settings: { sections: [UNITS] } }, entries: [dockSettings(), dockAbout(), ...SYSTEM([dockSettings(), dockAbout()])] })
    expect(dockNames()).toEqual(['Settings', 'About', 'Rides'])
  })

  it('closes a stack its Settings left while it was open, so it comes back closed', () => {
    const appearanceOnly = (themeFromHost: boolean): DeskApp => ({ ...GARAGE, themeFromHost, settings: { appearance: true } })
    const { update } = mount({ app: appearanceOnly(false), entries: SYSTEM([dockSettings()]) })
    fireEvent.click(dockButton(/^System/))
    expect(screen.getByRole('dialog', { name: 'System' })).toBeTruthy()
    // A host's theme hides Appearance, and with it the only Settings there was.
    update({ app: appearanceOnly(true), entries: SYSTEM([dockSettings()]) })
    expect(dockNames()).toEqual(['Rides', 'About'])
    update({ app: appearanceOnly(false), entries: SYSTEM([dockSettings()]) })
    expect(dockNames()).toEqual(['Rides', expect.stringMatching(/^System/), 'About'])
    expect(screen.queryByRole('dialog', { name: 'System' })).toBeNull()
  })
})

describe('openSettings, outside React', () => {
  it('opens Settings on a section, as the gear does', () => {
    const { desk } = mount({ app: { ...GARAGE, settings: { layout: 'sidebar', sections: [UNITS, REMINDERS] } } })
    act(() => openSettings(desk, 'reminders'))
    expect(focusedId(desk.getState())).toBe('settings')
    expect(desk.getState().routes?.settings).toBe('reminders')
  })

  it('calls the app’s own Settings window when it has one', () => {
    const own = vi.fn()
    const { desk } = mount({ app: { ...GARAGE, settings: { open: own } } })
    openSettings(desk, 'plugins')
    expect(own).toHaveBeenCalledWith('plugins')
  })

  it('does nothing for an app with no Settings to show, nor on a desk no provider has declared', () => {
    const { desk } = mount({ app: GARAGE })
    act(() => openSettings(desk))
    expect(desk.getState().windows).toEqual([])
    const bare = createDesk()
    openSettings(bare)
    expect(bare.getState().windows).toEqual([])
  })

  it('does nothing once the provider that declared the app has gone', () => {
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const { unmount } = render(<DeskProvider desk={desk} app={{ ...GARAGE, settings: { sections: [UNITS] } }}>{null}</DeskProvider>)
    unmount()
    openSettings(desk)
    expect(desk.getState().windows).toEqual([])
  })
})

describe('a link to Settings or About', () => {
  afterEach(() => {
    window.location.hash = ''
  })

  function linked(app: DeskApp | undefined) {
    window.location.hash = '#w=rides,settings/reminders&f=settings'
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    render(<DeskProvider desk={desk} {...(app ? { app } : {})}>{null}</DeskProvider>)
    // As an app does it, after the provider has rendered, naming only the ids it renders itself.
    const stop = syncWithLocation(desk, () => ({ width: 1200, height: 800 }), { isKnown: id => id === 'rides' })
    stop()
    return desk
  }

  it('is kept without the app listing them, once the app is declared', () => {
    const desk = linked({ ...GARAGE, settings: { sections: [UNITS, REMINDERS] } })
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides', 'settings'])
    expect(desk.getState().routes?.settings).toBe('reminders')
  })

  it('is dropped by an app that declares nothing, as any window it does not know', () => {
    const desk = linked(undefined)
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides'])
  })

  it('counts a declaration made after the sync began, and forgets it when the provider goes', () => {
    window.location.hash = '#w=rides,about&f=about'
    const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
    const stop = syncWithLocation(desk, () => ({ width: 1200, height: 800 }), { isKnown: id => id === 'rides' })
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides'])
    const { unmount } = render(<DeskProvider desk={desk} app={GARAGE}>{null}</DeskProvider>)
    window.location.hash = '#w=rides,about&f=about'
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides', 'about'])
    unmount()
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides'])
    stop()
  })
})

describe('About, wider', () => {
  it('draws a wordmark under the icon, keeping the name for screen readers', () => {
    const { desk } = mount({ app: { ...GARAGE, wordmark: <svg aria-label="Garage wordmark" viewBox="0 0 120 24" /> } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(about.querySelector('.desk-about-wordmark svg')).toBeTruthy()
    const name = within(about).getByRole('heading', { name: 'Garage' })
    expect(name.className).toContain('desk-about-name-hidden')
  })

  it('draws a wordmark picture centred in place of the icon, the wordmark and the name, keeping the name for screen readers', () => {
    const wordmarkImage = { light: '/mark-light.png', dark: 'data:image/png;base64,iVBORw0KGgo=' }
    const { desk, update } = mount({ app: { ...GARAGE, wordmark: <svg data-testid="wordmark-node" />, wordmarkImage } })
    act(() => desk.open('about'))
    let about = windowOf('about')!
    const picture = about.querySelector<HTMLElement>('.desk-about-wordmark-image')!
    expect(picture.getAttribute('aria-hidden')).toBe('true')
    expect(picture.style.width).toBe('188px')
    expect([...picture.querySelectorAll('img')].map(img => [img.className, img.getAttribute('src'), img.getAttribute('alt')])).toEqual([
      ['desk-about-wordmark-light', '/mark-light.png', ''],
      ['desk-about-wordmark-dark', 'data:image/png;base64,iVBORw0KGgo=', ''],
    ])
    expect(about.querySelector('.desk-about-icon')).toBeNull()
    expect(about.querySelector('.desk-about-wordmark')).toBeNull()
    expect(within(about).getByRole('heading', { name: 'Garage' }).className).toContain('desk-about-name-hidden')
    // The picture is first in the panel, then the version and the description, as without it.
    const brand = [...about.querySelector('.desk-about-brand')!.children].map(c => c.className.split(' ')[0])
    expect(brand).toEqual(['desk-about-wordmark-image', 'desk-about-name', 'desk-about-version', 'desk-about-description'])

    update({ app: { ...GARAGE, wordmarkImage: { ...wordmarkImage, width: 240 } } })
    about = windowOf('about')!
    expect(about.querySelector<HTMLElement>('.desk-about-wordmark-image')!.style.width).toBe('240px')
  })

  it('shows the wordmark picture for the scheme in use, as the scheme’s colours are chosen', () => {
    const rules = parse([{ part: 'apps', css: readFileSync('src/css/apps.css', 'utf8') }])
    const display = (selector: string, media: string[] = []) =>
      rules.filter(r => r.selectors.includes(selector) && r.at.join() === media.join()).map(r => r.decls.get('display'))
    const IMG = '.desk-about-wordmark-image >'
    expect(display(`${IMG} .desk-about-wordmark-dark`)).toEqual(['none'])
    for (const root of [':root[data-theme="dark"]', ':root:not([data-theme="light"])']) {
      const media = root.includes('not') ? ['@media (prefers-color-scheme: dark)'] : []
      expect(display(`${root} ${IMG} .desk-about-wordmark-light`, media)).toEqual(['none'])
      expect(display(`${root} ${IMG} .desk-about-wordmark-dark`, media)).toEqual(['block'])
    }
  })

  it('draws the icon, the wordmark and the name as before when there is no wordmark picture', () => {
    const { desk } = mount({ app: GARAGE })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(about.querySelector('.desk-about-wordmark-image')).toBeNull()
    expect(about.querySelector('.desk-about-icon [data-testid="garage-icon"]')).toBeTruthy()
    expect(within(about).getByRole('heading', { name: 'Garage' }).className).not.toContain('desk-about-name-hidden')
  })

  it('takes a slot left out as false or empty for none: the name shows, and no empty icon, line or small print', () => {
    const facts = (): readonly AboutSection[] => [{ facts: [{ name: 'Engine', value: 'Vulkan', note: false }] }]
    const { desk } = mount({ app: { ...GARAGE, icon: false, wordmark: false, description: '', note: false, legal: '', facts } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByRole('heading', { name: 'Garage' }).className).not.toContain('desk-about-name-hidden')
    for (const part of ['icon', 'wordmark', 'description', 'note', 'legal', 'fact-note']) expect(about.querySelector(`.desk-about-${part}`)).toBeNull()
  })

  it('shows a short value and copies the full one', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const facts = (): readonly AboutSection[] => [{ facts: [{ name: 'Commit', value: '7b22b0f', copyValue: '7b22b0f1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7' }] }]
    const { desk } = mount({ app: { ...GARAGE, facts } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByText('7b22b0f')).toBeTruthy()
    await act(async () => fireEvent.click(within(about).getByRole('button', { name: 'Copy' })))
    expect(writeText).toHaveBeenCalledWith('Garage 2.1.0\n\nCommit: 7b22b0f1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7')
  })

  it('shows a pending section as Checking beside the others, and copies only what is ready', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const facts = (): readonly AboutSection[] => [
      { facts: [{ name: 'Engine', value: 'Vulkan' }] },
      { title: 'Network', pending: true, facts: [] },
    ]
    const { desk } = mount({ app: { ...GARAGE, facts } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).getByText('Vulkan')).toBeTruthy()
    expect(within(about).getByRole('heading', { name: 'Network' })).toBeTruthy()
    expect(within(about).getByText('Checking')).toBeTruthy()
    // The panel as a whole is not waiting: only that section is.
    expect(within(about).queryByText('Reading what is running')).toBeNull()
    await act(async () => fireEvent.click(within(about).getByRole('button', { name: 'Copy' })))
    expect(writeText).toHaveBeenCalledWith('Garage 2.1.0\n\nEngine: Vulkan')
  })

  it('never copies a fact marked not to be copied, though it has a copyValue', () => {
    expect(aboutText(GARAGE, [{ facts: [{ name: 'Home', value: '~', copyValue: '/home/someone', copy: false }] }])).toBe('Garage 2.1.0')
  })

  it('shows the facts and Copy once a pending section is ready', () => {
    const { desk, update } = mount({ app: { ...GARAGE, facts: () => [{ title: 'Network', pending: true, facts: [{ name: 'Proxy', value: 'none' }] }] } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    expect(within(about).queryByText('none')).toBeNull()
    expect(within(about).queryByRole('button', { name: 'Copy' })).toBeNull()
    update({ app: { ...GARAGE, facts: () => [{ title: 'Network', facts: [{ name: 'Proxy', value: 'none' }] }] } })
    expect(within(about).queryByText('Checking')).toBeNull()
    expect(within(about).getByText('none')).toBeTruthy()
    expect(within(about).getByRole('button', { name: 'Copy' })).toBeTruthy()
  })

  it('has no Copy while the only facts are pending', () => {
    const { desk } = mount({ app: { ...GARAGE, facts: () => [{ title: 'Network', pending: true, facts: [] }] } })
    act(() => desk.open('about'))
    expect(within(windowOf('about')!).queryByRole('button', { name: 'Copy' })).toBeNull()
  })

  it('lists links by group, each under its own heading, ungrouped ones first', () => {
    const links = [
      { label: 'Mastodon', url: 'https://example.social/@garage', group: 'Social' },
      { label: 'Website', url: 'https://example.com' },
      { label: 'Report an issue', url: 'https://example.com/issues', group: 'Help' },
      { label: 'Bluesky', url: 'https://example.bsky/garage', group: 'Social' },
    ]
    const { desk } = mount({ app: { ...GARAGE, links } })
    act(() => desk.open('about'))
    const about = windowOf('about')!
    const navs = within(about).getAllByRole('navigation')
    expect(navs.map(n => n.getAttribute('aria-label'))).toEqual(['Links', 'Social', 'Help'])
    expect(within(navs[1]!).getByRole('heading', { name: 'Social' })).toBeTruthy()
    expect(within(navs[1]!).getAllByRole('link').map(a => a.textContent)).toEqual(['Mastodon', 'Bluesky'])
    expect(within(navs[0]!).queryByRole('heading')).toBeNull()
  })

  it('lists a link with an empty group among the ungrouped ones', () => {
    const links = [{ label: 'Website', url: 'https://example.com' }, { label: 'Issues', url: 'https://example.com/issues', group: '' }]
    const { desk } = mount({ app: { ...GARAGE, links } })
    act(() => desk.open('about'))
    const navs = within(windowOf('about')!).getAllByRole('navigation')
    expect(navs.map(n => n.getAttribute('aria-label'))).toEqual(['Links'])
    expect(within(navs[0]!).getAllByRole('link')).toHaveLength(2)
  })

  it('shows links that share an address each once, as they change', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const site = 'https://example.com'
    const { desk, update } = mount({ app: { ...GARAGE, links: [{ label: 'Website', url: site }, { label: 'Docs', url: site }] } })
    act(() => desk.open('about'))
    const labels = () => within(windowOf('about')!).getAllByRole('link').map(a => a.textContent)
    expect(labels()).toEqual(['Website', 'Docs'])
    update({ app: { ...GARAGE, links: [{ label: 'Docs', url: site }] } })
    expect(labels()).toEqual(['Docs'])
    expect(errors.mock.calls.filter(call => String(call[0]).includes('same key'))).toEqual([])
  })
})

