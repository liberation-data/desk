// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeskChrome } from '../../src/core/index.js'
import { HostShell, switchKeys } from '../../src/shell/index.js'
import { fakeDockLayout } from '../dockLayout.js'
import type { HostShellProps, ShellWorkspace } from '../../src/shell/index.js'

/*
 * One dock for every workspace (#252, worlds#5069): an icon for each, the primary's too, in the switcher's order, and
 * under the front one's its own items set apart by rules, as a Mac's Dock is the same in every Space.
 */

afterEach(cleanup)

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const WORKSPACES: readonly ShellWorkspace[] = [
  { id: 'worlds', title: 'Worlds', primary: true, state: 'live' },
  { id: 'studio', title: 'Fornax4j Studio', icon: PNG, state: 'live' },
  { id: 'drivine', title: 'Drivine Studio', state: 'suspended' },
  { id: 'later', title: 'Later', state: 'discarded' },
]
const item = (id: string, label: string, running = true, focused = false) => ({ type: 'item' as const, id, label, running, focused, minimized: false })
const chrome = (dock: DeskChrome['dock'], settings: DeskChrome['settings'] = []): DeskChrome => ({ menus: [], dock, settings, about: null })
const CHROME = {
  worlds: chrome([item('chat', 'Chat')]),
  studio: chrome(
    [item('models', 'Models', true, true), item('logs', 'Logs'), item('help', 'Help', false), { type: 'stack', id: 'runs', label: 'Runs', items: [item('run1', 'Run: Qwen3-VL 4B')] }],
    [{ id: 'general', title: 'General' }],
  ),
  drivine: chrome([item('graph', 'Graph')]),
}

function mount(overrides: { readonly [K in keyof HostShellProps]?: HostShellProps[K] | undefined } = {}) {
  const onSwitch = vi.fn()
  const onCommand = vi.fn()
  const onAppSettings = vi.fn()
  const onDockStackOpenChange = vi.fn()
  const props = {
    workspaces: WORKSPACES, current: 'studio', chrome: CHROME, onSwitch, onCommand, onAppSettings, onDockStackOpenChange,
    dockWorkspaces: true, onOverview: () => {}, ...overrides,
  } as HostShellProps
  const view = render(<HostShell {...props} />)
  return { onSwitch, onCommand, onAppSettings, onDockStackOpenChange, rerender: (more: Partial<HostShellProps>) => view.rerender(<HostShell {...props} {...more} />) }
}

const dock = () => screen.getByRole('toolbar', { name: 'Dock' })
const labels = () => [...dock().querySelectorAll<HTMLElement>('.desk-dock-item, .desk-dock-separator')].map(e => e.getAttribute('aria-label') ?? '|')

describe('one dock for every workspace (#252)', () => {
  it("draws an icon for each workspace in the switcher's order, the front one's own items under it set apart by rules", () => {
    mount()
    expect(labels()).toEqual(['Worlds', '|', 'Fornax4j Studio', 'Models', 'Logs', 'Help', 'Runs', '|', 'Drivine Studio', 'Later'])
  })

  it('moves the items to the workspace in front, the primary included', () => {
    const { rerender } = mount()
    rerender({ current: 'drivine' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', '|', 'Drivine Studio', 'Graph', '|', 'Later'])
    rerender({ current: 'worlds' })
    expect(labels()).toEqual(['Worlds', 'Chat', '|', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
  })

  it('gives the primary an icon of its own, which switches to it with a slide', () => {
    const { onSwitch } = mount()
    const worlds = within(dock()).getByRole('button', { name: 'Worlds' })
    expect(worlds.hasAttribute('data-app')).toBe(true)
    fireEvent.click(worlds)
    expect(onSwitch).toHaveBeenCalledWith('worlds', 'slide')
  })

  it('shows a workspace not in front by its icon alone', () => {
    mount()
    for (const name of ['Chat', 'Graph']) expect(within(dock()).queryByRole('button', { name })).toBeNull()
  })

  it("leaves the front workspace's own items out with place: false", () => {
    mount({ dockWorkspaces: { place: false } })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
    cleanup()
    mount({ dockWorkspaces: { place: false }, hostDock: [item('home', 'Home')], current: 'worlds' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
  })

  it("draws the host's own items under the primary's while it is in front, and asks onHostDock for them", () => {
    const onHostDock = vi.fn()
    const { onCommand } = mount({ hostDock: [item('home', 'Home')], onHostDock, current: 'worlds' })
    fireEvent.click(within(dock()).getByRole('button', { name: 'Home' }))
    expect(onHostDock).toHaveBeenCalledWith('home')
    expect(onCommand).not.toHaveBeenCalled()
  })

  it("asks onCommand for the primary's items when the host gives none of its own", () => {
    const { onCommand } = mount({ current: 'worlds' })
    fireEvent.click(within(dock()).getByRole('button', { name: 'Chat' }))
    expect(onCommand).toHaveBeenCalledWith('worlds', 'dock', 'chat')
  })

  it("draws each workspace with its app's own picture, and its dot from its state", () => {
    mount()
    const studio = within(dock()).getByRole('button', { name: 'Fornax4j Studio' })
    const drivine = within(dock()).getByRole('button', { name: 'Drivine Studio' })
    const later = within(dock()).getByRole('button', { name: 'Later' })
    for (const b of [studio, drivine, later]) expect(b.hasAttribute('data-app')).toBe(true)
    expect(studio.querySelector('img')?.getAttribute('src')).toBe(PNG)
    // In front: running, the accent dot. Suspended: a hollow dot. Not started: no dot.
    expect([studio.hasAttribute('data-running'), studio.hasAttribute('data-focused')]).toEqual([true, true])
    expect([drivine.hasAttribute('data-running'), drivine.hasAttribute('data-minimized'), drivine.hasAttribute('data-focused')]).toEqual([true, true, false])
    expect(later.hasAttribute('data-running')).toBe(false)
    // A window of the front workspace is not drawn as an app.
    expect(within(dock()).getByRole('button', { name: 'Models' }).hasAttribute('data-app')).toBe(false)
  })

  it('switches to a workspace with a slide on a click, and does nothing for the one in front', () => {
    const { onSwitch } = mount()
    fireEvent.click(within(dock()).getByRole('button', { name: 'Drivine Studio' }))
    expect(onSwitch).toHaveBeenCalledWith('drivine', 'slide')
    onSwitch.mockClear()
    fireEvent.click(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it("opens a workspace's menu: its title, its open windows with the key one checked, and its Settings", () => {
    const { onAppSettings, onDockStackOpenChange } = mount()
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByText('Fornax4j Studio')).toBeTruthy()
    const rows = [...menu.querySelectorAll('[role^="menuitem"]')].map(r => [r.textContent, r.getAttribute('aria-checked')])
    // Running windows only, stacks opened out; Help, not running, is left out.
    expect(rows).toEqual([['✓Models', 'true'], ['Logs', 'false'], ['Run: Qwen3-VL 4B', 'false'], ['Fornax4j Studio Settings…', null]])
    // It rises over the apps as a stack does: the host lifts its page.
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(true)
    fireEvent.click(within(menu).getByText('Fornax4j Studio Settings…'))
    expect(onAppSettings).toHaveBeenCalledWith('studio')
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('switches first, then asks for the window, when one of another workspace is chosen from its menu', () => {
    const { onSwitch, onCommand } = mount({ current: 'drivine' })
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    fireEvent.click(within(screen.getByRole('menu')).getByText('Logs'))
    expect(onSwitch).toHaveBeenCalledWith('studio', 'slide')
    expect(onCommand).toHaveBeenCalledWith('studio', 'dock', 'logs')
    expect(onSwitch.mock.invocationCallOrder[0]!).toBeLessThan(onCommand.mock.invocationCallOrder[0]!)
  })

  it("lists the host's running items in the primary's menu, and switches to it first, then asks onHostDock", () => {
    const onHostDock = vi.fn()
    const { onSwitch, onCommand } = mount({ hostDock: [item('home', 'Home'), item('idle', 'Idle', false)], onHostDock })
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Worlds' }))
    const menu = screen.getByRole('menu')
    expect([...menu.querySelectorAll('[role^="menuitem"]')].map(r => r.textContent)).toEqual(['Home', 'Chat'])
    fireEvent.click(within(menu).getByText('Home'))
    expect(onSwitch).toHaveBeenCalledWith('worlds', 'slide')
    expect(onHostDock).toHaveBeenCalledWith('home')
    expect(onSwitch.mock.invocationCallOrder[0]!).toBeLessThan(onHostDock.mock.invocationCallOrder[0]!)
    expect(onCommand).not.toHaveBeenCalled()
  })

  it("tells the host's items in the primary's menu from its app's by where they came from, not by id", () => {
    const onHostDock = vi.fn()
    const hostDock = [item('chat', 'Host chat'), { type: 'stack' as const, id: 'jobs', label: 'Jobs', items: [item('job1', 'Job 1')] }]
    const { onCommand } = mount({ hostDock, onHostDock, current: 'worlds' })
    const choose = (label: string) => {
      fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Worlds' }))
      fireEvent.click(within(screen.getByRole('menu')).getByText(label))
    }
    choose('Chat')
    expect(onCommand).toHaveBeenCalledWith('worlds', 'dock', 'chat')
    expect(onHostDock).not.toHaveBeenCalled()
    onCommand.mockClear()
    choose('Host chat')
    expect(onHostDock).toHaveBeenLastCalledWith('chat')
    choose('Job 1')
    expect(onHostDock).toHaveBeenLastCalledWith('job1')
    expect(onCommand).not.toHaveBeenCalled()
  })

  it('asks for the window alone, with no switch, when one of the workspace in front is chosen from its menu', () => {
    const { onSwitch, onCommand } = mount()
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    fireEvent.click(within(screen.getByRole('menu')).getByText('Run: Qwen3-VL 4B'))
    expect(onSwitch).not.toHaveBeenCalled()
    expect(onCommand).toHaveBeenCalledWith('studio', 'dock', 'run1')
  })

  it("checks the key window in a workspace's menu when it is in a stack", () => {
    const studio = chrome([item('models', 'Models'), { type: 'stack', id: 'runs', label: 'Runs', items: [item('run1', 'Run: Qwen3-VL 4B', true, true)] }])
    mount({ chrome: { ...CHROME, studio } })
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    const rows = [...screen.getByRole('menu').querySelectorAll('[role^="menuitem"]')].map(r => [r.textContent, r.getAttribute('aria-checked')])
    expect(rows).toEqual([['Models', 'false'], ['✓Run: Qwen3-VL 4B', 'true']])
  })

  it('leaves Settings out of the menu for an app with none, or a host that gives no onAppSettings, and has no menu with nothing to list', () => {
    mount({ onAppSettings: undefined })
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    expect(within(screen.getByRole('menu')).queryByText(/Settings…/)).toBeNull()
    cleanup()
    mount()
    // Drivine lists no settings; Later has sent nothing.
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Drivine Studio' }))
    expect(within(screen.getByRole('menu')).queryByText(/Settings…/)).toBeNull()
    act(() => { fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }) })
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('puts the workspaces past inDock in a Workspaces folder, ending with Overview, in place of a dock-placed Workspaces button', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ dockWorkspaces: { inDock: 1 }, workspacesButton: 'dock', onOverview })
    expect(labels()).toEqual(['Worlds', '|', 'Fornax4j Studio', 'Models', 'Logs', 'Help', 'Runs', '|', 'Workspaces'])
    const folder = within(dock()).getByRole('button', { name: 'Workspaces' })
    expect(folder.hasAttribute('data-folder')).toBe(true)
    // Its own mark, never a preview of windows.
    expect(folder.hasAttribute('data-preview')).toBe(false)
    expect(folder.querySelectorAll('.desk-shell-folder-cell')).toHaveLength(9)
    fireEvent.click(folder)
    const panel = screen.getByRole('dialog', { name: 'Workspaces' })
    expect(panel.hasAttribute('data-folder')).toBe(true)
    expect([...panel.querySelectorAll('.desk-stack-label')].map(l => l.textContent)).toEqual(['Drivine Studio', 'Later', 'Overview'])
    expect(within(panel).getByRole('button', { name: 'Drivine Studio' }).hasAttribute('data-app')).toBe(true)
    fireEvent.click(within(panel).getByRole('button', { name: 'Drivine Studio' }))
    expect(onSwitch).toHaveBeenCalledWith('drivine', 'slide')
    fireEvent.click(folder)
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Workspaces' })).getByRole('button', { name: 'Overview' }))
    expect(onOverview).toHaveBeenCalled()
  })

  it('draws no folder when every workspace fits, and keeps a dock-placed Workspaces button at the foot', () => {
    mount({ workspacesButton: 'dock' })
    expect(within(dock()).queryByRole('button', { name: 'Workspaces' })).toBeNull()
    expect(labels().at(-1)).toMatch(/^Workspaces: /)
  })

  it('keeps every workspace in the dock for an inDock that is not a number, and none for 0 or less', () => {
    mount({ dockWorkspaces: { inDock: Number.NaN } })
    expect(within(dock()).queryByRole('button', { name: 'Workspaces' })).toBeNull()
    expect(labels().filter(l => ['Worlds', 'Fornax4j Studio', 'Drivine Studio', 'Later'].includes(l))).toEqual(['Worlds', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
    for (const inDock of [0, -2]) {
      cleanup()
      // The primary, and the one in front, stay.
      mount({ dockWorkspaces: { inDock } })
      expect(labels()).toEqual(['Worlds', '|', 'Fornax4j Studio', 'Models', 'Logs', 'Help', 'Runs', '|', 'Workspaces'])
    }
  })

  it('keeps the workspace in front out of the folder, in its place in the dock, so the folder never has the accent dot', () => {
    const { rerender } = mount({ dockWorkspaces: { inDock: 1 }, current: 'drivine' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', '|', 'Drivine Studio', 'Graph', '|', 'Workspaces'])
    const folder = () => within(dock()).getByRole('button', { name: 'Workspaces' })
    expect(folder().hasAttribute('data-focused')).toBe(false)
    fireEvent.click(folder())
    expect([...screen.getByRole('dialog', { name: 'Workspaces' }).querySelectorAll('.desk-stack-label')].map(l => l.textContent)).toEqual(['Later', 'Overview'])
    rerender({ current: 'later' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', 'Later', 'Workspaces'])
    expect(folder().hasAttribute('data-focused')).toBe(false)
  })

  it("never gives the host's items, a workspace and the front workspace's own items one id, whatever the ids", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      // A workspace named as the host's items or another workspace could be keyed, with items named as the others.
      const workspaces: ShellWorkspace[] = [
        { id: 'worlds', title: 'Worlds', primary: true, state: 'live' },
        { id: 'studio', title: 'Studio', state: 'live' },
        { id: 'desk-host', title: 'Odd', state: 'live' },
        { id: 'desk-workspace', title: 'Odder', state: 'live' },
      ]
      const odd = chrome([item('home', 'Odd home'), item('studio', 'Odd studio')])
      const hostDock = [item('home', 'Home'), item('worlds', 'Host worlds')]
      const { rerender } = mount({ workspaces, current: 'desk-host', chrome: { ...CHROME, 'desk-host': odd }, hostDock })
      rerender({ workspaces, current: 'desk-workspace', chrome: { ...CHROME, 'desk-workspace': odd }, hostDock })
      expect(labels()).toEqual(['Worlds', 'Studio', 'Odd', '|', 'Odder', 'Odd home', 'Odd studio'])
      // The host's items, the primary's own and the workspaces in one dock.
      rerender({ workspaces, current: 'worlds', chrome: { ...CHROME, worlds: odd }, hostDock })
      expect(labels()).toEqual(['Worlds', 'Home', 'Host worlds', 'Odd home', 'Odd studio', '|', 'Studio', 'Odd', 'Odder'])
      expect(error.mock.calls.filter(c => /same key/.test(String(c[0])))).toEqual([])
    } finally {
      error.mockRestore()
    }
  })

  it('tells the host the dock is no longer over the apps when a workspace goes with its menu open', () => {
    const { onDockStackOpenChange, rerender } = mount()
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(true)
    rerender({ workspaces: WORKSPACES.filter(w => w.id !== 'studio'), current: 'drivine' })
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("draws the host's items under the primary's icon while it is in front, then its app's own", () => {
    mount({ hostDock: [item('home', 'Home')], current: 'worlds' })
    expect(labels()).toEqual(['Worlds', 'Home', 'Chat', '|', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
  })

  it('draws no rule at either end, or around a front workspace with no items', () => {
    mount({ workspaces: WORKSPACES.filter(w => w.id !== 'later'), current: 'drivine' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', '|', 'Drivine Studio', 'Graph'])
    cleanup()
    mount({ workspaces: WORKSPACES.filter(w => w.primary), current: 'worlds' })
    expect(labels()).toEqual(['Worlds', 'Chat'])
    cleanup()
    mount({ current: 'later' })
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
  })

  it("opens a workspace's menu from the keyboard, and gives focus back to it as the menu closes", () => {
    const { onDockStackOpenChange } = mount()
    const studio = within(dock()).getByRole('button', { name: 'Fornax4j Studio' })
    for (const key of [{ key: 'F10', shiftKey: true }, { key: 'ContextMenu' }]) {
      studio.focus()
      fireEvent.keyDown(studio, key)
      expect(screen.getByRole('menu')).toBeTruthy()
      expect(onDockStackOpenChange).toHaveBeenLastCalledWith(true)
      act(() => { fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }) })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(document.activeElement).toBe(studio)
      expect(onDockStackOpenChange).toHaveBeenLastCalledWith(false)
    }
  })

  it("counts a workspace's menu once under StrictMode's doubled effects", () => {
    const onDockStackOpenChange = vi.fn()
    render(
      <StrictMode>
        <HostShell workspaces={WORKSPACES} current="studio" chrome={CHROME} onSwitch={() => {}} onCommand={() => {}} onAppSettings={() => {}}
          onDockStackOpenChange={onDockStackOpenChange} dockWorkspaces onOverview={() => {}} />
      </StrictMode>,
    )
    fireEvent.contextMenu(within(dock()).getByRole('button', { name: 'Fornax4j Studio' }))
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(true)
    act(() => { fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }) })
    expect(onDockStackOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('draws the dock of the front app alone, as before, without dockWorkspaces', () => {
    mount({ dockWorkspaces: undefined })
    const own = screen.getByRole('toolbar', { name: 'Fornax4j Studio dock' })
    expect([...own.querySelectorAll('.desk-dock-item')].map(b => b.getAttribute('aria-label'))).toEqual(['Models', 'Logs', 'Help', 'Runs'])
  })

  // Its name is in the menu: the tip would show under it.
  it('marks a workspace whose menu is open, so its tip hides', () => {
    mount()
    const studio = within(dock()).getByRole('button', { name: 'Fornax4j Studio' })
    expect(studio.hasAttribute('data-menu-open')).toBe(false)
    fireEvent.contextMenu(studio)
    expect(studio.hasAttribute('data-menu-open')).toBe(true)
    act(() => { fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }) })
    expect(studio.hasAttribute('data-menu-open')).toBe(false)
  })

  /*
   * A switch by the keys with the focus on one of the front workspace's own items (#276): the item goes with its
   * workspace, so the focus lands on the new front workspace's icon, not the page's body.
   */
  describe('the focus after a switch', () => {
    const chord = { key: 'ArrowRight', ctrlKey: true, metaKey: true }
    const keys = switchKeys('linux')

    it("lands on the new front workspace's icon, the dock's one Tab stop", () => {
      for (const dockSide of ['left', 'bottom'] as const) {
        const { onSwitch, rerender } = mount({ keys, dockSide })
        const models = within(dock()).getByRole('button', { name: 'Models' })
        models.focus()
        fireEvent.keyDown(models, chord)
        expect(onSwitch).toHaveBeenCalledExactlyOnceWith('drivine', 'slide')
        rerender({ keys, dockSide, current: 'drivine' })
        const drivine = within(dock()).getByRole('button', { name: 'Drivine Studio' })
        expect(document.activeElement).toBe(drivine)
        expect([...dock().querySelectorAll<HTMLElement>('[data-rove]')].filter(b => b.tabIndex === 0)).toEqual([drivine])
        cleanup()
      }
    })

    it("lands on the primary's own icon on a switch back to it, as on any workspace's (one icon per workspace, #274)", () => {
      const { rerender } = mount({ keys })
      const models = within(dock()).getByRole('button', { name: 'Models' })
      models.focus()
      fireEvent.keyDown(models, { ...chord, key: 'ArrowLeft' })
      rerender({ keys, current: 'worlds' })
      expect(document.activeElement).toBe(within(dock()).getByRole('button', { name: 'Worlds' }))
    })

    it('stays on an item that is still there', () => {
      const { rerender } = mount({ keys })
      const studio = within(dock()).getByRole('button', { name: 'Fornax4j Studio' })
      studio.focus()
      fireEvent.keyDown(studio, chord)
      rerender({ keys, current: 'drivine' })
      expect(document.activeElement).toBe(studio)
    })

    it('leaves a focus that was not in the dock alone', () => {
      const outside = document.createElement('button')
      document.body.append(outside)
      try {
        const { rerender } = mount({ keys })
        outside.focus()
        rerender({ keys, current: 'drivine' })
        expect(document.activeElement).toBe(outside)
        outside.blur()
        rerender({ keys, current: 'studio' })
        expect(document.activeElement).toBe(document.body)
      } finally {
        outside.remove()
      }
    })
  })
})

// A full dock folds the front workspace's items into More (desk#274), the host's among them while the primary is in
// front: never a workspace's icon or Workspaces.
describe('folding a full host dock into More (desk#274)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  // Too little room for anything: all that may fold does.
  const tight = () => fakeDockLayout({ largest: 56, least: 48 }, 100)
  const more = (name: string) => within(screen.getByRole('toolbar', { name })).getByRole('button', { name: /^More, / })
  const folded = (name: string) => {
    fireEvent.click(more(name))
    return within(screen.getByRole('dialog', { name: more(name).getAttribute('aria-label') ?? '' })).getAllByRole('button').map(b => b.querySelector('.desk-stack-label')?.textContent)
  }

  it("folds only the front workspace's windows in the one dock, leaving its stacks and every workspace's icon", () => {
    tight()
    mount({ hostDock: [item('home', 'Home')], onHostDock: vi.fn(), workspacesButton: 'dock' })
    expect(labels()).toEqual(['Worlds', '|', 'Fornax4j Studio', 'More, 3 items', 'Runs', '|', 'Drivine Studio', 'Later', '|', expect.stringMatching(/^Workspaces/)])
    expect(folded('Dock')).toEqual(['Models', 'Logs', 'Help'])
  })

  it("folds the host's items with the primary's own while the primary is in front", () => {
    tight()
    mount({ hostDock: [item('home', 'Home')], onHostDock: vi.fn(), current: 'worlds' })
    expect(labels()).toEqual(['Worlds', 'More, 2 items', '|', 'Fornax4j Studio', 'Drivine Studio', 'Later'])
    expect(folded('Dock')).toEqual(['Home', 'Chat'])
  })

  it("folds only the app's windows in an app's own dock, leaving Workspaces", () => {
    tight()
    mount({ dockWorkspaces: false, workspacesButton: 'dock' })
    const name = 'Fornax4j Studio dock'
    expect([...screen.getByRole('toolbar', { name }).querySelectorAll('.desk-dock-item')].map(e => e.getAttribute('aria-label'))).toEqual([
      'More, 3 items',
      'Runs',
      expect.stringMatching(/^Workspaces/),
    ])
    expect(folded(name)).toEqual(['Models', 'Logs', 'Help'])
  })

  it("closes More as the front app changes, as it does the app's own stacks", () => {
    tight()
    const three = chrome([item('graph', 'Graph'), item('query', 'Query'), item('schema', 'Schema')])
    const { rerender } = mount({ chrome: { ...CHROME, drivine: three } })
    fireEvent.click(more('Dock'))
    expect(screen.getByRole('dialog')).toBeTruthy()
    rerender({ chrome: { ...CHROME, drivine: three }, current: 'drivine' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(labels()).toEqual(['Worlds', 'Fornax4j Studio', '|', 'Drivine Studio', 'More, 3 items', '|', 'Later'])
  })
})
