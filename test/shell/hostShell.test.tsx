// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { createRef, StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeskChrome, HostMenu } from '../../src/core/index.js'
import { HostOverview, HostShell, shownMenus, switchKeys, workspaceMenuItems } from '../../src/shell/index.js'
import { openOverview, overviewPhase } from '../../src/shell/HostOverview.js'
import { heldFrames } from './heldFrames.js'
import { createPinchFeed } from '../../src/shell/pinch.js'
import type { HostShellHandle, HostShellProps, OverviewRequest, ShellWorkspace, ShownMenu, WorkspacesButton } from '../../src/shell/index.js'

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
  // As an app's own dock draws a stack (#227): its members' pictures, 2×2, in a tile the size of an item's.
  it('draws a stack whose members have pictures as their 2×2 preview, and its own picture only when none has one', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    const member = (id: string, image?: string) => ({ type: 'item' as const, id, label: id.toUpperCase(), running: false, focused: false, minimized: false, ...(image ? { image } : {}) })
    mount({
      current: 'garage',
      chrome: {
        garage: chrome([
          { type: 'stack', id: 'tools', label: 'Tools', image: PNG, items: ['a', 'b', 'c', 'd', 'e'].map(id => member(id, PNG)) },
          { type: 'stack', id: 'plain', label: 'Plain', image: PNG, items: [member('f'), member('g')] },
          // A picture only past the four the preview shows: the preview would be initials, so the stack's own picture.
          { type: 'stack', id: 'late', label: 'Late', image: PNG, items: [member('h'), member('i'), member('j'), member('k'), member('l', PNG)] },
        ]),
      },
    })
    const dock = screen.getByRole('toolbar', { name: 'Garage dock' })
    const tools = within(dock).getByRole('button', { name: 'Tools' })
    expect(tools.hasAttribute('data-preview')).toBe(true)
    expect(tools.querySelectorAll('.desk-dock-preview img')).toHaveLength(4)
    const plain = within(dock).getByRole('button', { name: 'Plain' })
    expect(plain.hasAttribute('data-preview')).toBe(false)
    expect(plain.querySelector('.desk-dock-icon img')?.getAttribute('src')).toBe(PNG)
    const late = within(dock).getByRole('button', { name: 'Late' })
    expect(late.hasAttribute('data-preview')).toBe(false)
    expect(late.querySelector('.desk-dock-icon img')?.getAttribute('src')).toBe(PNG)
  })

  // A member's '' is no picture (it draws its initial), so it does not take the stack's own picture away.
  it('keeps a stack\'s own picture when its members\' images are empty', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    const member = (id: string) => ({ type: 'item' as const, id, label: id.toUpperCase(), image: '', running: false, focused: false, minimized: false })
    mount({ current: 'garage', chrome: { garage: chrome([{ type: 'stack', id: 'blank', label: 'Blank', image: PNG, items: [member('a'), member('b')] }]) } })
    const blank = within(screen.getByRole('toolbar', { name: 'Garage dock' })).getByRole('button', { name: 'Blank' })
    expect(blank.hasAttribute('data-preview')).toBe(false)
    expect(blank.querySelector('.desk-dock-icon img')?.getAttribute('src')).toBe(PNG)
  })

  // A stack mixing members with pictures and without: the others' initials sit in ~10px cells, sized to the tile
  // at the smallest text, one line high, rather than the lead size (16px), which would spill over the cells beside them.
  it('draws a member without a picture in a stack\'s preview as its initial, sized to the cell', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    const member = (id: string, image?: string) => ({ type: 'item' as const, id, label: id.toUpperCase(), running: false, focused: false, minimized: false, ...(image ? { image } : {}) })
    mount({ current: 'garage', chrome: { garage: chrome([{ type: 'stack', id: 'mixed', label: 'Mixed', items: [member('a', PNG), member('b')] }]) } })
    const mixed = within(screen.getByRole('toolbar', { name: 'Garage dock' })).getByRole('button', { name: 'Mixed' })
    expect(mixed.hasAttribute('data-preview')).toBe(true)
    expect(mixed.querySelector('.desk-dock-preview > span > .desk-shell-initial')?.textContent).toBe('B')
    const css = readFileSync('src/css/shell.css', 'utf8')
    const at = css.indexOf('.desk-dock-preview .desk-shell-initial {')
    expect(at).toBeGreaterThan(css.indexOf('.desk-shell-initial {'))
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/font-size: var\(--desk-text-caption\);[\s\S]*line-height: 1;/)
  })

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

  // An empty name from the app is no name (desk#566): the label names and tips the item, and a stack member's contents name it.
  it('names and tips an item by its label when the app sent an empty name', async () => {
    mount({
      chrome: {
        notes: chrome([
          { type: 'item', id: 'p', label: 'Paint', name: '', running: false, focused: false, minimized: false },
          { type: 'stack', id: 'more', label: 'More', items: [{ type: 'item', id: 'm', label: 'Mixer', name: '', running: false, focused: false, minimized: false }] },
        ]),
      },
    })
    const paint = screen.getByRole('button', { name: 'Paint' })
    expect(paint.getAttribute('aria-label')).toBe('Paint')
    expect(paint.querySelector('.desk-dock-tip')?.textContent).toBe('Paint')
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect((await screen.findByRole('button', { name: 'Mixer' })).hasAttribute('aria-label')).toBe(false)
  })

  it('draws an empty dock for an app that has sent nothing yet', () => {
    mount({ current: 'mail' })
    expect(within(screen.getByRole('toolbar', { name: 'Mail dock' })).queryAllByRole('button')).toHaveLength(0)
  })

  describe('telling the host a stack shows', () => {
    const shell = () => screen.getByRole('toolbar', { name: 'Garage dock' }).closest('.desk-shell')!
    let painted: ReturnType<typeof heldFrames>
    beforeEach(() => void (painted = heldFrames()))
    afterEach(() => vi.unstubAllGlobals())

    it('says open as a stack opens and closed as it closes, marking the shell meanwhile, with or without onDockStackOpenChange', () => {
      const { rerender } = mount({ current: 'garage' })
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      expect(screen.getByText('Lift')).toBeTruthy()
      expect(shell().hasAttribute('data-stack-open')).toBe(true)
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      expect(shell().hasAttribute('data-stack-open')).toBe(false)
      const onDockStackOpenChange = vi.fn()
      act(() => rerender({ onDockStackOpenChange }))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      expect(shell().hasAttribute('data-stack-open')).toBe(true)
      painted()
      expect(onDockStackOpenChange.mock.calls).toEqual([[true]])
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      expect(shell().hasAttribute('data-stack-open')).toBe(false)
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false]])
    })

    it('says closed once an item is chosen, on a click away, and on unmounting with a stack open', () => {
      const onDockStackOpenChange = vi.fn()
      const { onCommand } = mount({ current: 'garage', onDockStackOpenChange })
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      fireEvent.click(screen.getByText('Lift'))
      expect(onCommand).toHaveBeenCalled()
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false]])
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      fireEvent.pointerDown(document.body)
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false], [true], [false]])
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      cleanup()
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false], [true], [false], [true], [false]])
    })

    it('says closed when the front app changes under an open stack', () => {
      const onDockStackOpenChange = vi.fn()
      const { rerender } = mount({ current: 'garage', onDockStackOpenChange })
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      act(() => rerender({ current: 'notes' }))
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false]])
      expect(screen.getByRole('toolbar', { name: 'Notes dock' }).closest('.desk-shell')!.hasAttribute('data-stack-open')).toBe(false)
    })

    it('closes the stack and says so when the arriving app has a stack of the same id', () => {
      const onDockStackOpenChange = vi.fn()
      const other = chrome([{ type: 'stack', id: 'tools', label: 'Pens', items: [{ type: 'item', id: 'p1', label: 'Quill', running: false, focused: false, minimized: false }] }])
      const { rerender } = mount({ current: 'garage', chrome: { ...CHROME, notes: other }, onDockStackOpenChange })
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      act(() => rerender({ current: 'notes' }))
      expect(screen.queryByText('Quill')).toBeNull()
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false]])
    })

    it('closes the stack when the front app goes and the next, at its place, has a stack of the same id', () => {
      const onDockStackOpenChange = vi.fn()
      const other = chrome([{ type: 'stack', id: 'tools', label: 'Pens', items: [{ type: 'item', id: 'p1', label: 'Quill', running: false, focused: false, minimized: false }] }])
      const { rerender } = mount({ current: 'garage', chrome: { ...CHROME, mail: other }, onDockStackOpenChange })
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      painted()
      // The garage closes: the mail moves up to its place as it comes to the front.
      act(() => rerender({ workspaces: WORKSPACES.filter(w => w.id !== 'garage'), current: 'mail' }))
      expect(screen.queryByText('Quill')).toBeNull()
      expect(onDockStackOpenChange.mock.calls).toEqual([[true], [false]])
    })
  })

  // A dock item's tip and the magnified item reach past the dock's room, under a host's apps' views: hover says so (#216).
  describe('telling the host the dock is hovered', () => {
    const dock = () => screen.getByRole('toolbar', { name: 'Notes dock' })
    const shell = () => dock().closest('.desk-shell')!
    /*
     * jsdom matches no :focus-visible, so the browser's choice is played here: focus that arrives by the keyboard
     * is visible, and focus a pointer gives is not.
     */
    let keyboard = false
    const matches = Element.prototype.matches
    let painted: ReturnType<typeof heldFrames>
    beforeEach(() => {
      keyboard = false
      painted = heldFrames()
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
        return selector === ':focus-visible' ? keyboard && this === document.activeElement : matches.call(this, selector)
      })
    })
    afterEach(() => {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    /*
     * The pointer moving from one element to another, as a browser says it: out of the one and over the other, each
     * naming the other. React draws enter and leave from these, so a move along the dock leaves nothing.
     */
    const move = (from: Element, to: Element) => {
      fireEvent.pointerOut(from, { relatedTarget: to, pointerType: 'mouse' })
      fireEvent.pointerOver(to, { relatedTarget: from, pointerType: 'mouse' })
    }

    it('says hovered as the pointer comes over the dock and not as it leaves, once, however it moves along it', () => {
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange })
      const notebook = screen.getByRole('button', { name: 'Notebook' })
      const search = screen.getByRole('button', { name: 'Search' })
      move(document.body, notebook)
      painted()
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      expect(shell().hasAttribute('data-dock-hover')).toBe(true)
      // Item to item, over the separator and the dock's own gaps between them: still the dock.
      move(notebook, dock())
      move(dock(), dock().querySelector('.desk-dock-separator')!)
      move(dock().querySelector('.desk-dock-separator')!, search)
      move(search, search.querySelector('.desk-dock-badge')!)
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      move(search.querySelector('.desk-dock-badge')!, shell())
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
      expect(shell().hasAttribute('data-dock-hover')).toBe(false)
      move(shell(), search)
      painted()
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false], [true]])
    })

    it('marks the shell without onDockHoverChange too, and takes no touch for a hover', () => {
      mount()
      fireEvent.pointerEnter(dock(), { pointerType: 'touch' })
      expect(shell().hasAttribute('data-dock-hover')).toBe(false)
      fireEvent.pointerEnter(dock(), { pointerType: 'mouse' })
      expect(shell().hasAttribute('data-dock-hover')).toBe(true)
      fireEvent.pointerLeave(dock(), { pointerType: 'mouse' })
      expect(shell().hasAttribute('data-dock-hover')).toBe(false)
    })

    it('says hovered while keyboard focus is on one of its items, once along the arrow keys, and not once it leaves', async () => {
      const user = userEvent.setup()
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange, switcher: false })
      keyboard = true
      await user.tab()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Notebook' }))
      painted()
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      expect(shell().hasAttribute('data-dock-hover')).toBe(true)
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search' }))
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      await user.tab()
      expect(dock().contains(document.activeElement)).toBe(false)
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
      expect(shell().hasAttribute('data-dock-hover')).toBe(false)
    })

    it('says nothing for focus that is not focus-visible, as a click gives', () => {
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange })
      act(() => screen.getByRole('button', { name: 'Notebook' }).focus())
      painted()
      expect(onDockHoverChange).not.toHaveBeenCalled()
      expect(shell().hasAttribute('data-dock-hover')).toBe(false)
    })

    it('stays hovered while either holds, and says not hovered only when neither does', async () => {
      const user = userEvent.setup()
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange, switcher: false })
      keyboard = true
      await user.tab()
      painted()
      move(document.body, screen.getByRole('button', { name: 'Search' }))
      move(screen.getByRole('button', { name: 'Search' }), document.body)
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      act(() => (document.activeElement as HTMLElement).blur())
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
    })

    // A browser fires no blur for a focused element taken out of the page, so the dock checks after it changes.
    // (The shell puts the focus on the new front app's dock (#276): here it has none to take it.)
    it('says not hovered when the focused item goes, as the front app changes, with focus on nothing', async () => {
      const user = userEvent.setup()
      const onDockHoverChange = vi.fn()
      const { rerender } = mount({ onDockHoverChange, switcher: false })
      keyboard = true
      await user.tab()
      painted()
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      rerender({ onDockHoverChange, switcher: false, current: 'garage', chrome: { notes: CHROME.notes } })
      const garage = screen.getByRole('toolbar', { name: 'Garage dock' })
      expect(garage.contains(document.activeElement)).toBe(false)
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
      expect(garage.closest('.desk-shell')!.hasAttribute('data-dock-hover')).toBe(false)
    })

    // A finger on a touch screen beside a trackpad: the trackpad's pointer is still over the dock.
    it('keeps a pointer’s hover through a touch on the dock', () => {
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange })
      fireEvent.pointerEnter(dock(), { pointerType: 'mouse' })
      fireEvent.pointerEnter(dock(), { pointerType: 'touch' })
      fireEvent.pointerLeave(dock(), { pointerType: 'touch' })
      painted()
      expect(onDockHoverChange.mock.calls).toEqual([[true]])
      fireEvent.pointerLeave(dock(), { pointerType: 'mouse' })
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
    })

    // Nothing of glass opens over the apps for a tip, so the host's picture of them is not drawn.
    it('draws no backdrop and no frost for a hover', () => {
      mount({ backdrop: { src: 'data:image/png;base64,AA', x: 0, y: 0, width: 10, height: 10 } })
      fireEvent.pointerEnter(dock(), { pointerType: 'mouse' })
      expect(shell().hasAttribute('data-dock-hover')).toBe(true)
      expect(shell().hasAttribute('data-frost')).toBe(false)
      expect(shell().querySelector('.desk-shell-backdrop')).toBeNull()
    })

    it('says not hovered when the shell goes while the dock is hovered', () => {
      const onDockHoverChange = vi.fn()
      mount({ onDockHoverChange })
      move(document.body, screen.getByRole('button', { name: 'Notebook' }))
      painted()
      cleanup()
      expect(onDockHoverChange.mock.calls).toEqual([[true], [false]])
    })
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

  // It shares the dock's roving (desk#603): along the row, Left and Right follow the line.
  it('moves to the next workspace on Left in a right-to-left page', () => {
    document.documentElement.dir = 'rtl'
    try {
      mount()
      const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
      buttons[0]!.focus()
      fireEvent.keyDown(buttons[0]!, { key: 'ArrowLeft' })
      expect(document.activeElement).toBe(buttons[1])
      fireEvent.keyDown(buttons[1]!, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(buttons[0])
    } finally {
      document.documentElement.removeAttribute('dir')
    }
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
      fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, ctrlKey: true })
      expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
      fireEvent.keyDown(window, { key: 'ArrowUp', metaKey: true, ctrlKey: true })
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
    fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, ctrlKey: true })
    expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
    fireEvent.keyDown(window, { key: 'ArrowLeft', metaKey: true, ctrlKey: true })
    expect(onSwitch).toHaveBeenCalledTimes(1)
    rerender({ current: 'mail' })
    fireEvent.keyDown(window, { key: 'ArrowLeft', metaKey: true, ctrlKey: true })
    expect(onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
  })

  it('leave the switcher’s focus alone: a switching key is not an arrow to rove with', () => {
    const { onSwitch } = mount({ keys: switchKeys('linux'), current: 'mail' })
    const buttons = within(screen.getByRole('toolbar', { name: 'Workspaces' })).getAllByRole('button')
    buttons[2]!.focus()
    // At the end there is no next workspace, so focus must not wrap round to the first.
    fireEvent.keyDown(buttons[2]!, { key: 'ArrowRight', metaKey: true, ctrlKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttons[2])
  })

  it('open the overview with the overview key', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ keys: switchKeys('mac'), onOverview })
    fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true, metaKey: true })
    expect(onOverview).toHaveBeenCalledTimes(1)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('take the platform’s defaults with keys left out: Ctrl+⌘ on a Mac, GNOME’s Super+Ctrl on Linux (#221)', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    try {
      const mac = mount()
      fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, altKey: true })
      expect(mac.onSwitch).not.toHaveBeenCalled()
      fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
      expect(mac.onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
      cleanup()
      platform.mockReturnValue('Linux x86_64')
      const linux = mount()
      fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, altKey: true })
      expect(linux.onSwitch).not.toHaveBeenCalled()
      fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
      expect(linux.onSwitch).toHaveBeenLastCalledWith('garage', 'slide')
    } finally {
      platform.mockRestore()
    }
  })

  it('tell the host each one pressed here, for it to stop hinting them (#225)', () => {
    const onSwitchKey = vi.fn()
    const onOverview = vi.fn()
    mount({ keys: switchKeys('linux'), onSwitchKey, onOverview })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
    fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true, metaKey: true })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true })
    expect(onSwitchKey.mock.calls).toEqual([['next'], ['overview']])
  })

  it('go from where the person is now, to the host’s latest handlers, after the shell is drawn again (#225)', () => {
    const { onSwitch, rerender } = mount({ keys: switchKeys('linux') })
    const later = vi.fn()
    const onOverview = vi.fn()
    rerender({ keys: switchKeys('linux'), current: 'garage', onSwitch: later, onOverview })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
    fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true, metaKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(later).toHaveBeenCalledExactlyOnceWith('mail', 'slide')
    expect(onOverview).toHaveBeenCalledTimes(1)
  })

  it('keep one window listener when the host passes a new onSwitchKey each render, and call the latest (#225)', () => {
    const add = vi.spyOn(window, 'addEventListener')
    try {
      const first = vi.fn()
      const { rerender } = mount({ keys: switchKeys('linux'), onSwitchKey: first })
      const keydowns = () => add.mock.calls.filter(([type]) => type === 'keydown').length
      const before = keydowns()
      const latest = vi.fn()
      rerender({ onSwitchKey: vi.fn() })
      rerender({ onSwitchKey: latest })
      expect(keydowns()).toBe(before)
      fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
      expect(latest).toHaveBeenCalledExactlyOnceWith('next')
      expect(first).not.toHaveBeenCalled()
    } finally {
      add.mockRestore()
    }
  })

  it('take none with keys: null', () => {
    const { onSwitch } = mount({ keys: null })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
    expect(onSwitch).not.toHaveBeenCalled()
  })
})

/*
 * The keys while the overview is open (#276): the shell passes them to it, rather than switching under it or asking
 * for another; and a dock's roving leaves them be.
 */
describe('the switching keys with the overview open', () => {
  const chord = { ctrlKey: true, metaKey: true }
  function Host({ keys, onSwitch = vi.fn(), onOverview = vi.fn(), onSwitchKey, overviewKeys }: { keys?: HostShellProps['keys']; onSwitch?: HostShellProps['onSwitch']; onOverview?: () => void; onSwitchKey?: HostShellProps['onSwitchKey']; overviewKeys?: HostShellProps['keys'] }) {
    const [current, setCurrent] = useState('notes')
    const [request, setRequest] = useState<OverviewRequest | null>(null)
    return (
      <>
        <HostShell workspaces={WORKSPACES} current={current} chrome={CHROME} onCommand={vi.fn()} {...(keys === undefined ? {} : { keys })} {...(onSwitchKey ? { onSwitchKey } : {})}
          // A host that switches whenever asked: the shell must not ask while the overview is open.
          onSwitch={(to, how) => (onSwitch(to, how), setCurrent(to))}
          onOverview={() => (onOverview(), setRequest({ kind: 'open' }))} />
        <HostOverview workspaces={WORKSPACES} current={current} request={request} reducedMotion {...(overviewKeys === undefined ? {} : { keys: overviewKeys })} onArrive={id => (setCurrent(id), setRequest(null))} />
      </>
    )
  }
  const overview = () => screen.queryByRole('dialog', { name: 'Overview' })
  const focused = () => document.activeElement?.getAttribute('aria-label')
  const isOpen = () => waitFor(() => expect(focused()).toBe('Notes'), { timeout: 2000 })
  const closed = () => waitFor(() => expect(overview()).toBeNull(), { timeout: 2000 })
  const press = (key: string, held: object = chord) => fireEvent.keyDown(document.activeElement ?? window, { key, ...held })

  it('open it with ↑, move in it with ← and →, and close it with ↑ again, switching nothing under it', async () => {
    const onSwitch = vi.fn()
    const onOverview = vi.fn()
    const onSwitchKey = vi.fn()
    render(<Host keys={switchKeys('linux')} onSwitch={onSwitch} onOverview={onOverview} onSwitchKey={onSwitchKey} />)
    fireEvent.keyDown(window, { key: 'ArrowUp', ...chord })
    await isOpen()
    press('ArrowRight')
    expect(focused()).toBe('Garage')
    press('ArrowRight')
    press('ArrowLeft')
    expect(focused()).toBe('Garage')
    press('ArrowUp')
    await closed()
    expect(onSwitch).not.toHaveBeenCalled()
    expect(onOverview).toHaveBeenCalledTimes(1)
    // Arrived on the highlighted one, said as any arrival is.
    expect(screen.getAllByRole('status').map(s => s.textContent)).toContain('Garage')
    // Every key told, so the host stops hinting them.
    expect(onSwitchKey.mock.calls).toEqual([['overview'], ['next'], ['next'], ['previous'], ['overview']])
    // Closed, the keys switch again.
    fireEvent.keyDown(window, { key: 'ArrowRight', ...chord })
    expect(onSwitch).toHaveBeenCalledExactlyOnceWith('mail', 'slide')
  })

  it('go to the highlighted one when the modifiers are let go', async () => {
    const onSwitch = vi.fn()
    render(<Host keys={switchKeys('linux')} onSwitch={onSwitch} />)
    fireEvent.keyDown(window, { key: 'ArrowUp', ...chord })
    await isOpen()
    press('ArrowRight')
    press('ArrowRight')
    fireEvent.keyUp(window, { key: 'Meta', ctrlKey: true })
    await closed()
    expect(screen.getAllByRole('status').map(s => s.textContent)).toContain('Mail')
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('pass the person’s own keys on to an overview that was given others', async () => {
    const onSwitch = vi.fn()
    render(<Host keys={switchKeys('linux', 'kde')} overviewKeys={null} onSwitch={onSwitch} />)
    const kde = { ctrlKey: true, altKey: true }
    fireEvent.keyDown(window, { key: 'ArrowUp', ...kde })
    await isOpen()
    press('ArrowRight')
    expect(focused()).toBe('Notes')
    press('ArrowRight', kde)
    expect(focused()).toBe('Garage')
    press('ArrowRight', kde)
    fireEvent.keyUp(window, { key: 'Alt', ctrlKey: true })
    await closed()
    expect(screen.getAllByRole('status').map(s => s.textContent)).toContain('Mail')
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('pass on no repeat of ↑ held from opening it: no toggle, and no opening again', async () => {
    const onOverview = vi.fn()
    render(<Host keys={switchKeys('linux', 'kde')} overviewKeys={null} onOverview={onOverview} />)
    const kde = { ctrlKey: true, altKey: true }
    fireEvent.keyDown(window, { key: 'ArrowUp', ...kde })
    await isOpen()
    press('ArrowUp', { ...kde, repeat: true })
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(overview()).not.toBeNull()
    expect(onOverview).toHaveBeenCalledTimes(1)
  })

  it('switch nothing and ask for nothing while it is still moving', () => {
    const onSwitch = vi.fn()
    const onOverview = vi.fn()
    // An open asked for, still on its way in: its capture is waited for first.
    render(
      <>
        <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} keys={switchKeys('linux')} onSwitch={onSwitch} onCommand={vi.fn()} onOverview={onOverview} />
        <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'open' }} reducedMotion={false} onArrive={vi.fn()} />
      </>,
    )
    expect(overviewPhase()).toBe('moving')
    fireEvent.keyDown(window, { key: 'ArrowRight', ...chord })
    fireEvent.keyDown(window, { key: 'ArrowUp', ...chord })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(onOverview).not.toHaveBeenCalled()
  })

  it('still switch, and still ask for it, under a pose held by hand, which is a pinch (#386)', () => {
    const onSwitch = vi.fn()
    const onOverview = vi.fn()
    render(
      <>
        <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} keys={switchKeys('linux')} onSwitch={onSwitch} onCommand={vi.fn()} onOverview={onOverview} />
        <HostOverview workspaces={WORKSPACES} current="notes" request={null} pose={{ zoom: 0.5, centre: 0, fog: 0.5, opacity: 1 }} onArrive={vi.fn()} />
      </>,
    )
    expect(overviewPhase()).toBe('pinching')
    fireEvent.keyDown(window, { key: 'ArrowRight', ...chord })
    expect(onSwitch).toHaveBeenCalledExactlyOnceWith('garage', 'slide')
    fireEvent.keyDown(window, { key: 'ArrowUp', ...chord })
    expect(onOverview).toHaveBeenCalledTimes(1)
  })

  it('still switch during a pinch toward it, so the person can overrule one that never ends (#214)', () => {
    const onSwitch = vi.fn()
    const feed = createPinchFeed()
    feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
    feed.push({ type: 'pinch', phase: 'move', scale: 0.85 })
    render(
      <>
        <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} keys={switchKeys('linux')} onSwitch={onSwitch} onCommand={vi.fn()} />
        <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'pinch', feed }} reducedMotion={false} onArrive={vi.fn()} />
      </>,
    )
    expect(overviewPhase()).toBe('pinching')
    fireEvent.keyDown(window, { key: 'ArrowRight', ...chord })
    expect(onSwitch).toHaveBeenCalledExactlyOnceWith('garage', 'slide')
  })

  describe('in the dock', () => {
    const MANY = { ...CHROME, notes: chrome([1, 2, 3].map(i => ({ type: 'item' as const, id: `n${i}`, label: `Note ${i}`, running: true, focused: false, minimized: false }))) }
    const dockButtons = () => within(screen.getByRole('toolbar', { name: 'Notes dock' })).getAllByRole('button')

    it('leave the focus where it is on a dock at either side: Super+Ctrl+↑ opens the overview, Super+Ctrl+↓ is no step', () => {
      for (const dockSide of ['left', 'right'] as const) {
        const onOverview = vi.fn()
        mount({ keys: switchKeys('linux'), chrome: MANY, dockSide, onOverview })
        const [first] = dockButtons() as [HTMLElement]
        first.focus()
        fireEvent.keyDown(first, { key: 'ArrowDown', ...chord })
        expect(document.activeElement).toBe(first)
        fireEvent.keyDown(first, { key: 'ArrowUp', ...chord })
        expect(document.activeElement).toBe(first)
        expect(onOverview).toHaveBeenCalledTimes(1)
        // A plain arrow still roves.
        fireEvent.keyDown(first, { key: 'ArrowDown' })
        expect(focused()).toBe('Note 2')
        cleanup()
      }
    })

    it('leave the focus where it is on a dock along the bottom, and switch', () => {
      const onSwitch = vi.fn()
      render(<HostShell workspaces={WORKSPACES} current="notes" chrome={MANY} keys={switchKeys('linux')} dockSide="bottom" onSwitch={onSwitch} onCommand={vi.fn()} />)
      const [first] = dockButtons() as [HTMLElement]
      first.focus()
      fireEvent.keyDown(first, { key: 'ArrowLeft', ...chord })
      expect(document.activeElement).toBe(first)
      fireEvent.keyDown(first, { key: 'ArrowRight', ...chord })
      expect(document.activeElement).toBe(first)
      expect(onSwitch).toHaveBeenCalledExactlyOnceWith('garage', 'slide')
      fireEvent.keyDown(first, { key: 'ArrowRight' })
      expect(focused()).toBe('Note 2')
    })

    it('put the focus on the new front workspace’s dock when the item that had it went with the old one', () => {
      const { rerender } = mount({ keys: switchKeys('linux'), chrome: MANY, dockSide: 'bottom' })
      const [, second] = dockButtons() as [HTMLElement, HTMLElement]
      second.focus()
      fireEvent.keyDown(second, { key: 'ArrowRight', ...chord })
      rerender({ keys: switchKeys('linux'), chrome: MANY, dockSide: 'bottom', current: 'garage' })
      // The garage's dock has only its Tools stack: its first item, and the dock's one Tab stop.
      const tools = within(screen.getByRole('toolbar', { name: 'Garage dock' })).getByRole('button', { name: 'Tools' })
      expect(document.activeElement).toBe(tools)
      expect(tools.tabIndex).toBe(0)
    })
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

  it('says the switching keys in its tooltip, under its name, and nothing of them with keys: null (#225)', () => {
    const onOverview = vi.fn()
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    try {
      const { rerender } = mount({ onOverview, keys: switchKeys('linux', 'kde') })
      const button = screen.getByRole('button', { name })
      expect(button.title).toBe('Workspaces: Notes (1 of 3)\nCtrl+Alt+↑ to see all · Ctrl+Alt+← → to switch')
      rerender({ keys: null })
      expect(button.title).toBe('Workspaces: Notes (1 of 3)')
    } finally {
      platform.mockRestore()
    }
  })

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

  it('at the end of the dock, keeps focus as the front app changes, as a switching key pressed on it does', () => {
    const { rerender } = mount({ onOverview: vi.fn(), workspacesButton: 'dock' })
    within(screen.getByRole('toolbar', { name: 'Notes dock' })).getByRole('button', { name }).focus()
    act(() => rerender({ onOverview: vi.fn(), workspacesButton: 'dock', current: 'garage' }))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Workspaces: Garage (2 of 3)')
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

describe('the Workspaces control as dots (#193: one control)', () => {
  const control = () => screen.getByRole('button', { name: /^Workspaces: / })
  const pips = () => [...control().querySelectorAll<HTMLElement>('.desk-shell-pip')]

  it('is opt-in: the string form and { style: "button" } draw the button as before', () => {
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'bottom-right' } })
    const button = screen.getByRole('button', { name: 'Workspaces: Notes (1 of 3)' })
    expect(button.dataset.corner).toBe('bottom-right')
    expect(button.dataset.style).toBeUndefined()
    expect(document.querySelector('.desk-shell-pip')).toBeNull()
  })

  it('is one button, named for where you are, with a dot for each workspace and the current one marked', () => {
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'bottom-right', style: 'dots' } })
    const button = control()
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-label')).toBe('Workspaces: Notes (1 of 3)')
    // Its name, then the switching keys (#225).
    expect(button.title.split('\n')[0]).toBe('Workspaces: Notes (1 of 3)')
    expect(button.dataset.corner).toBe('bottom-right')
    expect(button.dataset.style).toBe('dots')
    expect(pips().map(p => p.hasAttribute('data-current'))).toEqual([true, false, false])
    // The dots only show where you are: hidden from assistive tech, nothing in them to press or focus.
    expect(button.querySelector('.desk-shell-pips')?.getAttribute('aria-hidden')).toBe('true')
    expect(button.querySelectorAll('button, [tabindex]')).toHaveLength(0)
    expect(screen.queryByRole('toolbar', { name: /^Workspaces: / })).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Workspaces:/ })).toHaveLength(1)
    // Its width, for the dock's room: the stylesheet reads the count.
    expect((document.querySelector('.desk-shell') as HTMLElement).style.getPropertyValue('--desk-shell-workspaces-count')).toBe('3')
  })

  it('opens the overview from itself on a click anywhere on it, a dot included, and switches nowhere by itself', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ onOverview, workspacesButton: { style: 'dots' } })
    expect(control().dataset.corner).toBe('bottom-left')
    fireEvent.click(pips()[1]!)
    fireEvent.click(control())
    expect(onOverview).toHaveBeenCalledTimes(2)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('is one Tab stop, and leaves the arrows to the overview (Enter is in the wired tests)', () => {
    const onOverview = vi.fn()
    const { onSwitch } = mount({ onOverview, workspacesButton: { style: 'dots' } })
    expect(control().tabIndex).toBe(0)
    control().focus()
    fireEvent.keyDown(control(), { key: 'ArrowRight' })
    expect(onSwitch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(control())
  })

  it('follows the current workspace in its name and its pill', () => {
    const { rerender } = mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' } })
    rerender({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, current: 'mail' })
    expect(control().getAttribute('aria-label')).toBe('Workspaces: Mail (3 of 3)')
    expect(pips().map(p => p.hasAttribute('data-current'))).toEqual([false, false, true])
  })

  it('draws every workspace, however many, and hides as the button does', () => {
    const many = Array.from({ length: 9 }, (_, i): ShellWorkspace => ({ id: `w${i}`, title: `W${i}`, state: 'live' }))
    mount({ onOverview: vi.fn(), workspaces: many, current: 'w8', workspacesButton: { style: 'dots' } })
    expect(pips()).toHaveLength(9)
    expect(pips()[8]!.hasAttribute('data-current')).toBe(true)
    cleanup()
    mount({ onOverview: vi.fn(), workspaces: WORKSPACES.slice(0, 1), workspacesButton: { style: 'dots' } })
    expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
    cleanup()
    mount({ workspacesButton: { style: 'dots' } })
    expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
  })

  it('shows no picture over a dot, whatever snapshots the host passes: the overview has them', () => {
    mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' }, snapshots: { garage: 'data:image/png;base64,AAAA' } })
    fireEvent.pointerEnter(pips()[1]!)
    fireEvent.focus(control())
    expect(document.querySelector('.desk-shell-peek, img')).toBeNull()
  })

  it('hides on a touch-first screen, where the overview is a gesture away', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), addEventListener() {}, removeEventListener() {} }))
    try {
      mount({ onOverview: vi.fn(), workspacesButton: { style: 'dots' } })
      expect(document.querySelector('.desk-shell-workspaces')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('takes its column into the insets, as the button does', () => {
    const onInsets = vi.fn()
    const rect = (r: Partial<DOMRect>) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('desk-shell')) return rect({ right: 1440, bottom: 900, width: 1440, height: 900 })
      if (this.classList.contains('desk-shell-workspaces')) return rect({ left: 1360, right: 1428, top: 856, bottom: 888, width: 68, height: 32 })
      return rect({})
    })
    try {
      mount({ onInsets, onOverview: vi.fn(), workspacesButton: { place: 'bottom-right', style: 'dots' } })
      expect(onInsets).toHaveBeenLastCalledWith({ top: 0, left: 0, right: 80, bottom: 0 })
    } finally {
      spy.mockRestore()
    }
  })

  it('in the dock, where the dots are wider than an item, is the button', () => {
    // The types refuse it; a host in plain JavaScript gets the button.
    mount({ onOverview: vi.fn(), workspacesButton: { place: 'dock', style: 'dots' } as unknown as WorkspacesButton })
    expect(document.querySelector('.desk-shell-pip')).toBeNull()
    expect(within(screen.getByRole('toolbar', { name: 'Notes dock' })).getAllByRole('button').at(-1)?.getAttribute('aria-label')).toBe('Workspaces: Notes (1 of 3)')
  })

  describe('wired to the overview, as a host does', () => {
    function Host() {
      const [current, setCurrent] = useState('notes')
      const [request, setRequest] = useState<OverviewRequest | null>(null)
      return (
        <>
          <HostShell workspaces={WORKSPACES} current={current} chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={from => setRequest({ kind: 'open', ...(from ? { from } : {}) })} />
          <HostOverview workspaces={WORKSPACES} current={current} request={request} reducedMotion onArrive={id => (setCurrent(id), setRequest(null))} />
        </>
      )
    }
    // Open once the focus is on the current workspace's tile.
    const isOpen = () => waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Notes'), { timeout: 2000 })
    const arrived = (title: string) =>
      waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Overview' })).toBeNull()
        expect(control().getAttribute('aria-label')).toMatch(new RegExp(`^Workspaces: ${title} `))
      }, { timeout: 2000 })

    it('opens it by keyboard, where the arrows and Enter choose a workspace', async () => {
      const user = userEvent.setup()
      render(<Host />)
      control().focus()
      await user.keyboard('{Enter}')
      await isOpen()
      await user.keyboard('{ArrowRight}')
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Garage')
      await user.keyboard('{Enter}')
      await arrived('Garage')
    })

    it('opens it on a click on a dot, where a click on a tile chooses it; Escape goes back', async () => {
      const user = userEvent.setup()
      render(<Host />)
      await user.click(pips()[2]!)
      await isOpen()
      await user.click(within(screen.getByRole('dialog', { name: 'Overview' })).getByRole('button', { name: 'Mail' }))
      await arrived('Mail')
      await user.click(control())
      await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Mail'), { timeout: 2000 })
      await user.keyboard('{Escape}')
      await arrived('Mail')
    })

    it('chooses through it from the switcher while it is open (#382): it zooms into that workspace', async () => {
      const user = userEvent.setup()
      render(<Host />)
      await user.click(control())
      await isOpen()
      await user.click(within(document.querySelector<HTMLElement>('.desk-shell-bar')!).getByRole('button', { name: /Garage/ }))
      await arrived('Garage')
    })

    it('is a toggle (#199): a click while it is open goes back to where you were, as Escape does, and says so in aria-expanded', async () => {
      const user = userEvent.setup()
      render(<Host />)
      expect(control().getAttribute('aria-expanded')).toBe('false')
      await user.click(control())
      await isOpen()
      expect(control().getAttribute('aria-expanded')).toBe('true')
      // Focus on a workspace that isn't the current one: going back still switches nowhere.
      await user.keyboard('{ArrowRight}')
      await user.click(control())
      await arrived('Notes')
      expect(control().getAttribute('aria-expanded')).toBe('false')
      // And it opens again.
      await user.click(control())
      await isOpen()
    })

    it('goes back by Enter or Space on the control while it is open', async () => {
      const user = userEvent.setup()
      render(<Host />)
      for (const key of ['{Enter}', ' ']) {
        control().focus()
        await user.keyboard(key)
        await isOpen()
        control().focus()
        await user.keyboard(key)
        await arrived('Notes')
        expect(control().getAttribute('aria-expanded')).toBe('false')
      }
    })

    it('asks the host for no new overview while one shows', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      function Spied() {
        const [request, setRequest] = useState<OverviewRequest | null>(null)
        return (
          <>
            <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={from => (onOverview(), setRequest({ kind: 'open', ...(from ? { from } : {}) }))} />
            <HostOverview workspaces={WORKSPACES} current="notes" request={request} reducedMotion onArrive={() => setRequest(null)} />
          </>
        )
      }
      render(<Spied />)
      await user.click(control())
      await isOpen()
      await user.click(control())
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Overview' })).toBeNull(), { timeout: 2000 })
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('goes back on an Escape pressed as it opens, the focus on the control again and aria-expanded false (#379)', async () => {
      const user = userEvent.setup()
      render(<Host />)
      control().focus()
      await user.keyboard('{Enter}')
      expect(control().getAttribute('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Overview' }))
      await user.keyboard('{Escape}')
      await arrived('Notes')
      expect(document.activeElement).toBe(control())
      expect(control().getAttribute('aria-expanded')).toBe('false')
    })

    it('leaves the focus on the control once back', async () => {
      const user = userEvent.setup()
      render(<Host />)
      await user.click(control())
      await isOpen()
      await user.click(control())
      await arrived('Notes')
      expect(document.activeElement).toBe(control())
    })

    it('takes no click while one is still moving, and asks for no new one', () => {
      const onOverview = vi.fn()
      const onArrive = vi.fn()
      // An open asked for, still on its way in: showing, not open yet.
      render(
        <>
          <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={onOverview} />
          <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'open' }} reducedMotion={false} onArrive={onArrive} />
        </>,
      )
      expect(overviewPhase()).toBe('moving')
      expect(control().getAttribute('aria-expanded')).toBe('true')
      fireEvent.click(control())
      expect(onOverview).not.toHaveBeenCalled()
      expect(onArrive).not.toHaveBeenCalled()
      expect(screen.getByRole('dialog', { name: 'Overview' })).toBeTruthy()
    })

    it('asks the host to open under a pose held by hand, which is a pinch (#386)', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      render(
        <>
          <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={onOverview} />
          <HostOverview workspaces={WORKSPACES} current="notes" request={null} pose={{ zoom: 0.5, centre: 0, fog: 0.5, opacity: 1 }} onArrive={vi.fn()} />
        </>,
      )
      expect(control().getAttribute('aria-expanded')).toBe('true')
      await user.click(control())
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('asks the host to open while a pinch is under way, so the person overrules a pinch that never ends (#214)', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      const feed = createPinchFeed()
      feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
      feed.push({ type: 'pinch', phase: 'move', scale: 0.85 })
      render(
        <>
          <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={onOverview} />
          <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'pinch', feed }} onArrive={vi.fn()} reducedMotion={false} />
        </>,
      )
      expect(control().getAttribute('aria-expanded')).toBe('true')
      await user.click(control())
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('goes back, not open again, once a pinch has settled open, and takes no click on the way back (#214)', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      const onArrive = vi.fn()
      const feed = createPinchFeed()
      feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
      feed.push({ type: 'pinch', phase: 'move', scale: 0.7 })
      feed.push({ type: 'pinch', phase: 'end', scale: 0.7, velocity: 0 })
      render(
        <>
          <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={onOverview} />
          <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'pinch', feed }} onArrive={onArrive} reducedMotion={false} />
        </>,
      )
      await isOpen()
      await user.click(control())
      await user.click(control())
      await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
      expect(onOverview).not.toHaveBeenCalled()
    })

    it('counts a pinch only while its request stands: cleared, replaced or unmounted, it is none', () => {
      const feed = createPinchFeed()
      const overlay = (request: OverviewRequest | null) => <HostOverview workspaces={WORKSPACES} current="notes" request={request} onArrive={vi.fn()} reducedMotion={false} />
      const view = render(overlay({ kind: 'pinch', feed }))
      expect(overviewPhase()).toBe('pinching')
      view.rerender(overlay({ kind: 'pinch', feed: createPinchFeed() }))
      expect(overviewPhase()).toBe('pinching')
      view.rerender(overlay(null))
      expect(overviewPhase()).toBe('closed')
      view.rerender(overlay({ kind: 'pinch', feed }))
      // The pinch's cleanup runs before the phase is published in the same commit: an open on its way in, no pinch.
      view.rerender(overlay({ kind: 'open' }))
      expect(overviewPhase()).toBe('moving')
      view.rerender(overlay({ kind: 'pinch', feed }))
      view.unmount()
      expect(overviewPhase()).toBe('closed')
    })

    it('asks the host to open from the dock item during a pinch too (#214)', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      const feed = createPinchFeed()
      feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
      feed.push({ type: 'pinch', phase: 'move', scale: 0.85 })
      render(
        <>
          <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton="dock" onOverview={onOverview} />
          <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'pinch', feed }} onArrive={vi.fn()} reducedMotion={false} />
        </>,
      )
      await user.click(within(screen.getByRole('toolbar', { name: 'Notes dock' })).getByRole('button', { name: /^Workspaces: / }))
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('stops counting a pinch that settles open under reduced motion (#214)', async () => {
      const feed = createPinchFeed()
      feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
      feed.push({ type: 'pinch', phase: 'move', scale: 0.7 })
      feed.push({ type: 'pinch', phase: 'end', scale: 0.7, velocity: 0 })
      render(<HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'pinch', feed }} onArrive={vi.fn()} reducedMotion />)
      await isOpen()
      expect(overviewPhase()).toBe('open')
    })

    it('opens it again once an open overview has gone from the page', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      function Gone() {
        const [there, setThere] = useState(true)
        return (
          <>
            <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={onOverview} />
            {there && <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'open' }} reducedMotion onArrive={vi.fn()} />}
            <button type="button" onClick={() => setThere(false)}>
              Unmount
            </button>
          </>
        )
      }
      render(<Gone />)
      await isOpen()
      await user.click(screen.getByRole('button', { name: 'Unmount' }))
      expect(control().getAttribute('aria-expanded')).toBe('false')
      // Nothing left to go back from: the way back went with it.
      expect(openOverview()).toBeNull()
      await user.click(control())
      expect(onOverview).toHaveBeenCalledTimes(1)
    })

    it('goes back under StrictMode, whose effects run twice', async () => {
      const user = userEvent.setup()
      render(
        <StrictMode>
          <Host />
        </StrictMode>,
      )
      await user.click(control())
      await isOpen()
      await user.click(control())
      await arrived('Notes')
    })

    it('goes back to where you are now when the current workspace moves while it is open', async () => {
      const user = userEvent.setup()
      const onArrive = vi.fn()
      function Moving() {
        const [current, setCurrent] = useState('notes')
        const [request, setRequest] = useState<OverviewRequest | null>(null)
        return (
          <>
            <HostShell workspaces={WORKSPACES} current={current} chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton={{ style: 'dots' }} onOverview={() => setRequest({ kind: 'open' })} />
            <HostOverview workspaces={WORKSPACES} current={current} request={request} reducedMotion onArrive={id => (onArrive(id), setRequest(null))} />
            <button type="button" onClick={() => setCurrent('garage')}>
              Move
            </button>
          </>
        )
      }
      render(<Moving />)
      await user.click(control())
      await isOpen()
      await user.click(screen.getByRole('button', { name: 'Move' }))
      await user.click(control())
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Overview' })).toBeNull(), { timeout: 2000 })
      expect(onArrive).toHaveBeenCalledTimes(1)
      expect(onArrive).toHaveBeenCalledWith('garage')
    })

    it('in the dock, is a toggle too', async () => {
      const user = userEvent.setup()
      const onOverview = vi.fn()
      function Docked() {
        const [request, setRequest] = useState<OverviewRequest | null>(null)
        return (
          <>
            <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} workspacesButton="dock" onOverview={() => (onOverview(), setRequest({ kind: 'open' }))} />
            <HostOverview workspaces={WORKSPACES} current="notes" request={request} reducedMotion onArrive={() => setRequest(null)} />
          </>
        )
      }
      render(<Docked />)
      const item = () => within(screen.getByRole('toolbar', { name: 'Notes dock' })).getByRole('button', { name: /^Workspaces: / })
      await user.click(item())
      await isOpen()
      await user.click(item())
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Overview' })).toBeNull(), { timeout: 2000 })
      expect(onOverview).toHaveBeenCalledTimes(1)
    })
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

  it('runs Desk’s workspace items in a host menu itself, with their keys beside them, and never asks the host (#225)', () => {
    const onOverview = vi.fn()
    const onSwitchKey = vi.fn()
    const view: HostMenu = { id: 'view', label: 'View', items: workspaceMenuItems(switchKeys('linux'), 'linux') }
    const onSwitch = vi.fn()
    const { onHostMenu, onCommand } = bar({ hostMenus: [...HOST_MENUS, view], onOverview, onSwitchKey, onSwitch, keys: switchKeys('linux') })
    fireEvent.click(title('View'))
    expect(row('Next Workspace').textContent).toContain('Super+Ctrl+→')
    fireEvent.click(row('Next Workspace'))
    expect(onSwitch).toHaveBeenCalledExactlyOnceWith('garage', 'slide')
    fireEvent.click(title('View'))
    fireEvent.click(row('Show All Workspaces'))
    // From no button: the item showed its key already, so the overview hints none.
    expect(onOverview).toHaveBeenCalledExactlyOnceWith()
    // At the first workspace there is no previous one: nothing happens.
    fireEvent.click(title('View'))
    fireEvent.click(row('Previous Workspace'))
    expect(onSwitch).toHaveBeenCalledTimes(1)
    expect(onHostMenu).not.toHaveBeenCalled()
    expect(onCommand).not.toHaveBeenCalled()
    // A menu item is not a key: the host's hint stays.
    expect(onSwitchKey).not.toHaveBeenCalled()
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

  describe('the backdrop', () => {
    const BACKDROP = { src: 'data:image/png;base64,AA', x: 40, y: 32, width: 600, height: 400 }
    const drawn = () => document.querySelector<HTMLImageElement>('.desk-shell-backdrop')
    const frosted = () => document.querySelector('.desk-shell')?.hasAttribute('data-frost') ?? false

    it('is drawn inside the shell that draws the wallpaper whole, so the wallpaper is under it (shell.css)', () => {
      const { rerender } = bar({ backdrop: BACKDROP })
      const shell = document.querySelector('.desk-shell')!
      expect(shell.hasAttribute('data-draws-wallpaper')).toBe(false)
      act(() => rerender({ backdrop: BACKDROP, drawsWallpaper: true }))
      expect(shell.hasAttribute('data-draws-wallpaper')).toBe(true)
      fireEvent.click(title('Edit'))
      expect(drawn()?.closest('.desk-shell[data-draws-wallpaper][data-menu-open]')).toBe(shell)
      key('Escape')
      act(() => rerender({ backdrop: BACKDROP, drawsWallpaper: false }))
      expect(shell.hasAttribute('data-draws-wallpaper')).toBe(false)
    })

    it('draws the host’s picture in its rect, under the chrome, only while a menu or a stack is open', () => {
      const { rerender } = bar({ backdrop: BACKDROP })
      expect(drawn()).toBeNull()
      fireEvent.click(title('Edit'))
      const img = drawn()!
      expect([img.getAttribute('src'), img.getAttribute('alt'), img.style.left, img.style.top, img.style.width, img.style.height]).toEqual(['data:image/png;base64,AA', '', '40px', '32px', '600px', '400px'])
      // Drawn before the bar, so the chrome stays over it; the shell says so, for the menus' glass.
      expect(img.compareDocumentPosition(menubar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(frosted()).toBe(true)
      // A new picture while open replaces the old one.
      act(() => rerender({ backdrop: { ...BACKDROP, src: 'data:image/png;base64,BB' } }))
      expect(drawn()?.getAttribute('src')).toBe('data:image/png;base64,BB')
      key('Escape')
      expect(drawn()).toBeNull()
      expect(frosted()).toBe(false)
      // A dock stack's panel frosts over it as a menu does, with or without the menu bar.
      act(() => rerender({ backdrop: BACKDROP, current: 'garage', menuBar: false, chrome: CHROME }))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      expect(drawn()?.getAttribute('src')).toBe('data:image/png;base64,AA')
      expect(frosted()).toBe(true)
      key('Escape')
      expect(drawn()).toBeNull()
    })

    it('clips the picture to the open menu’s glass, following it, so the apps show sharp everywhere else', async () => {
      const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect
      const at = new Map<string, DOMRect>([['desk-shell-backdrop', rect(40, 32, 600, 400)], ['desk-menu', rect(100, 40, 200, 120)]])
      const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return [...at].find(([name]) => this.classList.contains(name))?.[1] ?? rect(0, 0, 0, 0)
      })
      try {
        bar({ backdrop: BACKDROP })
        fireEvent.click(title('Edit'))
        await waitFor(() => expect(drawn()?.style.clipPath).toBe("path('M60 8h200v120h-200Z')"))
        // The menu moves (another title's): the clip follows it.
        at.set('desk-menu', rect(160, 40, 180, 90))
        await waitFor(() => expect(drawn()?.style.clipPath).toBe("path('M120 8h180v90h-180Z')"))
      } finally {
        spy.mockRestore()
      }
    })

    it('clips to a dock stack’s panel too, and stops following once it closes', async () => {
      const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect
      const at = new Map<string, DOMRect>([['desk-shell-backdrop', rect(40, 32, 600, 400)], ['desk-stack', rect(200, 250, 300, 160)]])
      const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return [...at].find(([name]) => this.classList.contains(name))?.[1] ?? rect(0, 0, 0, 0)
      })
      const frames = vi.spyOn(window, 'requestAnimationFrame')
      try {
        bar({ backdrop: BACKDROP, current: 'garage', menuBar: false, chrome: CHROME })
        fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
        await waitFor(() => expect(drawn()?.style.clipPath).toBe("path('M160 218h300v160h-300Z')"))
        key('Escape')
        expect(drawn()).toBeNull()
        // No frame is asked for after it closes: the loop ends with the glass.
        const asked = frames.mock.calls.length
        await new Promise(resolve => setTimeout(resolve, 50))
        expect(frames.mock.calls.length).toBe(asked)
      } finally {
        frames.mockRestore()
        spy.mockRestore()
      }
    })

    it('stops frosting once the overview opens over an open stack, which the overview does not close', async () => {
      function Host() {
        const [request, setRequest] = useState<OverviewRequest | null>(null)
        return (
          <>
            <HostShell workspaces={WORKSPACES} current="garage" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} backdrop={BACKDROP} keys={switchKeys('mac')} onOverview={from => setRequest({ kind: 'open', ...(from ? { from } : {}) })} />
            <HostOverview workspaces={WORKSPACES} current="garage" request={request} reducedMotion onArrive={() => setRequest(null)} />
          </>
        )
      }
      render(<Host />)
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      expect(frosted()).toBe(true)
      fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true, metaKey: true })
      await waitFor(() => expect(screen.getByRole('dialog', { name: 'Overview' })).toBeTruthy())
      expect(frosted()).toBe(false)
      expect(drawn()).toBeNull()
    })

    it('draws nothing without one, or with null, as before', () => {
      const { rerender } = bar()
      fireEvent.click(title('Edit'))
      expect(drawn()).toBeNull()
      act(() => rerender({ backdrop: null }))
      expect(drawn()).toBeNull()
      // No glass without a picture under it: the menus keep today's opaque surface.
      expect(frosted()).toBe(false)
    })
  })

  describe('telling the host a menu shows', () => {
    let painted: ReturnType<typeof heldFrames>
    beforeEach(() => void (painted = heldFrames()))
    afterEach(() => vi.unstubAllGlobals())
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

    it('says open once the first menu is painted, nothing between titles, and closed before onMenuBarClose', () => {
      const { log, opened } = told()
      fireEvent.click(title('Host'))
      painted()
      expect(opened).toEqual(['true drawn'])
      expect(screen.getByRole('menu')).toBeTruthy()
      // Moving along, by pointer or by key, is still a menu showing.
      fireEvent.pointerEnter(title('Edit'), { pointerType: 'mouse' })
      key('ArrowRight')
      key('ArrowLeft')
      expect(title('Edit').getAttribute('aria-expanded')).toBe('true')
      painted()
      expect(opened).toEqual(['true drawn'])
      fireEvent.click(row('Bold'))
      expect(opened).toEqual(['true drawn', 'false drawn'])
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
      painted()
      fireEvent.pointerDown(document.body)
      expect(shell().hasAttribute('data-menu-open')).toBe(false)
      expect(onMenuBarOpenChange.mock.calls).toEqual([[true], [false]])
    })

    it('says closed on Escape, a click elsewhere, the front app changing, the overview and unmounting', () => {
      const { log, again } = told()
      const cycle = (close: () => void) => {
        log.length = 0
        fireEvent.click(title('Edit'))
        painted()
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
      painted()
      const view = render(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={{}} request={{ kind: 'open' }} insets={{ top: 0, right: 0, bottom: 0, left: 0 }} onWantCapture={async () => ''} onArrive={vi.fn()} onDismiss={vi.fn()} />)
      expect(log).toEqual(['open true', 'open false', 'close away'])
      view.unmount()
      log.length = 0
      fireEvent.click(title('Edit'))
      painted()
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

describe('a workspace that is not running reads so by shape, not only paler (desk#475)', () => {
  it('hands the mark its accent as a variable, so a state can draw it hollow', () => {
    mount()
    const marks = [...document.querySelectorAll<HTMLElement>('.desk-shell-mark')]
    const notes = marks.find(mark => mark.style.getPropertyValue('--desk-accent') === '#5b57f5')
    expect(notes).toBeTruthy()
    expect(marks.every(mark => mark.style.background === '')).toBe(true)
  })

  it('draws an asleep or closed workspace\'s mark hollow in its accent, and never dims its title', () => {
    const css = readFileSync('src/css/shell.css', 'utf8')
    // Every block that opens with the selector, as one: .desk-shell-mark opens two.
    const rule = (selector: string) => {
      const blocks = css.split(`\n${selector} {`).slice(1).map(rest => rest.slice(0, rest.indexOf('}')))
      expect(blocks.length, selector).toBeGreaterThan(0)
      return blocks.join('\n')
    }
    const hollow = rule('.desk-shell-workspace:not([data-state="live"]) .desk-shell-mark')
    expect(hollow).toContain('border: 1.5px solid var(--desk-accent-mark)')
    expect(hollow).toContain('background: none')
    expect(hollow).not.toContain('opacity')
    // Its icon grey, not only paler, beside workspaces each in a colour of its own.
    expect(rule('.desk-shell-workspace:not([data-state="live"]) img')).toContain('filter: grayscale(1)')
    expect(rule('.desk-shell-mark')).toContain('background: var(--desk-accent)')
  })
})

describe('a workspace that is not running says so to assistive technology (desk#478)', () => {
  it('names one asleep or closed by its title and its state, and one running by its title alone', () => {
    mount({ workspaces: [...WORKSPACES, { id: 'maps', title: 'Maps', state: 'discarded' }] })
    const switcher = screen.getByRole('toolbar', { name: 'Workspaces' })
    expect(within(switcher).getByRole('button', { name: 'Notes' })).toBeTruthy()
    expect(within(switcher).getByRole('button', { name: 'Mail, asleep' })).toBeTruthy()
    expect(within(switcher).getByRole('button', { name: 'Maps, closed' })).toBeTruthy()
  })
})

/*
 * An opening is told to the host once the page has painted it, two frames on, and a closing at once (desk#490): a host
 * lifts its page over its apps' views on an opening, and lifted before the shell's ground cleared over them, the page's
 * last frame would cover them for a frame or two. The menu bar, a dock's stack and the dock's hover tell alike.
 */
describe('telling the host of an opening once it is painted (desk#490)', () => {
  const MENUS: readonly HostMenu[] = [{ id: 'host', label: 'Host', items: [{ type: 'item', id: 'about', label: 'About This Host' }] }]
  const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  const CASES = [
    {
      name: 'a menu',
      prop: 'onMenuBarOpenChange',
      mark: 'data-menu-open',
      props: { menuBar: true, hostMenus: MENUS },
      open: () => fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Host' })),
      close: escape,
    },
    {
      name: 'a stack',
      prop: 'onDockStackOpenChange',
      mark: 'data-stack-open',
      props: { current: 'garage' },
      open: () => fireEvent.click(screen.getByRole('button', { name: 'Tools' })),
      close: escape,
    },
    {
      name: 'the dock’s hover',
      prop: 'onDockHoverChange',
      mark: 'data-dock-hover',
      props: {},
      open: () => fireEvent.pointerEnter(screen.getByRole('toolbar', { name: 'Notes dock' }), { pointerType: 'mouse' }),
      close: () => fireEvent.pointerLeave(screen.getByRole('toolbar', { name: 'Notes dock' }), { pointerType: 'mouse' }),
    },
  ] as const
  const shell = () => document.querySelector('.desk-shell')!
  function told({ prop, props }: (typeof CASES)[number]) {
    const tell = vi.fn()
    mount({ ...props, [prop]: tell })
    return tell
  }

  let painted: ReturnType<typeof heldFrames>
  beforeEach(() => void (painted = heldFrames()))
  afterEach(() => vi.unstubAllGlobals())

  it.each(CASES)('marks the shell at once for $name, and tells the host it opened only after two frames', c => {
    const tell = told(c)
    c.open()
    expect(shell().hasAttribute(c.mark)).toBe(true)
    expect(tell).not.toHaveBeenCalled()
    painted(1)
    expect(tell).not.toHaveBeenCalled()
    painted(1)
    expect(tell.mock.calls).toEqual([[true]])
    painted()
    expect(tell.mock.calls).toEqual([[true]])
  })

  it.each(CASES)('tells the host at once that $name closed', c => {
    const tell = told(c)
    c.open()
    painted()
    c.close()
    expect(shell().hasAttribute(c.mark)).toBe(false)
    expect(tell.mock.calls).toEqual([[true], [false]])
  })

  it.each(CASES)('tells the host nothing of $name closed before its frames ran, neither open nor closed', c => {
    const tell = told(c)
    c.open()
    painted(1)
    c.close()
    expect(shell().hasAttribute(c.mark)).toBe(false)
    painted()
    expect(tell).not.toHaveBeenCalled()
    // The next opening is told as ever.
    c.open()
    painted()
    expect(tell.mock.calls).toEqual([[true]])
  })

  it.each(CASES)('tells nothing of $name reopened and closed, and waits two frames of its own for the next', c => {
    const tell = told(c)
    c.open()
    painted()
    c.close()
    c.open()
    painted(1)
    c.close()
    expect(tell.mock.calls).toEqual([[true], [false]])
    c.open()
    painted(1)
    expect(tell.mock.calls).toEqual([[true], [false]])
    painted(1)
    expect(tell.mock.calls).toEqual([[true], [false], [true]])
  })

  it.each(CASES)('tells the host at once that $name opened where there are no animation frames', c => {
    vi.stubGlobal('requestAnimationFrame', undefined)
    const tell = told(c)
    c.open()
    expect(tell.mock.calls).toEqual([[true]])
  })

  // A hidden page paints nothing and is given no frames.
  it.each(CASES)('tells the host at once that $name opened while the page is hidden', c => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    try {
      const tell = told(c)
      c.open()
      expect(tell.mock.calls).toEqual([[true]])
      c.close()
      expect(tell.mock.calls).toEqual([[true], [false]])
    } finally {
      hidden.mockRestore()
    }
  })

  // A host often passes a new function each render: the one given when the frames run is told, and only it.
  it.each(CASES)('tells the callback given since $name opened, not the one given at the opening', c => {
    const first = vi.fn()
    const later = vi.fn()
    const props: HostShellProps = { workspaces: WORKSPACES, current: 'notes', chrome: CHROME, onSwitch: vi.fn(), onCommand: vi.fn(), ...c.props }
    const view = render(<HostShell {...props} {...{ [c.prop]: first }} />)
    c.open()
    view.rerender(<HostShell {...props} {...{ [c.prop]: later }} />)
    painted()
    c.close()
    expect(first).not.toHaveBeenCalled()
    expect(later.mock.calls).toEqual([[true], [false]])
  })

  // StrictMode runs the shell's effects twice as it mounts: an opening after that is told once, as ever.
  it.each(CASES)('tells the host of $name once under StrictMode', c => {
    const tell = vi.fn()
    render(
      <StrictMode>
        <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} {...c.props} {...{ [c.prop]: tell }} />
      </StrictMode>,
    )
    c.open()
    painted()
    expect(tell.mock.calls).toEqual([[true]])
    c.close()
    expect(tell.mock.calls).toEqual([[true], [false]])
  })

  it.each(CASES)('tells the host nothing after unmounting with $name opening', c => {
    const tell = told(c)
    c.open()
    cleanup()
    painted()
    expect(tell).not.toHaveBeenCalled()
  })
})

/*
 * While an overview shows over the live views and has not yet covered them, the shell clears its ground over the
 * apps' area, as for an open menu, so the fog comes in over the apps and not over a bare ground (desk#491).
 */
describe('the ground under an overview that has not covered the views (desk#491)', () => {
  const shell = () => document.querySelector('.desk-shell')!
  const both = (request: OverviewRequest | null) => (
    <>
      <HostShell workspaces={WORKSPACES} current="notes" chrome={CHROME} onSwitch={vi.fn()} onCommand={vi.fn()} />
      <HostOverview workspaces={WORKSPACES} current="notes" snapshots={{ notes: 'data:image/png;base64,CCCC' }} request={request} reducedMotion={false} onWantCapture={() => Promise.resolve('data:image/png;base64,CCCC')} onArrive={vi.fn()} />
    </>
  )
  let painted: ReturnType<typeof heldFrames>
  beforeEach(() => void (painted = heldFrames()))
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    { name: 'once its pictures are painted over them', end: () => painted() },
    { name: 'when it closes before covering', end: (view: ReturnType<typeof render>) => view.rerender(both(null)) },
  ])('marks the shell data-overview-over while it shows uncovered, and not $name', async ({ end }) => {
    const view = render(both({ kind: 'switch', to: 'garage' }))
    expect(shell().hasAttribute('data-overview-over')).toBe(true)
    // The capture in, covering is decided; the shell keeps its mark until onCover is told, two frames on.
    await act(() => new Promise(resolve => setTimeout(resolve, 20)))
    expect(shell().hasAttribute('data-overview-over')).toBe(true)
    end(view)
    expect(shell().hasAttribute('data-overview-over')).toBe(false)
  })
})
