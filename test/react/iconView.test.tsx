// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { DeskProvider, IconView, menuAction } from '../../src/react/index.js'
import type { IconViewProps } from '../../src/react/index.js'

afterEach(cleanup)

const ITEMS = [
  { id: 'ride', label: 'Ride Log', icon: '🚲' },
  { id: 'route', label: 'Route Planner', icon: '🗺' },
  { id: 'weather', label: 'Weather', icon: '⛅' },
  { id: 'locked', label: 'Locked', icon: '🔒', disabled: true },
]

type Item = (typeof ITEMS)[number]

const view = (props: Partial<IconViewProps<Item>> = {}) =>
  render(
    <DeskProvider desk={createDesk()}>
      <IconView items={ITEMS} label="Apps" onOpen={() => {}} {...props} />
    </DeskProvider>,
  )

const icon = (name: string) => screen.getByRole('option', { name: new RegExp(name) })

describe('IconView', () => {
  it('selects on click and opens on double-click', () => {
    const onOpen = vi.fn()
    view({ onOpen })
    fireEvent.click(icon('Ride Log'))
    expect(icon('Ride Log').getAttribute('aria-selected')).toBe('true')
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.doubleClick(icon('Ride Log'))
    expect(onOpen).toHaveBeenCalledWith(ITEMS[0])
  })

  it('opens on one click when asked to', () => {
    const onOpen = vi.fn()
    view({ onOpen, openOn: 'single' })
    fireEvent.click(icon('Weather'))
    expect(onOpen).toHaveBeenCalledWith(ITEMS[2])
  })

  it('never opens a disabled item', () => {
    const onOpen = vi.fn()
    view({ onOpen })
    fireEvent.doubleClick(icon('Locked'))
    icon('Locked').focus()
    fireEvent.keyDown(icon('Locked'), { key: 'Enter' })
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('moves with the arrows, finds by typing, and opens with Return', () => {
    const onOpen = vi.fn()
    view({ onOpen })
    expect(icon('Ride Log').tabIndex).toBe(0)
    icon('Ride Log').focus()
    fireEvent.keyDown(icon('Ride Log'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('Route Planner'))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(icon('Locked'))
    fireEvent.keyDown(document.activeElement!, { key: 'w' })
    expect(document.activeElement).toBe(icon('Weather'))
    expect(icon('Weather').tabIndex).toBe(0)
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledWith(ITEMS[2])
  })

  // The grid flows along the line (desk#601): in right to left the next icon is to the left.
  it('moves to the next icon on Left where the grid reads right to left; Home and End stay first and last', () => {
    render(<div dir="rtl"><DeskProvider desk={createDesk()}><IconView items={ITEMS} label="Apps" onOpen={() => {}} /></DeskProvider></div>)
    icon('Route Planner').focus()
    fireEvent.keyDown(icon('Route Planner'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(icon('Weather'))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('Route Planner'))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(icon('Locked'))
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toBe(icon('Ride Log'))
  })

  it('reads the direction at the grid, so a left-to-right one in a right-to-left page moves on with Right', () => {
    render(<div dir="rtl"><div dir="ltr"><DeskProvider desk={createDesk()}><IconView items={ITEMS} label="Apps" onOpen={() => {}} /></DeskProvider></div></div>)
    icon('Route Planner').focus()
    fireEvent.keyDown(icon('Route Planner'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(icon('Weather'))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(icon('Route Planner'))
  })

  it('moves on to the next icon a letter starts each time it is typed again, however fast (desk#474)', () => {
    view({})
    icon('Weather').focus()
    // Typed fast, "rr" is no word: it cycles Ride Log, then Route Planner, rather than finding nothing.
    fireEvent.keyDown(document.activeElement!, { key: 'r' })
    expect(document.activeElement).toBe(icon('Ride Log'))
    fireEvent.keyDown(document.activeElement!, { key: 'r' })
    expect(document.activeElement).toBe(icon('Route Planner'))
    fireEvent.keyDown(document.activeElement!, { key: 'r' })
    expect(document.activeElement).toBe(icon('Ride Log'))
  })

  it('selects and offers its menu on a finger held on an icon, and lifting the finger does not open it', () => {
    vi.useFakeTimers()
    try {
      const onOpen = vi.fn()
      view({ onOpen, openOn: 'single', contextMenu: item => [menuAction(`Remove ${item.label}`, () => {})] })
      const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })
      Object.assign(down, { pointerType: 'touch', pointerId: 1, isPrimary: true })
      act(() => void icon('Weather').dispatchEvent(down))
      act(() => void vi.advanceTimersByTime(500))
      expect(icon('Weather').getAttribute('aria-selected')).toBe('true')
      expect(screen.getByRole('menuitem', { name: 'Remove Weather' })).toBeTruthy()
      fireEvent.click(icon('Weather'))
      expect(onOpen).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the item context menu, and choosing from it does not count as a click on the icon', () => {
    const onOpen = vi.fn()
    const remove = vi.fn()
    view({ onOpen, openOn: 'single', contextMenu: item => [menuAction(`Remove ${item.label}`, () => remove(item.id))] })
    fireEvent.contextMenu(icon('Route Planner'))
    expect(icon('Route Planner').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove Route Planner' }))
    expect(remove).toHaveBeenCalledWith('route')
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('shows the empty state when there is nothing', () => {
    view({ items: [], empty: 'No apps yet' })
    expect(screen.getByText('No apps yet')).toBeTruthy()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('follows a controlled selection', () => {
    const onSelectionChange = vi.fn()
    view({ selected: 'weather', onSelectionChange })
    expect(icon('Weather').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(icon('Ride Log'))
    expect(onSelectionChange).toHaveBeenCalledWith('ride')
    expect(icon('Weather').getAttribute('aria-selected')).toBe('true')
  })

  it('picks up every icon when it has a drag, except one that says it is not draggable', () => {
    render(
      <DeskProvider desk={createDesk()}>
        <IconView
          items={[ITEMS[0]!, { ...ITEMS[1]!, draggable: false }]}
          label="Apps"
          onOpen={() => {}}
          drag={{ type: 'app', payload: item => item.id }}
        />
      </DeskProvider>,
    )
    expect(icon('Ride Log').hasAttribute('data-desk-draggable')).toBe(true)
    expect(icon('Route Planner').hasAttribute('data-desk-draggable')).toBe(false)
  })
})
