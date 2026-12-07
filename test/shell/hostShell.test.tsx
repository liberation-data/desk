// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeskChrome, HostMenu } from '../../src/core/index.js'
import { HostOverview, HostShell, shownMenus, switchKeys } from '../../src/shell/index.js'
import type { HostShellHandle, HostShellProps, ShellWorkspace, ShownMenu, WorkspacesButton } from '../../src/shell/index.js'

afterEach(cleanup)

const WORKSPACES: readonly ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, accent: '#5b57f5', state: 'live' },
  { id: 'garage', title: 'Garage', state: 'live' },
  { id: 'mail', title: 'Mail', state: 'suspended' },
]

const chrome = (dock: DeskChrome['dock']): DeskChrome => ({ menus: [], dock, settings: [], about: null })

const CHROME = {
  notes: chrome([
    { type: 'item', id: 'n1', label: 'Notebook', running: true, focused: true, minimized: false },
    { type: 'separator', id: 's' },
    { type: 'item', id: 'n2', label: 'Search', badge: '3', running: false, focused: false, minimized: false },
  ]),
  garage: chrome([
    {
      type: 'stack',
      id: 'tools',
      label: 'Tools',
      items: [{ type: 'item', id: 'g1', label: 'Lift', running: true, focused: false, minimized: true }],
    },
  ]),
}

function mount(overrides: Partial<HostShellProps> = {}) {
  const onSwitch = vi.fn()
  const onCommand = vi.fn()
  const props: HostShellProps = { workspaces: WORKSPACES, current: 'notes', chrome: CHROME, onSwitch, onCommand, ...overrides }
  const view = render(<HostShell {...props} />)
  return { onSwitch, onCommand, rerender: (more: Partial<HostShellProps>) => view.rerender(<HostShell {...props} {...more} />) }
}

describe('the shell’s dock', () => {
  it('draws the current app’s dock, with the status and badge the app reported', () => {
    mount()
    const dock = screen.getByRole('toolbar', { name: 'Notes dock' })
    const notebook = within(dock).getByRole('button', { name: 'Notebook' })
    expect(notebook.dataset.running).toBe('true')
    expect(notebook.dataset.focused).toBe('true')
    expect(within(dock).getByText('3')).toBeTruthy()
  })

  it('adds up the counts in a stack, which cross from the app as text', () => {
    const item = (id: string, badge: string) => ({ type: 'item', id, label: id, badge, running: false, focused: false, minimized: false }) as const
    mount({ chrome: { notes: chrome([{ type: 'stack', id: 'inbox', label: 'Inbox', items: [item('a', '2'), item('b', '5'), item('c', '')] }]) } })
    // A dot counts nothing: with one, the stack counts what is badged, as a drawn dock does.
    expect(screen.getByRole('button', { name: 'Inbox' }).querySelector('.desk-dock-badge')?.textContent).toBe('3')
    cleanup()
    mount({ chrome: { notes: chrome([{ type: 'stack', id: 'letters', label: 'Letters', items: [item('a', '2'), item('b', '5')] }]) } })
    expect(screen.getByRole('button', { name: 'Letters' }).querySelector('.desk-dock-badge')?.textContent).toBe('7')
  })

  it('asks the host to run an item, naming the app and the app’s own id', () => {
    const { onCommand } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(onCommand).toHaveBeenCalledWith('notes', 'dock', 'n2')
  })

  it('changes to the arriving app’s dock once the host has moved', () => {
    const { rerender, onCommand } = mount()
    rerender({ current: 'garage' })
    expect(screen.queryByRole('button', { name: 'Notebook' })).toBeNull()
    const tools = screen.getByRole('button', { name: 'Tools' })
    expect(tools.dataset.running).toBe('true')
    // All of a stack's running windows minimized: the stack shows minimized.
    expect(tools.dataset.minimized).toBe('true')
    fireEvent.click(tools)
    fireEvent.click(screen.getByRole('button', { name: 'Lift' }))
    expect(onCommand).toHaveBeenCalledWith('garage', 'dock', 'g1')
  })

  it('shows a stack minimized only while every running item in it is: closed ones don’t count', () => {
    const item = (id: string, running: boolean, minimized: boolean) =>
      ({ type: 'item', id, label: id, running, focused: false, minimized }) as const
    const stack = (...items: ReturnType<typeof item>[]) => ({ garage: chrome([{ type: 'stack', id: 'tools', label: 'Tools', items }]) })
    const { rerender } = mount({ current: 'garage', chrome: stack(item('lift', true, true), item('jack', false, false)) })
    const tools = screen.getByRole('button', { name: 'Tools' })
    expect(tools.dataset.minimized).toBe('true')
    rerender({ current: 'garage', chrome: stack(item('lift', true, true), item('crane', true, false)) })
    expect(tools.dataset.minimized).toBeUndefined()
    expect(tools.dataset.running).toBe('true')
    rerender({ current: 'garage', chrome: stack(item('jack', false, false)) })
    expect(tools.dataset.running).toBeUndefined()
    expect(tools.dataset.minimized).toBeUndefined()
  })

  it('draws every field the app sent: image, dot badge, disabled, and a stack item’s description', () => {
    const { onCommand } = mount({
      chrome: {
        notes: chrome([
          { type: 'item', id: 'p', label: 'Paint', image: 'data:image/png;base64,AA', badge: '', running: false, focused: false, minimized: false },
          { type: 'item', id: 'off', label: 'Off', disabled: true, running: false, focused: false, minimized: false },
          { type: 'stack', id: 'more', label: 'More', items: [{ type: 'item', id: 'm', label: 'Mixer', description: 'Levels', running: false, focused: false, minimized: false }] },
        ]),
      },
    })
    const paint = screen.getByRole('button', { name: 'Paint' })
    expect(paint.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AA')
    expect(paint.querySelector('.desk-shell-dot')).toBeTruthy()
    // No image: the label's initial stands in.
    expect(screen.getByRole('button', { name: 'Off' }).textContent).toContain('O')
    expect((screen.getByRole('button', { name: 'Off' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Off' }))
    expect(onCommand).not.toHaveBeenCalled()
    // A stack comes with a picture of its own (here its initial), so it is drawn item-sized, not as a 2×2 preview.
    expect(screen.getByRole('button', { name: 'More' }).hasAttribute('data-preview')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByText('Levels')).toBeTruthy()
  })

  it('draws an empty dock for an app that has sent nothing yet', () => {
    mount({ current: 'mail' })
    expect(within(screen.getByRole('toolbar', { name: 'Mail dock' })).queryAllByRole('button')).toHaveLength(0)
  })
})

describe('the switcher', () => {
  it('lists every workspace in order, marking the current one', () => {
    mount()
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    expect(buttons.map(b => b.textContent)).toEqual(['Notes', 'Garage', 'Mail'])
    expect(buttons[0]!.getAttribute('aria-current')).toBe('true')
    expect(buttons[1]!.getAttribute('aria-current')).toBeNull()
    expect(buttons[2]!.dataset.state).toBe('suspended')
  })

  it('switches on a click, through the overview, and not to the workspace already shown', () => {
    const { onSwitch } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    expect(onSwitch).toHaveBeenCalledWith('garage', 'zoom')
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(onSwitch).toHaveBeenCalledTimes(1)
  })

  it('slides on a click with clickSwitch="slide"', () => {
    const { onSwitch } = mount({ clickSwitch: 'slide' })
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    expect(onSwitch).toHaveBeenCalledWith('garage', 'slide')
  })

  it('is reached by Tab once, and moves with the arrow keys', () => {
    mount()
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    expect(buttons.map(b => b.tabIndex)).toEqual([0, -1, -1])
    buttons[0]!.focus()
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(buttons[1])
    fireEvent.keyDown(buttons[1]!, { key: 'End' })
    expect(document.activeElement).toBe(buttons[2])
    // Round again, as the dock's arrows go.
    fireEvent.keyDown(buttons[2]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(buttons[0])
  })

  it('stays one Tab stop after arrowing and a switch, on the workspace arrived at', () => {
    const { rerender } = mount()
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    buttons[0]!.focus()
    fireEvent.keyDown(buttons[0]!, { key: 'End' })
    expect(buttons.map(b => b.tabIndex)).toEqual([-1, -1, 0])
    rerender({ current: 'garage' })
    expect(buttons.map(b => b.tabIndex)).toEqual([-1, 0, -1])
  })

  it('can still be reached by Tab when the current workspace has gone from the list', () => {
    mount({ current: 'gone' })
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    expect(buttons.map(b => b.tabIndex)).toEqual([0, -1, -1])
    expect(buttons.some(b => b.hasAttribute('aria-current'))).toBe(false)
  })
})

describe('switcher={false}', () => {
  it('leaves the switcher out and gives its room to the apps; the keys and the overview still work', () => {
    const onInsets = vi.fn()
    const onOverview = vi.fn()
    const rect = (r: Partial<DOMRect>) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('desk-shell')) return rect({ right: 1440, bottom: 900, width: 1440, height: 900 })
      if (this.classList.contains('desk-shell-bar')) return rect({ bottom: 40, right: 1440, width: 1440, height: 40 })
      if (this.classList.contains('desk-dock')) return rect({ left: 12, right: 76, top: 300, bottom: 600, width: 64, height: 300 })
      return rect({})
    })
    try {
      const { onSwitch, rerender } = mount({ switcher: false, onInsets, onOverview, keys: switchKeys('linux') })
      expect(document.querySelector('.desk-shell-bar')).toBeNull()
      expect(screen.queryByRole('toolbar', { name: 'Workspaces' })).toBeNull()
      expect(onInsets).toHaveBeenLastCalledWith({ top: 0, left: 76, right: 0, bottom: 0 })
      fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, altKey: true })
      expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
      fireEvent.keyDown(window, { key: 'ArrowUp', metaKey: true, altKey: true })
      expect(onOverview).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByRole('button', { name: /^Workspaces:/ }))
      expect(onOverview).toHaveBeenCalledTimes(2)
      // Back on: the bar and its room return.
      act(() => rerender({ switcher: true, onInsets, onOverview, keys: switchKeys('linux') }))
      expect(screen.getByRole('toolbar', { name: 'Workspaces' })).toBeTruthy()
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 76, right: 0, bottom: 0 })
    } finally {
      spy.mockRestore()
    }
  })
})

describe('the switching keys on the shell’s page', () => {
  it('step to the next and previous workspace, and stop at the ends', () => {
    const { onSwitch, rerender } = mount({ keys: switchKeys('linux') })
    fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, altKey: true })
    expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
    fireEvent.keyDown(window, { key: 'ArrowLeft', metaKey: true, altKey: true })
    expect(onSwitch).toHaveBeenCalledTimes(1)
    rerender({ current: 'mail' })
    fireEvent.keyDown(window, { key: 'ArrowLeft', metaKey: true, altKey: true })
    expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
  })

  it('leave the switcher’s focus alone: a switching key is not an arrow to rove with', () => {
    const { onSwitch } = mount({ keys: switchKeys('linux'), current: 'mail' })
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    buttons[2]!.focus()
    // At the end there is no next workspace, so focus must not wrap round to the first.
    fireEvent.keyDown(buttons[2]!, { key: 'ArrowRight', metaKey: true, altKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttons[2])
  })

  it('open the overview with the overview key', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ keys: switchKeys('mac'), onOverview })
    fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true, altKey: true })
    expect(onOverview).toHaveBeenCalledTimes(1)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('take none with keys: null', () => {
    const { onSwitch } = mount({ keys: null })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, altKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
  })
})

describe('arriving', () => {
  it('says the arrived workspace’s title once, politely, and nothing on first showing', () => {
    const { rerender } = mount()
    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.textContent).toBe('')
    rerender({ current: 'garage' })
    expect(status.textContent).toBe('Garage')
    rerender({ current: 'garage', chrome: { ...CHROME }, workspaces: [...WORKSPACES] })
    expect(status.textContent).toBe('Garage')
  })
})

describe('the theme', () => {
  it('wears the primary’s theme', () => {
    mount({ theme: { mode: 'dark', look: 'gnome', tokens: { '--desk-accent': '#ff0000' } } })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.look).toBe('gnome')
    expect(document.documentElement.style.getPropertyValue('--desk-accent')).toBe('#ff0000')
  })
})

describe('the insets', () => {
  it('reports the room the bar and the dock take, once per change', () => {
    const onInsets = vi.fn()
    const rect = (r: Partial<DOMRect>) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('desk-shell')) return rect({ right: 1440, bottom: 900, width: 1440, height: 900 })
      if (this.classList.contains('desk-shell-bar')) return rect({ bottom: 40, right: 1440, width: 1440, height: 40 })
      if (this.classList.contains('desk-dock')) {
        if (this.dataset.side === 'right') return rect({ left: 1364, right: 1428, top: 300, bottom: 600, width: 64, height: 300 })
        if (this.dataset.side === 'bottom') return rect({ left: 400, right: 1040, top: 820, bottom: 888, width: 640, height: 68 })
        return rect({ left: 12, right: 76, top: 300, bottom: 600, width: 64, height: 300 })
      }
      return rect({})
    })
    try {
      const { rerender } = mount({ onInsets })
      expect(onInsets).toHaveBeenCalledTimes(1)
      expect(onInsets).toHaveBeenCalledWith({ top: 40, left: 76, right: 0, bottom: 0 })
      act(() => rerender({ onInsets, current: 'garage' }))
      expect(onInsets).toHaveBeenCalledTimes(1)
      // The dock moved: the room moves with it, once.
      act(() => rerender({ onInsets, current: 'garage', dockSide: 'right' }))
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 0, right: 76, bottom: 0 })
      act(() => rerender({ onInsets, current: 'garage', dockSide: 'bottom' }))
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 0, right: 0, bottom: 80 })
      expect(onInsets).toHaveBeenCalledTimes(3)
    } finally {
      spy.mockRestore()
    }
  })

  it('measures nothing for a host that asks for neither the insets nor the menu bar', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    try {
      const { rerender } = mount()
      act(() => rerender({ current: 'garage' }))
      expect(spy.mock.contexts.filter(el => (el as HTMLElement).classList.contains('desk-shell'))).toEqual([])
      expect((document.querySelector('.desk-shell') as HTMLElement).style.getPropertyValue('--desk-shell-inset-top')).toBe('')
    } finally {
      spy.mockRestore()
    }
  })
})

describe('the Workspaces button', () => {
  const name = /^Workspaces: Notes \(1 of 3\)$/

  it('stands in the bottom-left corner by default, named for where you are, and opens the overview from itself', () => {
    const onOverview = vi.fn()
    mount({ onOverview })
    const button = screen.getByRole('button', { name })
    expect(button.dataset.corner).toBe('bottom-left')
    expect(button.querySelectorAll('.desk-shell-dots > span')).toHaveLength(3)
    expect(button.querySelector('[data-current]')).toBe(button.querySelector('.desk-shell-dots > span:first-child'))
    fireEvent.click(button)
    expect(onOverview).toHaveBeenCalledWith({ x: 0, y: 0, width: 0, height: 0 })
  })

  it('at the end of the dock, is the dock’s last item, after a rule, and moves with it', () => {
    const onOverview = vi.fn()
    const { rerender } = mount({ onOverview, workspacesButton: 'dock' })
    const dock = screen.getByRole('toolbar', { name: 'Notes dock' })
    const items = within(dock).getAllByRole('button')
    expect(items.at(-1)?.getAttribute('aria-label')).toMatch(name)
    expect(dock.querySelector('.desk-dock-separator:nth-last-child(2)')).not.toBeNull()
    expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
    fireEvent.click(items.at(-1)!)
    expect(onOverview).toHaveBeenCalledWith({ x: 0, y: 0, width: 0, height: 0 })
    rerender({ onOverview, workspacesButton: 'dock', dockSide: 'bottom', current: 'mail' })
    const moved = screen.getByRole('toolbar', { name: 'Mail dock' })
    expect(moved.dataset.side).toBe('bottom')
    expect(within(moved).getAllByRole('button').at(-1)?.getAttribute('aria-label')).toBe('Workspaces: Mail (3 of 3)')
  })

  it('at the end of an empty dock, stands alone, with no rule before it', () => {
    mount({ onOverview: vi.fn(), workspacesButton: 'dock', current: 'mail' })
    const dock = screen.getByRole('toolbar', { name: 'Mail dock' })
    expect(dock.querySelector('.desk-dock-separator')).toBeNull()
    expect(within(dock).getByRole('button', { name: 'Workspaces: Mail (3 of 3)' })).toBeTruthy()
  })

  it('in a corner, takes its column into the insets, unless the dock’s room already holds it', () => {
    const onInsets = vi.fn()
    const rect = (r: Partial<DOMRect>) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('desk-shell')) return rect({ right: 1440, bottom: 900, width: 1440, height: 900 })
      if (this.classList.contains('desk-shell-bar')) return rect({ bottom: 40, right: 1440, width: 1440, height: 40 })
      if (this.classList.contains('desk-shell-workspaces')) {
        if (this.dataset.corner === 'bottom-right') return rect({ left: 1388, right: 1428, top: 848, bottom: 888, width: 40, height: 40 })
        return rect({ left: 12, right: 52, top: 848, bottom: 888, width: 40, height: 40 })
      }
      if (this.classList.contains('desk-dock')) {
        if (this.dataset.side === 'bottom') return rect({ left: 400, right: 1040, top: 820, bottom: 888, width: 640, height: 68 })
        return rect({ left: 12, right: 76, top: 300, bottom: 600, width: 64, height: 300 })
      }
      return rect({})
    })
    try {
      const { rerender } = mount({ onInsets, onOverview: vi.fn() })
      // Under a left dock, the dock's column is the wider: it holds the button.
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 76, right: 0, bottom: 0 })
      act(() => rerender({ onInsets, onOverview: vi.fn(), workspacesButton: 'bottom-right' }))
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 76, right: 52, bottom: 0 })
      // Below a bottom dock's top, the dock's room holds it.
      act(() => rerender({ onInsets, onOverview: vi.fn(), workspacesButton: 'bottom-right', dockSide: 'bottom' }))
      expect(onInsets).toHaveBeenLastCalledWith({ top: 40, left: 0, right: 0, bottom: 80 })
    } finally {
      spy.mockRestore()
    }
  })

  it('is reachable by keyboard in the dock, as its other items are', () => {
    mount({ onOverview: vi.fn(), workspacesButton: 'dock' })
    const dock = screen.getByRole('toolbar', { name: 'Notes dock' })
    const first = within(dock).getAllByRole('button')[0]!
    first.focus()
    fireEvent.keyDown(first, { key: 'End' })
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(name)
  })

  it('hides with one workspace, and with no overview to open', () => {
    mount({ onOverview: vi.fn(), workspaces: WORKSPACES.slice(0, 1) })
    expect(screen.queryByRole('button', { name: /^Workspaces:/ })).toBeNull()
    cleanup()
    mount()
    expect(screen.queryByRole('button', { name: /^Workspaces:/ })).toBeNull()
  })

  it('hides on a touch-first screen, where the overview is a gesture away', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), addEventListener() {}, removeEventListener() {} }))
    try {
      mount({ onOverview: vi.fn() })
      expect(screen.queryByRole('button', { name: /^Workspaces:/ })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('marks the current one’s place among seven dots when there are more', () => {
    const many = Array.from({ length: 13 }, (_, i): ShellWorkspace => ({ id: `w${i}`, title: `W${i}`, state: 'live' }))
    mount({ onOverview: vi.fn(), workspaces: many, current: 'w12' })
    const dots = [...document.querySelectorAll('.desk-shell-workspaces .desk-shell-dots > span')]
    expect(dots).toHaveLength(7)
    expect(dots.findIndex(d => d.hasAttribute('data-current'))).toBe(6)
    expect(screen.getByRole('button', { name: 'Workspaces: W12 (13 of 13)' })).toBeTruthy()
  })
})

describe('the Workspaces control as dots', () => {
  const dots = () => screen.getByRole('toolbar', { name: /^Workspaces: / })
  const pips = () => within(dots()).getAllByRole('button')

  it('is opt-in: the string form and { style: "button" } draw the button as before', () => {
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'bottom-right' } })
    const button = screen.getByRole('button', { name: 'Workspaces: Notes (1 of 3)' })
    expect(button.dataset.corner).toBe('bottom-right')
    expect(button.dataset.style).toBeUndefined()
    expect(document.querySelector('.desk-shell-pip')).toBeNull()
  })

  it('draws a dot for each workspace, named for it, the current one marked, in the corner asked for', () => {
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'bottom-right', style: 'dots' } })
    const row = dots()
    expect(row.getAttribute('aria-label')).toBe('Workspaces: Notes (1 of 3)')
    expect(row.dataset.corner).toBe('bottom-right')
    expect(row.dataset.style).toBe('dots')
    expect(pips().map(b => b.getAttribute('aria-label'))).toEqual(['Notes', 'Garage', 'Mail'])
    expect(pips().map(b => b.getAttribute('aria-current'))).toEqual(['true', null, null])
    // Its width, for the dock's room: the stylesheet reads the count.
    expect((document.querySelector('.desk-shell') as HTMLElement).style.getPropertyValue('--desk-shell-workspaces-count')).toBe('3')
    // Nothing else draws the button.
    expect(screen.queryByRole('button', { name: /^Workspaces:/ })).toBeNull()
  })

  it('goes to a dot’s workspace on a click; the backing, or the current pill, opens the overview from the backing', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ onOverview, workspacesButton: { style: 'dots' } })
    expect(dots().dataset.corner).toBe('bottom-left')
    fireEvent.click(within(dots()).getByRole('button', { name: 'Garage' }))
    expect(onSwitch).toHaveBeenCalledWith('garage', 'zoom')
    expect(onOverview).not.toHaveBeenCalled()
    fireEvent.click(dots())
    expect(onOverview).toHaveBeenCalledTimes(1)
    fireEvent.click(within(dots()).getByRole('button', { name: 'Notes' }))
    expect(onOverview).toHaveBeenCalledTimes(2)
    expect(onSwitch).toHaveBeenCalledTimes(1)
  })

  it('switches as the switcher does with clickSwitch="slide"', () => {
    const { onSwitch } = mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, clickSwitch: 'slide' })
    fireEvent.click(within(dots()).getByRole('button', { name: 'Mail' }))
    expect(onSwitch).toHaveBeenCalledWith('mail', 'slide')
  })

  it('is one Tab stop, moved with the arrow keys, Home and End; Enter and Space are a click', () => {
    const { rerender } = mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' } })
    expect(pips().map(b => b.tabIndex)).toEqual([0, -1, -1])
    pips()[0]!.focus()
    fireEvent.keyDown(pips()[0]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(pips()[1])
    fireEvent.keyDown(pips()[1]!, { key: 'End' })
    expect(document.activeElement).toBe(pips()[2])
    expect(pips().map(b => b.tabIndex)).toEqual([-1, -1, 0])
    fireEvent.keyDown(pips()[2]!, { key: 'Home' })
    expect(document.activeElement).toBe(pips()[0])
    // The dots are buttons, so Enter and Space click them, as the switcher's do.
    expect(pips().every(b => b.tagName === 'BUTTON' && b.getAttribute('type') === 'button')).toBe(true)
    rerender({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, current: 'mail' })
    expect(pips().map(b => b.tabIndex)).toEqual([-1, -1, 0])
    expect(dots().getAttribute('aria-label')).toBe('Workspaces: Mail (3 of 3)')
  })

  it('leaves a switching key to the page: no roving on a held modifier', () => {
    const { onSwitch } = mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, keys: switchKeys('linux'), current: 'mail' })
    pips()[2]!.focus()
    fireEvent.keyDown(pips()[2]!, { key: 'ArrowRight', metaKey: true, altKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(pips()[2])
  })

  it('draws every workspace, however many, and hides as the button does', () => {
    const many = Array.from({ length: 9 }, (_, i): ShellWorkspace => ({ id: `w${i}`, title: `W${i}`, state: 'live' }))
    mount({ onOverview: vi.fn(), workspaces: many, current: 'w8', workspacesButton: { style: 'dots' } })
    expect(pips()).toHaveLength(9)
    expect(pips()[8]!.getAttribute('aria-current')).toBe('true')
    cleanup()
    mount({ onOverview: vi.fn(), workspaces: WORKSPACES.slice(0, 1), workspacesButton: { style: 'dots' } })
    expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
    cleanup()
    mount({ workspacesButton: { style: 'dots' } })
    expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
  })

  describe('a dot’s preview', () => {
    const SNAPSHOTS = { garage: 'data:image/png;base64,GG', mail: 'data:image/png;base64,MM' }
    const peek = () => document.querySelector<HTMLElement>('.desk-shell-peek')

    it('shows the workspace’s picture and name while a dot is pointed at, and goes when it is left', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      const garage = within(dots()).getByRole('button', { name: 'Garage' })
      expect(peek()).toBeNull()
      fireEvent.pointerOver(garage)
      expect(peek()?.textContent).toBe('Garage')
      expect(peek()!.querySelector('img')!.getAttribute('src')).toBe(SNAPSHOTS.garage)
      fireEvent.pointerOut(garage)
      expect(peek()).toBeNull()
    })

    it('shows while a dot has the focus, following the arrow keys', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      act(() => pips()[1]!.focus())
      expect(peek()?.textContent).toBe('Garage')
      fireEvent.keyDown(pips()[1]!, { key: 'ArrowRight' })
      expect(peek()?.textContent).toBe('Mail')
      expect(peek()!.querySelector('img')!.getAttribute('src')).toBe(SNAPSHOTS.mail)
      act(() => pips()[2]!.blur())
      expect(peek()).toBeNull()
    })

    it('is only a picture: hidden from assistive tech, named by the dot, an <img> that can’t be dragged, and nothing else', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Mail' }))
      const card = peek()!
      expect(card.getAttribute('aria-hidden')).toBe('true')
      // The name is the dot's own label; the card repeats it for the eye only.
      expect(within(dots()).getByRole('button', { name: 'Mail' })).toBeTruthy()
      expect(card.textContent).toBe('Mail')
      const image = card.querySelector('img')!
      expect(image.getAttribute('alt')).toBe('')
      expect(image.getAttribute('draggable')).toBe('false')
      // No frame, no link, no control: a picture and the title.
      expect(card.querySelectorAll('iframe, a, button, input, video, object, embed')).toHaveLength(0)
      expect([...card.children].map(child => child.tagName)).toEqual(['IMG'])
    })

    it('goes to the workspace it shows on a click, as its dot does, with the dot keeping the focus', () => {
      const onOverview = vi.fn()
      const { onSwitch } = mount({ onOverview, workspacesButton: { style: 'dots' }, snapshots: { ...SNAPSHOTS, notes: 'data:image/png;base64,NN' }, clickSwitch: 'slide' })
      act(() => pips()[1]!.focus())
      // A press on the card leaves the focus on the dot, so the card is still there for the click.
      expect(fireEvent.mouseDown(peek()!)).toBe(false)
      expect(document.activeElement).toBe(pips()[1])
      fireEvent.click(peek()!.querySelector('img')!)
      expect(onSwitch).toHaveBeenCalledWith('garage', 'slide')
      expect(onOverview).not.toHaveBeenCalled()
      // The current workspace's card opens the overview from the dots, as its pill does.
      act(() => pips()[0]!.focus())
      fireEvent.click(peek()!)
      expect(onSwitch).toHaveBeenCalledTimes(1)
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('closes as the pointer leaves its dot, and a pointer over the card of a focused dot leaves it shown', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      const garage = within(dots()).getByRole('button', { name: 'Garage' })
      fireEvent.pointerOver(garage)
      const card = peek()!
      // Off the dot towards its card: the card closes at once, and nothing brings it back.
      fireEvent.pointerOut(garage, { relatedTarget: card })
      expect(peek()).toBeNull()
      act(() => pips()[2]!.focus())
      fireEvent.pointerOver(peek()!)
      fireEvent.pointerOut(peek()!)
      expect(peek()?.textContent).toBe('Mail')
    })

    it('shows nothing for a workspace with no picture, nor with none at all', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Notes' }))
      expect(peek()).toBeNull()
      cleanup()
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' } })
      fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Garage' }))
      act(() => pips()[2]!.focus())
      expect(peek()).toBeNull()
    })

    it('follows the workspaces the host passes: a dot gone takes its card with it, and a renamed one shows its new name', () => {
      const { rerender } = mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Garage' }))
      expect(peek()?.textContent).toBe('Garage')
      rerender({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS, workspaces: WORKSPACES.map(w => (w.id === 'garage' ? { ...w, title: 'Workshop' } : w)) })
      expect(peek()?.textContent).toBe('Workshop')
      // Gone while pointed at: its dot leaves with no pointer leaving it.
      rerender({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS, workspaces: WORKSPACES.filter(w => w.id !== 'garage') })
      expect(peek()).toBeNull()
    })

    it('leaves a dot with no picture its name as a tooltip, as an icon in a toolbar has', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
      expect(pips().map(b => b.getAttribute('title'))).toEqual(['Notes', null, null])
      cleanup()
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS, dockSide: 'bottom' })
      expect(pips().map(b => b.getAttribute('title'))).toEqual(['Notes', 'Garage', 'Mail'])
      // The switcher's workspaces show their names already.
      expect(within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button').some(b => b.hasAttribute('title'))).toBe(false)
    })

    it('shows none beside a bottom dock, where the apps’ views would cover it', () => {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS, dockSide: 'bottom' })
      fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Garage' }))
      expect(peek()).toBeNull()
    })

    it('shows none where it would cover the dock beside it, as a side dock in a short window', () => {
      // A left dock centred in a short window reaches down into the column above the dots.
      let dockBottom = 260
      const box = (top: number, bottom: number) => ({ x: 12, y: top, top, bottom, left: 12, right: 76, width: 64, height: bottom - top, toJSON: () => ({}) })
      const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('desk-dock')) return box(100, dockBottom)
        if (this.classList.contains('desk-shell-peek')) return box(240, 300)
        return box(0, 0)
      })
      try {
        mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: SNAPSHOTS })
        fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Garage' }))
        expect(peek()?.style.visibility).toBe('hidden')
        fireEvent.pointerOut(within(dots()).getByRole('button', { name: 'Garage' }))
        // With room above the dots, it shows.
        dockBottom = 200
        fireEvent.pointerOver(within(dots()).getByRole('button', { name: 'Mail' }))
        expect(peek()?.style.visibility).toBe('')
      } finally {
        rect.mockRestore()
      }
    })

    it('is the dots’ only: the switcher shows none', () => {
      mount({ onOverview: vi.fn(), snapshots: SNAPSHOTS })
      const garage = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getByRole('button', { name: 'Garage' })
      fireEvent.pointerOver(garage)
      act(() => garage.focus())
      expect(peek()).toBeNull()
    })
  })

  it('in the dock, where a dock item can’t hold buttons, is the button', () => {
    // The types refuse it; a host in plain JavaScript gets the button.
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'dock', style: 'dots' } as unknown as WorkspacesButton })
    expect(document.querySelector('.desk-shell-pip')).toBeNull()
    expect(within(screen.getByRole('toolbar', { name: 'Notes dock' })).getAllByRole('button').at(-1)?.getAttribute('aria-label')).toBe('Workspaces: Notes (1 of 3)')
  })
})

describe('the menu bar', () => {
  const HOST_MENUS: readonly HostMenu[] = [
    {
      id: 'host',
      label: 'Host',
      items: [
        { type: 'item', id: 'about', label: 'About This Host' },
        { type: 'separator' },
        { type: 'item', id: 'quit', label: 'Quit', shortcut: 'mod+q' },
      ],
    },
  ]
  const withMenus = (menus: DeskChrome['menus']): DeskChrome => ({ ...chrome([]), menus })
  // An app's menus, or its status menus, with only these titles.
  const named = (labels: string[]) => withMenus(labels.map((label, i) => ({ id: `m${i}`, label, items: [] })))
  const labelled = (labels: string[]) => withMenus(labels.map((label, i) => ({ id: `s${i}`, label, status: true, items: [] })))
  const BAR_CHROME: Record<string, DeskChrome> = {
    notes: withMenus([
      { id: 'app', label: 'Notes', primary: true, items: [{ type: 'item', id: 'app:0:New Note', label: 'New Note', shortcut: 'mod+n' }] },
      {
        id: 'edit',
        label: 'Edit',
        items: [
          { type: 'header', label: 'Text' },
          { type: 'item', id: 'edit:1:Bold', label: 'Bold', checked: true, shortcut: 'mod+b' },
          { type: 'item', id: 'edit:2:Italic', label: 'Italic', checked: false },
          { type: 'separator' },
          { type: 'item', id: 'edit:4:Paste', label: 'Paste', enabled: false, detail: 'Nothing copied' },
        ],
      },
      { id: 'sync', label: 'Sync, 3 waiting', status: true, icon: 'bell', badge: '3', items: [{ type: 'item', id: 'sync:0:Sync Now', label: 'Sync now' }] },
    ]),
    garage: withMenus([
      { id: 'app', label: 'Garage', primary: true, items: [{ type: 'item', id: 'app:0:Rides', label: 'Rides' }] },
      { id: 'mic', label: 'Microphone on', status: true, icon: 'mic', items: [{ type: 'item', id: 'mic:0:Mute', label: 'Mute' }] },
    ]),
  }

  function bar(overrides: Partial<HostShellProps> = {}) {
    const log: string[] = []
    const onCommand = vi.fn((app: string, target: string, id: string) => void log.push(`command ${app} ${target} ${id}`))
    const onHostMenu = vi.fn((id: string) => void log.push(`host ${id}`))
    const onMenuBarClose = vi.fn((reason: string) => void log.push(`close ${reason}`))
    const ref = createRef<HostShellHandle>()
    const props: HostShellProps = {
      workspaces: WORKSPACES,
      current: 'notes',
      chrome: BAR_CHROME,
      onSwitch: vi.fn(),
      onCommand,
      menuBar: true,
      hostMenus: HOST_MENUS,
      onHostMenu,
      onMenuBarClose,
      menuBarSearch: <input aria-label="Search everything" />,
      ref,
      ...overrides,
    }
    const view = render(<HostShell {...props} />)
    return { log, onCommand, onHostMenu, onMenuBarClose, ref, rerender: (more: Partial<HostShellProps>) => view.rerender(<HostShell {...props} {...more} />) }
  }
  const menubar = () => screen.getByRole('menubar')
  const titles = () => within(menubar()).getAllByRole('menuitem').map(t => t.getAttribute('aria-label') ?? t.textContent)
  const title = (name: string) => within(menubar()).getByRole('menuitem', { name })
  const row = (name: string) => within(screen.getByRole('menu')).getByText(name).closest('[role^="menuitem"]') as HTMLElement
  const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init })

  it('draws the host’s menus, the front app’s, the search, then the front app’s status before the primary’s', () => {
    const { rerender } = bar()
    // The primary in front: its status menus once.
    expect(titles()).toEqual(['Host', 'Notes', 'Edit', 'Notes: Sync, 3 waiting'])
    // Only the host's first menu is bold: an app's own menu, bold in its own bar, is not here.
    expect(title('Host').dataset.emphasis).toBe('true')
    expect(title('Notes').dataset.emphasis).toBeUndefined()
    act(() => rerender({ current: 'garage' }))
    expect(titles()).toEqual(['Host', 'Garage', 'Garage: Microphone on', 'Notes: Sync, 3 waiting'])
    // The search between the menus and the status menus, which open from their trailing edge.
    const search = screen.getByRole('textbox', { name: 'Search everything' })
    expect(title('Garage').compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(search.compareDocumentPosition(title('Garage: Microphone on')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(title('Garage: Microphone on').closest('.desk-menubar-slot')?.getAttribute('data-align')).toBe('end')
    expect(title('Garage').closest('.desk-menubar-slot')?.getAttribute('data-align')).toBeNull()
    // In place of the switcher, which a host asking for both doesn't get.
    expect(screen.queryByRole('toolbar', { name: 'Workspaces' })).toBeNull()
  })

  it('draws a status menu’s icon and badge, named by its label', () => {
    bar()
    const sync = title('Notes: Sync, 3 waiting')
    expect(sync.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(sync.querySelector('.desk-menubar-badge')?.textContent).toBe('3')
    expect(sync.querySelector('.desk-menubar-badge')?.getAttribute('aria-hidden')).toBe('true')
    // A menu with neither is its label.
    expect(title('Edit').getAttribute('aria-label')).toBeNull()
  })

  it('changes the app’s menus as the front app changes, and closes a menu of the one that left', () => {
    const { rerender, onMenuBarClose } = bar()
    fireEvent.click(title('Edit'))
    expect(screen.getByRole('menu')).toBeTruthy()
    act(() => rerender({ current: 'garage' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onMenuBarClose).toHaveBeenCalledExactlyOnceWith('away')
    expect(titles()).toContain('Garage')
    expect(titles()).not.toContain('Edit')
  })

  it('shows the host’s menus and the primary’s status before the front app has sent its chrome, and the app’s once it has', () => {
    const { rerender } = bar({ current: 'mail' })
    expect(titles()).toEqual(['Host', 'Notes: Sync, 3 waiting'])
    const mail = withMenus([{ id: 'app', label: 'Mail', primary: true, items: [] }, { id: 'unread', label: 'Unread, 2', status: true, badge: '2', items: [] }])
    act(() => rerender({ current: 'mail', chrome: { ...BAR_CHROME, mail } }))
    expect(titles()).toEqual(['Host', 'Mail', 'Mail: Unread, 2', 'Notes: Sync, 3 waiting'])
    // Down again (null): back to the host's and the primary's.
    act(() => rerender({ current: 'mail', chrome: { ...BAR_CHROME, mail: null } }))
    expect(titles()).toEqual(['Host', 'Notes: Sync, 3 waiting'])
  })

  it('asks the host for a host menu’s item, and nothing of the apps', () => {
    const { onHostMenu, onCommand } = bar()
    fireEvent.click(title('Host'))
    fireEvent.click(row('About This Host'))
    expect(onHostMenu).toHaveBeenCalledExactlyOnceWith('about')
    expect(onCommand).not.toHaveBeenCalled()
  })

  it('sends an app’s item to the workspace whose menu it was: the front app’s, or the primary’s status', () => {
    const { onCommand, onHostMenu, rerender } = bar({ current: 'garage' })
    fireEvent.click(title('Garage'))
    fireEvent.click(row('Rides'))
    expect(onCommand).toHaveBeenLastCalledWith('garage', 'menu', 'app:0:Rides')
    fireEvent.click(title('Garage: Microphone on'))
    fireEvent.click(row('Mute'))
    expect(onCommand).toHaveBeenLastCalledWith('garage', 'menu', 'mic:0:Mute')
    fireEvent.click(title('Notes: Sync, 3 waiting'))
    fireEvent.click(row('Sync now'))
    expect(onCommand).toHaveBeenLastCalledWith('notes', 'menu', 'sync:0:Sync Now')
    act(() => rerender({ current: 'notes' }))
    fireEvent.click(title('Notes'))
    fireEvent.click(row('New Note'))
    expect(onCommand).toHaveBeenLastCalledWith('notes', 'menu', 'app:0:New Note')
    expect(onHostMenu).not.toHaveBeenCalled()
  })

  it('draws an item’s check, shortcut, detail, header, separator and disabled state as the in-app bar does, and binds no keys', () => {
    const { onCommand, onHostMenu } = bar()
    fireEvent.click(title('Edit'))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Bold/ }).getAttribute('aria-checked')).toBe('true')
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Italic/ }).getAttribute('aria-checked')).toBe('false')
    expect(row('Bold').querySelector('.desk-menu-shortcut')?.textContent).toMatch(/B$/)
    expect(menu.querySelector('.desk-menu-header')?.textContent).toBe('Text')
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(1)
    expect(row('Paste').getAttribute('aria-disabled')).toBe('true')
    expect(row('Paste').querySelector('.desk-menu-detail')?.textContent).toBe('Nothing copied')
    fireEvent.click(row('Paste'))
    expect(onCommand).not.toHaveBeenCalled()
    fireEvent.click(title('Edit'))
    // Shown only: the keys are the apps' and the host's.
    for (const k of ['b', 'n', 'q']) {
      fireEvent.keyDown(window, { key: k, ctrlKey: true })
      fireEvent.keyDown(window, { key: k, metaKey: true })
    }
    expect(onCommand).not.toHaveBeenCalled()
    expect(onHostMenu).not.toHaveBeenCalled()
  })

  it('says why its menus closed: after the choice has gone, on Escape, and when the person went elsewhere', () => {
    const { log, onMenuBarClose } = bar()
    fireEvent.click(title('Host'))
    fireEvent.click(row('About This Host'))
    expect(log).toEqual(['host about', 'close choice'])
    fireEvent.click(title('Notes'))
    fireEvent.click(row('New Note'))
    expect(log.slice(2)).toEqual(['command notes menu app:0:New Note', 'close choice'])
    // Opened with the pointer: Escape is done with it.
    fireEvent.click(title('Edit'))
    key('Escape')
    expect(onMenuBarClose).toHaveBeenLastCalledWith('escape')
    // So is a click on its open title.
    fireEvent.click(title('Edit'))
    fireEvent.click(title('Edit'))
    expect(log.slice(4)).toEqual(['close escape', 'close escape'])
    // A press elsewhere, or the window losing focus.
    fireEvent.click(title('Edit'))
    fireEvent.pointerDown(document.body)
    fireEvent.click(title('Edit'))
    fireEvent.blur(window)
    expect(log.slice(6)).toEqual(['close away', 'close away'])
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('takes the keyboard from focusMenuBar() as Tab would, back to the title on Escape and then out, once', () => {
    const { ref, onMenuBarClose, log } = bar()
    act(() => ref.current?.focusMenuBar())
    expect(document.activeElement).toBe(title('Host'))
    expect(title('Host').tabIndex).toBe(0)
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Notes'))
    key('End')
    expect(document.activeElement).toBe(title('Notes: Sync, 3 waiting'))
    key('Home')
    key('ArrowRight')
    key('ArrowDown')
    expect(title('Notes').getAttribute('aria-expanded')).toBe('true')
    key('ArrowRight')
    // Typeahead and Home/End in the menu, skipping what can't be chosen.
    key('i')
    expect(document.getElementById(screen.getByRole('menu').getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Italic')
    key('End')
    expect(document.getElementById(screen.getByRole('menu').getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Italic')
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(title('Edit'))
    expect(onMenuBarClose).not.toHaveBeenCalled()
    key('Escape')
    expect(document.activeElement).not.toBe(title('Edit'))
    expect(log).toEqual(['close escape'])
    // Back in, and Tab out.
    act(() => ref.current?.focusMenuBar())
    key('ArrowDown')
    key('Tab')
    expect(log).toEqual(['close escape', 'close away'])
    // A choice from the keyboard: the item first, then the close, once.
    act(() => ref.current?.focusMenuBar())
    key('ArrowDown')
    key('Enter')
    expect(log.slice(2)).toEqual(['host about', 'close choice'])
    expect(document.activeElement).not.toBe(title('Host'))
  })

  it('gives the focus up after focusMenuBar(), not to what the page had before', () => {
    const { ref } = bar()
    // A control of the host's own, on the page beside the shell.
    const field = document.body.appendChild(document.createElement('input'))
    try {
      act(() => field.focus())
      act(() => title('Host').focus())
      key('Escape')
      expect(document.activeElement).toBe(field)
      // The person works in an app's view, then asks for the bar from there.
      act(() => title('Host').focus())
      act(() => ref.current?.focusMenuBar())
      key('Escape')
      expect(document.activeElement).not.toBe(field)
    } finally {
      field.remove()
    }
  })

  it('opens the menu under the pointer once one is open', () => {
    bar()
    fireEvent.click(title('Host'))
    fireEvent.pointerEnter(title('Edit'), { pointerType: 'mouse' })
    expect(title('Edit').getAttribute('aria-expanded')).toBe('true')
  })

  it('is inert while the overview shows, opening nothing and taking no focus', () => {
    const { ref, onMenuBarClose } = bar()
    fireEvent.click(title('Edit'))
    const pose = { zoom: 1, centre: 0, fog: 1, opacity: 1 }
    const overview = render(<HostOverview workspaces={WORKSPACES} current="notes" request={null} pose={pose} onArrive={() => {}} />)
    expect(menubar().hasAttribute('inert')).toBe(true)
    // Still drawn.
    expect(titles()).toEqual(['Host', 'Notes', 'Edit', 'Notes: Sync, 3 waiting'])
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onMenuBarClose).toHaveBeenCalledExactlyOnceWith('away')
    act(() => ref.current?.focusMenuBar())
    expect(menubar().contains(document.activeElement)).toBe(false)
    overview.unmount()
    expect(menubar().hasAttribute('inert')).toBe(false)
    act(() => ref.current?.focusMenuBar())
    expect(document.activeElement).toBe(title('Host'))
  })

  it('reports its height as the insets’ top, and sets --desk-shell-top as it does with the switcher', () => {
    const onInsets = vi.fn()
    const rect = (r: Partial<DOMRect>) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('desk-shell')) return rect({ right: 1440, bottom: 900, width: 1440, height: 900 })
      if (this.classList.contains('desk-shell-menubar')) return rect({ bottom: 32, right: 1440, width: 1440, height: 32 })
      if (this.classList.contains('desk-dock')) return rect({ left: 12, right: 76, top: 300, bottom: 600, width: 64, height: 300 })
      return rect({})
    })
    try {
      // Set on the shell for its open ground (shell.css), whether or not the host asks for them.
      const inset = () => Object.fromEntries(['top', 'left', 'right', 'bottom'].map(edge => [edge, (menubar().closest('.desk-shell') as HTMLElement).style.getPropertyValue(`--desk-shell-inset-${edge}`)]))
      bar()
      expect(inset()).toEqual({ top: '32px', left: '76px', right: '0px', bottom: '0px' })
      cleanup()
      const { rerender } = bar({ onInsets })
      expect(onInsets).toHaveBeenLastCalledWith({ top: 32, left: 76, right: 0, bottom: 0 })
      expect(inset()).toEqual({ top: '32px', left: '76px', right: '0px', bottom: '0px' })
      expect(menubar().classList).toContain('desk-shell-menubar')
      // A look is drawn by the CSS at one height (shellStylesheet): the room the bar takes stays, and is not said again.
      for (const look of ['gnome', 'windows', 'mac'] as const) act(() => rerender({ onInsets, theme: { mode: 'dark', look, tokens: {} } }))
      expect(onInsets).toHaveBeenCalledOnce()
      // Off: the switcher and its room, as before.
      act(() => rerender({ onInsets, menuBar: false }))
      expect(screen.queryByRole('menubar')).toBeNull()
      expect(screen.getByRole('toolbar', { name: 'Workspaces' })).toBeTruthy()
    } finally {
      spy.mockRestore()
    }
  })

  describe('telling the host a menu shows', () => {
    // Each call, and whether a menu was drawn as it came.
    function told(overrides: Partial<HostShellProps> = {}) {
      const opened: string[] = []
      const shell = bar({ onMenuBarOpenChange: open => void opened.push(`${open} ${screen.queryByRole('menu') ? 'drawn' : 'none'}`), ...overrides })
      const onMenuBarOpenChange = (open: boolean) => {
        shell.log.push(`open ${open}`)
        opened.push(`${open} ${screen.queryByRole('menu') ? 'drawn' : 'none'}`)
      }
      shell.rerender({ onMenuBarOpenChange })
      return { ...shell, opened, again: (more: Partial<HostShellProps>) => shell.rerender({ onMenuBarOpenChange, ...more }) }
    }

    it('says open before the first menu is drawn, nothing between titles, and closed before onMenuBarClose', () => {
      const { log, opened } = told()
      fireEvent.click(title('Host'))
      expect(opened).toEqual(['true none'])
      expect(screen.getByRole('menu')).toBeTruthy()
      // Moving along, by pointer or by key, is still a menu showing.
      fireEvent.pointerEnter(title('Edit'), { pointerType: 'mouse' })
      key('ArrowRight')
      key('ArrowLeft')
      expect(title('Edit').getAttribute('aria-expanded')).toBe('true')
      expect(opened).toEqual(['true none'])
      fireEvent.click(row('Bold'))
      expect(opened).toEqual(['true none', 'false drawn'])
      expect(log).toEqual(['open true', 'open false', 'command notes menu edit:1:Bold', 'close choice'])
    })

    it('marks the shell while a menu shows, so its ground clears over the apps, with or without onMenuBarOpenChange', () => {
      const { rerender } = bar()
      const shell = () => menubar().closest('.desk-shell')!
      expect(shell().hasAttribute('data-menu-open')).toBe(false)
      fireEvent.click(title('Edit'))
      expect(shell().hasAttribute('data-menu-open')).toBe(true)
      fireEvent.pointerEnter(title('Host'), { pointerType: 'mouse' })
      expect(shell().hasAttribute('data-menu-open')).toBe(true)
      key('Escape')
      expect(shell().hasAttribute('data-menu-open')).toBe(false)
      const onMenuBarOpenChange = vi.fn()
      act(() => rerender({ onMenuBarOpenChange }))
      fireEvent.click(title('Edit'))
      expect(shell().hasAttribute('data-menu-open')).toBe(true)
      fireEvent.pointerDown(document.body)
      expect(shell().hasAttribute('data-menu-open')).toBe(false)
      expect(onMenuBarOpenChange.mock.calls).toEqual([[true], [false]])
    })

    it('says closed on Escape, a click elsewhere, the front app changing, the overview and unmounting', () => {
      const { log, again } = told()
      const cycle = (close: () => void) => {
        log.length = 0
        fireEvent.click(title('Edit'))
        close()
        expect(screen.queryByRole('menu')).toBeNull()
        return log.filter(line => line.startsWith('open') || line.startsWith('close'))
      }
      expect(cycle(() => key('Escape'))).toEqual(['open true', 'open false', 'close escape'])
      expect(cycle(() => fireEvent.pointerDown(document.body))).toEqual(['open true', 'open false', 'close away'])
      expect(cycle(() => act(() => again({ current: 'garage' })))).toEqual(['open true', 'open false', 'close away'])
      act(() => again({ current: 'notes' }))
      log.length = 0
      fireEvent.click(title('Edit'))
      const view = render(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={{}} request={{ kind: 'open' }} insets={{ top: 0, right: 0, bottom: 0, left: 0 }} onWantCapture={async () => ''} onArrive={vi.fn()} onDismiss={vi.fn()} />)
      expect(log).toEqual(['open true', 'open false', 'close away'])
      view.unmount()
      log.length = 0
      fireEvent.click(title('Edit'))
      cleanup()
      expect(log).toEqual(['open true', 'open false'])
    })
  })

  it('sets the host’s menus apart: the first in bold, then a rule; neither without host menus', () => {
    const { rerender } = bar({ hostMenus: [...HOST_MENUS, { id: 'window', label: 'Window', items: [] }] })
    expect(title('Host').dataset.emphasis).toBe('true')
    expect(title('Window').dataset.emphasis).toBeUndefined()
    const rule = within(menubar()).getByRole('separator')
    expect(rule.getAttribute('aria-orientation')).toBe('vertical')
    expect(title('Window').compareDocumentPosition(rule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(rule.compareDocumentPosition(title('Notes')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    act(() => rerender({ hostMenus: [] }))
    expect(within(menubar()).queryByRole('separator')).toBeNull()
    expect(titles()).toEqual(['Notes', 'Edit', 'Notes: Sync, 3 waiting'])
  })

  it('leaves out an app’s menu named like one of the host’s, however it is written, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const alike = ['Host', 'HOST', '  host  ', 'Ｈｏｓｔ', 'Ho\u200bst', '\u2066Host\u2069', '\u202eHost', 'H\u00adost', '\ufeffHost']
    const { rerender } = bar({ chrome: { ...BAR_CHROME, garage: named([...alike, 'Hostel', 'Ho st']) }, current: 'garage' })
    expect(titles()).toEqual(['Host', 'Hostel', 'Ho st', 'Notes: Sync, 3 waiting'])
    expect(warn).toHaveBeenCalledTimes(alike.length)
    expect(warn.mock.calls[1]?.[0]).toContain('Garage')
    expect(warn.mock.calls[1]?.[0]).toContain('"HOST"')
    // Drawn again: said already.
    act(() => rerender({ chrome: { ...BAR_CHROME, garage: named([...alike]) } }))
    expect(warn).toHaveBeenCalledTimes(alike.length)
    // Spaces inside a title count as one.
    act(() => rerender({ hostMenus: [{ id: 'go', label: 'Go  To', items: [] }], chrome: { ...BAR_CHROME, garage: named(['go to', 'Go\tTo', 'GoTo']) } }))
    expect(titles()).toEqual(['Go  To', 'GoTo', 'Notes: Sync, 3 waiting'])
    warn.mockRestore()
  })

  it('leaves out an app’s menu whose title mixes letters from different alphabets within a word, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // Cyrillic Н and о, and Cyrillic і, among Latin letters.
    const mixed = ['\u041d\u043est', 'F\u0456le']
    const { rerender } = bar({ chrome: { ...BAR_CHROME, garage: named([...mixed, 'Файл', 'Αρχείο', 'File Файл', 'café']) }, current: 'garage' })
    expect(titles()).toEqual(['Host', 'Файл', 'Αρχείο', 'File Файл', 'café', 'Notes: Sync, 3 waiting'])
    expect(warn).toHaveBeenCalledTimes(mixed.length)
    expect(warn.mock.calls[1]?.[0]).toContain('Garage')
    expect(warn.mock.calls[1]?.[0]).toContain(`"${mixed[1]}"`)
    act(() => rerender({ chrome: { ...BAR_CHROME, garage: named(mixed) } }))
    expect(warn).toHaveBeenCalledTimes(mixed.length)
    warn.mockRestore()
  })

  it('lets the front app’s titles give way, each with its whole name, and keeps the rest of the bar as it is', () => {
    const long = 'A title far longer than a title should be'.repeat(24)
    bar({ chrome: { ...BAR_CHROME, notes: withMenus([{ id: 'long', label: long, items: [] }, ...(BAR_CHROME.notes?.menus ?? [])]) } })
    const giving = title(long)
    expect(giving.closest('.desk-menubar-yield')).toBeTruthy()
    expect(giving.querySelector('.desk-menubar-text')?.textContent).toBe(long)
    expect(giving.title).toBe(long)
    expect(title('Edit').title).toBe('Edit')
    // The host's menus and the status stay out of it.
    expect(title('Host').closest('.desk-menubar-yield')).toBeNull()
    expect(title('Host').title).toBe('')
    expect(title('Notes: Sync, 3 waiting').closest('.desk-menubar-yield')).toBeNull()
  })

  it('names each status menu with its app’s title, the front app’s and the primary’s', () => {
    bar({ current: 'garage' })
    for (const name of ['Garage: Microphone on', 'Notes: Sync, 3 waiting']) {
      expect(title(name).getAttribute('aria-label')).toBe(name)
      expect(title(name).title).toBe(name)
    }
  })

  it('draws the microphone icons for the primary only; another app’s is its label, with its badge', () => {
    const mic = (label: string): DeskChrome['menus'][number] => ({ id: 'mic', label, status: true, icon: 'mic-off', badge: '2', items: [] })
    const { rerender } = bar({ current: 'garage', chrome: { notes: withMenus([mic('Muted, 2 missed')]), garage: withMenus([mic('Muted, 2 calls')]) } })
    const primary = title('Notes: Muted, 2 missed')
    expect(primary.querySelector('svg')).toBeTruthy()
    expect(primary.querySelector('.desk-menubar-badge')?.textContent).toBe('2')
    const other = title('Garage: Muted, 2 calls')
    expect(other.querySelector('svg')).toBeNull()
    expect(other.textContent).toBe('Muted, 2 calls2')
    expect(other.querySelector('.desk-menubar-badge')?.textContent).toBe('2')
    // Its other icons are drawn.
    act(() => rerender({ chrome: { notes: withMenus([]), garage: withMenus([{ id: 'bell', label: 'Alerts, 2', status: true, icon: 'bell', badge: '2', items: [] }]) } }))
    expect(title('Garage: Alerts, 2').querySelector('svg')).toBeTruthy()
    expect(title('Garage: Alerts, 2').querySelector('.desk-menubar-badge')?.textContent).toBe('2')
  })

  it('shows at most three of another app’s status menus, giving way and capped, says so once, and every one of the primary’s', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const many = (app: string, n: number) => withMenus(Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: `${app} ${i + 1}`, status: true, items: [] })))
    const { rerender } = bar({ current: 'garage', chrome: { notes: many('Note', 6), garage: many('Ride', 5) } })
    const status = (app: string, n: number) => Array.from({ length: n }, (_, i) => `${app}: ${app === 'Notes' ? 'Note' : 'Ride'} ${i + 1}`)
    expect(titles()).toEqual(['Host', ...status('Garage', 3), ...status('Notes', 6)])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('Garage')
    // The front app's give way, their text capped as its other titles; the primary's never do.
    for (const name of status('Garage', 3)) {
      expect(title(name).closest('.desk-menubar-slot')?.hasAttribute('data-yield')).toBe(true)
      expect(title(name).querySelector('.desk-menubar-text')?.textContent).toBe(name.slice('Garage: '.length))
    }
    for (const name of status('Notes', 6)) {
      expect(title(name).closest('.desk-menubar-slot')?.hasAttribute('data-yield')).toBe(false)
      expect(title(name).querySelector('.desk-menubar-text')).toBeNull()
    }
    act(() => rerender({ chrome: { notes: many('Note', 6), garage: many('Ride', 7) } }))
    expect(warn).toHaveBeenCalledTimes(1)
    // The primary in front: its status menus are the primary's, all of them.
    act(() => rerender({ current: 'notes' }))
    expect(titles()).toEqual(['Host', ...status('Notes', 6)])
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('leaves out another app’s status menu with a picture in its label, says so once, and keeps the primary’s', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { rerender } = bar({ current: 'garage', chrome: { notes: labelled(['🎤']), garage: labelled(['🎤 Live', '🔔', 'Live 3', 'Mail']) } })
    expect(titles()).toEqual(['Host', 'Garage: Live 3', 'Garage: Mail', 'Notes: 🎤'])
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toContain('"🎤 Live"')
    expect(warn.mock.calls[1]?.[0]).toContain('"🔔"')
    act(() => rerender({ chrome: { notes: labelled(['🎤']), garage: labelled(['🎤 Live', '🔔']) } }))
    expect(warn).toHaveBeenCalledTimes(2)
    // Nor in its badge, drawn beside the label; the primary's may.
    const badged = (label: string): DeskChrome['menus'] => [{ id: 's', label, status: true, badge: '🎤', items: [] }]
    act(() => rerender({ chrome: { notes: withMenus(badged('Calls')), garage: withMenus(badged('Live')) } }))
    expect(titles()).toEqual(['Host', 'Notes: Calls'])
    expect(warn).toHaveBeenCalledTimes(3)
    warn.mockRestore()
  })

  it('keeps the symbols that are ordinarily text (© ® ™ ‼ ⁉) in another app’s status menu, unless asked for as pictures', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // ™ with U+FE0F is drawn as a picture; 🎙 (U+1F399) with none is still a microphone.
    bar({ current: 'garage', chrome: { notes: labelled(['Calls']), garage: labelled(['Acme™ Sync', '© Notes', '™️', '\u{1f399}']) } })
    expect(titles()).toEqual(['Host', 'Garage: Acme™ Sync', 'Garage: © Notes', 'Notes: Calls'])
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toContain('"™️"')
    expect(warn.mock.calls[1]?.[0]).toContain('"\u{1f399}"')
    warn.mockRestore()
  })

  it('leaves out flags and keycaps in another app’s status menu, as pictures, and keeps plain letters and digits', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // A flag is a pair of Regional Indicators; a keycap is a digit with U+20E3 (here with U+FE0F too).
    bar({ current: 'garage', chrome: { notes: labelled(['Calls']), garage: labelled(['\u{1f1e6}\u{1f1fa}', '1\ufe0f\u20e3', '1', 'AU']) } })
    // Neither counts toward the three.
    expect(titles()).toEqual(['Host', 'Garage: 1', 'Garage: AU', 'Notes: Calls'])
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toContain('"\u{1f1e6}\u{1f1fa}"')
    expect(warn.mock.calls[1]?.[0]).toContain('"1\ufe0f\u20e3"')
    warn.mockRestore()
  })

  it('draws another app’s ordinary menu as its label: no icon, no badge', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const garage = withMenus([
      { id: 'alerts', label: 'Alerts', icon: 'bell', badge: '3', items: [] },
      // A picture in a badge that is not drawn leaves the menu shown.
      { id: 'bells', label: 'Bells', badge: '🔔', items: [] },
    ])
    bar({ current: 'garage', chrome: { ...BAR_CHROME, garage } })
    expect(titles()).toEqual(['Host', 'Alerts', 'Bells', 'Notes: Sync, 3 waiting'])
    const alerts = title('Alerts')
    expect(alerts.querySelector('svg')).toBeNull()
    expect(alerts.querySelector('.desk-menubar-badge')).toBeNull()
    expect(alerts.textContent).toBe('Alerts')
    expect(title('Bells').textContent).toBe('Bells')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('leaves out another app’s status menus with pictures or mixing alphabets before capping it at three', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    bar({ current: 'garage', chrome: { notes: labelled(['Calls']), garage: labelled(['🔔 Ring', 'One', 'R\u0456ng', '🎤 Talk', 'Two', 'Three', 'Four']) } })
    expect(titles()).toEqual(['Host', 'Garage: One', 'Garage: Two', 'Garage: Three', 'Notes: Calls'])
    // The cap was said already, earlier in this file: said once.
    expect(warn.mock.calls.map(c => String(c[0]))).toEqual([expect.stringContaining('"🔔 Ring"'), expect.stringContaining('"R\u0456ng"'), expect.stringContaining('"🎤 Talk"')])
    warn.mockRestore()
  })

  it('keeps another app’s status menus named like the host’s, and leaves out its status label mixing alphabets within a word, said once; the primary’s are kept', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { rerender } = bar({ current: 'garage', chrome: { notes: labelled(['Host', 'F\u0456le']), garage: labelled(['Host', 'St\u0430tus', 'Файл', 'Mail Почта']) } })
    expect(titles()).toEqual(['Host', 'Garage: Host', 'Garage: Файл', 'Garage: Mail Почта', 'Notes: Host', 'Notes: F\u0456le'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('"St\u0430tus"')
    expect(warn.mock.calls[0]?.[0]).toContain('alphabets')
    act(() => rerender({ current: 'garage', chrome: { notes: labelled(['Host']), garage: labelled(['St\u0430tus']) } }))
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('leaves out another app’s ordinary menu with a picture in its title, says so once, and keeps text symbols', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const garage = named(['🔔 Alerts', '\u{1f1e6}\u{1f1fa}', 'Acme™', 'File'])
    const { rerender } = bar({ current: 'garage', chrome: { ...BAR_CHROME, garage } })
    expect(titles()).toEqual(['Host', 'Acme™', 'File', 'Notes: Sync, 3 waiting'])
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toContain('Garage')
    expect(warn.mock.calls[0]?.[0]).toContain('"🔔 Alerts"')
    expect(warn.mock.calls[1]?.[0]).toContain('"\u{1f1e6}\u{1f1fa}"')
    act(() => rerender({ chrome: { ...BAR_CHROME, garage: named(['🔔 Alerts', '\u{1f1e6}\u{1f1fa}']) } }))
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('keeps the icon, badge and pictures of the primary’s ordinary menus when it is in front', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const notes = withMenus([
      { id: 'alerts', label: 'Alerts', icon: 'bell', badge: '3', items: [] },
      { id: 'au', label: '\u{1f1e6}\u{1f1fa}', items: [] },
      { id: 'bell', label: '🔔 Alerts', items: [] },
    ])
    bar({ chrome: { ...BAR_CHROME, notes } })
    expect(titles()).toEqual(['Host', 'Alerts', '\u{1f1e6}\u{1f1fa}', '🔔 Alerts'])
    const alerts = title('Alerts')
    expect(alerts.querySelector('svg')).toBeTruthy()
    expect(alerts.querySelector('.desk-menubar-badge')?.textContent).toBe('3')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  describe('the bold host menu', () => {
    const hostMenus = (...marked: boolean[]): HostMenu[] => marked.map((primary, i) => ({ id: `m${i}`, label: `Host ${i}`, ...(primary ? { primary } : {}), items: [] }))
    const bold = () => within(menubar()).getAllByRole('menuitem').filter(t => t.dataset.emphasis === 'true').map(t => t.textContent)

    it('is the one marked primary, wherever it stands', () => {
      bar({ hostMenus: hostMenus(false, true, false) })
      expect(bold()).toEqual(['Host 1'])
    })

    it('is the first when none is marked', () => {
      bar({ hostMenus: hostMenus(false, false) })
      expect(bold()).toEqual(['Host 0'])
    })

    it('is only the first marked when several are', () => {
      bar({ hostMenus: hostMenus(false, true, true) })
      expect(bold()).toEqual(['Host 1'])
    })

    it('is never an app’s, even one marked primary', () => {
      bar({ hostMenus: hostMenus(false, true) })
      expect(title('Notes').dataset.emphasis).toBeUndefined()
      expect(bold()).toEqual(['Host 1'])
    })
  })

  describe('drawing what shownMenus gives', () => {
    // A crowded bar: host names, mixed alphabets, pictures, marks, the microphone and more than three status menus.
    const CROWDED: Record<string, DeskChrome> = {
      notes: withMenus([
        { id: 'app', label: 'Notes', primary: true, items: [] },
        { id: 'alerts', label: 'Alerts', icon: 'bell', badge: '4', items: [] },
        { id: 'pic', label: '🔔 Ring', items: [] },
        { id: 'win', label: 'WINDOW', items: [] },
        { id: 's0', label: 'Muted', status: true, icon: 'mic-off', badge: '1', items: [] },
        { id: 's1', label: 'Sync', status: true, icon: 'bell', items: [] },
        { id: 's2', label: 'Busy 🔴', status: true, items: [] },
      ]),
      garage: withMenus([
        { id: 'app', label: 'Garage', primary: true, items: [] },
        { id: 'host', label: 'ｗｉｎｄｏｗ', items: [] },
        { id: 'mixed', label: 'T\u043eols', items: [] },
        { id: 'pic', label: 'Lifts 🚗', items: [] },
        { id: 'marks', label: 'Bays', icon: 'bell', badge: '2', items: [] },
        { id: 'view', label: 'View', items: [] },
        { id: 's0', label: 'Recording', status: true, icon: 'mic', badge: '9', items: [] },
        { id: 's1', label: 'Bad 🚨', status: true, items: [] },
        { id: 's2', label: 'Queue', status: true, icon: 'bell', badge: '✅', items: [] },
        { id: 's3', label: 'L\u0456fts', status: true, items: [] },
        { id: 's4', label: 'Doors', status: true, icon: 'gear', badge: '3', items: [] },
        { id: 's5', label: 'Lights', status: true, items: [] },
        { id: 's6', label: 'Fans', status: true, items: [] },
      ]),
    }
    const HOSTS: readonly HostMenu[] = [
      { id: 'host', label: 'Host', items: [] },
      { id: 'window', label: 'Window', primary: true, items: [] },
    ]
    const asData = (menus: readonly ShownMenu[]) =>
      menus.map(({ id, name, menu }) => ({ id, name, emphasis: menu.primary === true, icon: menu.icon !== undefined, badge: menu.badge ?? null }))
    const asDrawn = () =>
      within(menubar()).getAllByRole('menuitem').map(t => ({
        id: t.id.replace(/^.*-title-/, ''),
        name: t.getAttribute('aria-label') ?? t.textContent,
        emphasis: t.dataset.emphasis === 'true',
        icon: t.querySelector('svg') !== null,
        badge: t.querySelector('.desk-menubar-badge')?.textContent ?? null,
      }))

    it.each(['garage', 'notes'])('draws, title by title, the lists it gives with %s in front', current => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      bar({ current, chrome: CROWDED, hostMenus: HOSTS })
      const shown = shownMenus(CROWDED, { workspaces: WORKSPACES, current, hostMenus: HOSTS })
      const data = [...shown.host, ...shown.app, ...shown.appStatus, ...shown.status]
      expect(asDrawn()).toEqual(asData(data))
      // Every rule had something to do.
      expect(data.length).toBeLessThan(HOSTS.length + (CROWDED[current]?.menus.length ?? 0) + (current === 'notes' ? 0 : 3))
      warn.mockRestore()
    })

    it('says each menu left out once, whether the bar or the host asked first', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const garage = named(['Win\u0434ow once'])
      shownMenus({ ...BAR_CHROME, garage }, { workspaces: WORKSPACES, current: 'garage', hostMenus: HOST_MENUS })
      expect(warn).toHaveBeenCalledTimes(1)
      bar({ current: 'garage', chrome: { ...BAR_CHROME, garage } })
      expect(warn).toHaveBeenCalledTimes(1)
      warn.mockRestore()
    })
  })

  it('changes nothing with menuBar left false: no bar, the host’s menus ignored, focusMenuBar() a no-op', () => {
    const ref = createRef<HostShellHandle>()
    mount({ hostMenus: HOST_MENUS, menuBarSearch: <input aria-label="Search everything" />, ref })
    expect(screen.queryByRole('menubar')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('toolbar', { name: 'Workspaces' })).toBeTruthy()
    act(() => ref.current?.focusMenuBar())
    expect(document.activeElement).toBe(document.body)
  })
})
