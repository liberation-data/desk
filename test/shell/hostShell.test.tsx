// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeskChrome } from '../../src/core/index.js'
import { HostShell, switchKeys } from '../../src/shell/index.js'
import type { HostShellProps, ShellWorkspace } from '../../src/shell/index.js'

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
