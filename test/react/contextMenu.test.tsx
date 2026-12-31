// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, WILL_PERFORM } from '../../src/core/index.js'
import { Desktop, DeskProvider, menuAction, menuCommand, menuSeparator, Popover, useCommand, useContextMenu, useShortcuts } from '../../src/react/index.js'

afterEach(cleanup)

function RideLog({ onOpen, onPin, pinned = false }: { readonly onOpen: () => void; readonly onPin: () => void; readonly pinned?: boolean }) {
  const { target, menu, open } = useContextMenu({
    label: 'Actions for Ride Log',
    items: () => [menuAction('Open', onOpen), menuSeparator(), menuAction(pinned ? 'Remove from Dock' : 'Keep in Dock', onPin), menuAction('Delete', () => {}, { disabled: true })],
  })
  return (
    <>
      <button type="button" {...target} data-open={open || undefined}>Ride Log</button>
      {menu}
    </>
  )
}

const menu = () => screen.getByRole('menu', { name: 'Actions for Ride Log' })

describe('useContextMenu, held by a finger (#186)', () => {
  const touch = (target: Element, type: string, init: Record<string, unknown> = {}) =>
    act(() => {
      const { pointerType = 'touch', ...at } = init
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 60, ...at })
      Object.assign(event, { pointerType, pointerId: 1, isPrimary: true }, 'pointerId' in at && { pointerId: at.pointerId, isPrimary: at.isPrimary })
      target.dispatchEvent(event)
    })
  const button = () => screen.getByRole('button', { name: 'Ride Log' })

  it('opens where the finger is once it has been held, and the click that lifting it makes is not a tap', () => {
    vi.useFakeTimers()
    try {
      const tapped = vi.fn()
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      button().addEventListener('click', tapped)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(499))
      expect(screen.queryByRole('menu')).toBeNull()
      act(() => void vi.advanceTimersByTime(1))
      expect(menu().style.left).toBe('50px')
      touch(button(), 'pointerup')
      fireEvent.click(button())
      expect(tapped).not.toHaveBeenCalled()
      expect(menu()).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens nothing when the finger lifts, moves away or is cancelled first, or for a mouse', () => {
    vi.useFakeTimers()
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      for (const [end, init] of [['pointerup', {}], ['pointercancel', {}], ['pointermove', { clientX: 50, clientY: 80 }]] as const) {
        touch(button(), 'pointerdown')
        touch(button(), end, init)
        act(() => void vi.advanceTimersByTime(1000))
        expect(screen.queryByRole('menu')).toBeNull()
      }
      touch(button(), 'pointerdown', { pointerType: 'mouse' })
      act(() => void vi.advanceTimersByTime(1000))
      expect(screen.queryByRole('menu')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a finger that wanders a little', () => {
    vi.useFakeTimers()
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      touch(button(), 'pointerdown')
      touch(button(), 'pointermove', { clientX: 53, clientY: 64 })
      act(() => void vi.advanceTimersByTime(500))
      expect(menu()).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens once where the browser also gives a right-click for the press, as on Android', () => {
    vi.useFakeTimers()
    try {
      const onOpen = vi.fn()
      render(<RideLog onOpen={onOpen} onPin={() => {}} />)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      const first = menu()
      const browsers = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 90, clientY: 90 })
      act(() => void button().dispatchEvent(browsers))
      expect(browsers.defaultPrevented).toBe(true)
      expect(menu()).toBe(first)
      expect(menu().style.left).toBe('50px')
    } finally {
      vi.useRealTimers()
    }
  })

  it('times nothing for a menu that is disabled, and stops timing when it goes', () => {
    vi.useFakeTimers()
    try {
      const { unmount } = render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      touch(button(), 'pointerdown')
      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('times nothing for a disabled menu, and a second finger calls the press off', () => {
    vi.useFakeTimers()
    try {
      function Off() {
        const { target, menu } = useContextMenu({ label: 'Off', items: () => [menuAction('Open', () => {})], disabled: true })
        return (
          <>
            <button type="button" {...target}>Off</button>
            {menu}
          </>
        )
      }
      render(<><Off /><RideLog onOpen={() => {}} onPin={() => {}} /></>)
      touch(screen.getByRole('button', { name: 'Off' }), 'pointerdown')
      expect(vi.getTimerCount()).toBe(0)
      touch(button(), 'pointerdown')
      touch(button(), 'pointerdown', { pointerId: 2, isPrimary: false })
      act(() => void vi.advanceTimersByTime(1000))
      expect(screen.queryByRole('menu')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens again for a fresh press, and for a right-click, straight after a long press', () => {
    vi.useFakeTimers()
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(button(), 'pointerup')
      // A tap elsewhere closes it, then the same item is held again at once.
      touch(document.body, 'pointerdown')
      expect(screen.queryByRole('menu')).toBeNull()
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      expect(menu()).toBeTruthy()
      touch(button(), 'pointerdown', { pointerType: 'mouse', button: 2 })
      fireEvent.contextMenu(button(), { clientX: 90, clientY: 90 })
      expect(menu().style.left).toBe('90px')
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a tap through straight after a long press whose lifting made no click, as on iPhone', () => {
    vi.useFakeTimers()
    try {
      const tapped = vi.fn()
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      button().addEventListener('click', tapped)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(button(), 'pointerup')
      touch(button(), 'pointerdown')
      touch(button(), 'pointerup')
      fireEvent.click(button())
      expect(tapped).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens once, where the browser put it, when its own right-click comes before the hold is timed', () => {
    vi.useFakeTimers()
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(400))
      fireEvent.contextMenu(button(), { clientX: 90, clientY: 90 })
      act(() => void vi.advanceTimersByTime(600))
      expect(menu().style.left).toBe('90px')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens nothing, and swallows no tap, when the menu has nothing to offer or is disabled by the time the hold is timed', () => {
    vi.useFakeTimers()
    try {
      function Later({ disabled, items }: { readonly disabled: boolean; readonly items: () => ReturnType<typeof menuAction>[] }) {
        const { target, menu: element } = useContextMenu({ label: 'Later', items, disabled })
        return (
          <>
            <button type="button" {...target}>Later</button>
            {element}
          </>
        )
      }
      const tapped = vi.fn()
      const { rerender } = render(<Later disabled={false} items={() => []} />)
      const later = screen.getByRole('button', { name: 'Later' })
      later.addEventListener('click', tapped)
      touch(later, 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(later, 'pointerup')
      fireEvent.click(later)
      expect(screen.queryByRole('menu')).toBeNull()
      expect(tapped).toHaveBeenCalledOnce()
      // And the browser keeps its own menu for the press.
      expect(fireEvent.contextMenu(later)).toBe(true)
      rerender(<Later disabled={false} items={() => [menuAction('Open', () => {})]} />)
      touch(later, 'pointerdown')
      rerender(<Later disabled items={() => [menuAction('Open', () => {})]} />)
      act(() => void vi.advanceTimersByTime(500))
      touch(later, 'pointerup')
      fireEvent.click(later)
      expect(screen.queryByRole('menu')).toBeNull()
      expect(tapped).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets a tap through a second after a long press, or once the item has gone', () => {
    vi.useFakeTimers()
    try {
      const tapped = vi.fn()
      const { unmount } = render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      const held = button()
      held.addEventListener('click', tapped)
      touch(held, 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(held, 'pointerup')
      act(() => void vi.advanceTimersByTime(1000))
      fireEvent.click(held)
      expect(tapped).toHaveBeenCalledOnce()
      touch(held, 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      unmount()
      fireEvent.click(held)
      expect(tapped).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves no listener behind however the press ends, and only its own finger or a fresh press ends it', () => {
    vi.useFakeTimers()
    const added = vi.spyOn(globalThis, 'addEventListener')
    const removed = vi.spyOn(globalThis, 'removeEventListener')
    const kinds = ['pointermove', 'pointerup', 'pointercancel']
    const live = () =>
      added.mock.calls.filter(([kind]) => kinds.includes(kind)).length - removed.mock.calls.filter(([kind]) => kinds.includes(kind)).length
    try {
      const { unmount } = render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      const before = live()
      touch(button(), 'pointerdown')
      expect(live()).toBe(before + 3)
      // Another finger lifting is not this one.
      touch(button(), 'pointerup', { pointerId: 2, isPrimary: false })
      expect(live()).toBe(before + 3)
      // A mouse going down calls the press off.
      touch(button(), 'pointerdown', { pointerType: 'mouse' })
      expect(live()).toBe(before)
      act(() => void vi.advanceTimersByTime(1000))
      expect(screen.queryByRole('menu')).toBeNull()
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      expect(menu()).toBeTruthy()
      // Open, it waits for this finger to lift: then nothing is left.
      expect(live()).toBe(before + 2)
      touch(button(), 'pointerup')
      expect(live()).toBe(before)
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      unmount()
      expect(live()).toBe(before)
    } finally {
      added.mockRestore()
      removed.mockRestore()
      vi.useRealTimers()
    }
  })

  it('counts a long hold from the lift, so its own click and right-click are its however long it was held', () => {
    vi.useFakeTimers()
    try {
      const tapped = vi.fn()
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      const held = button()
      held.addEventListener('click', tapped)
      touch(held, 'pointerdown')
      act(() => void vi.advanceTimersByTime(1500))
      const first = menu()
      touch(held, 'pointerup')
      // The browser's right-click for the press, then its click, both after a hold of 1.5 s.
      const browsers = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 90, clientY: 90 })
      act(() => void held.dispatchEvent(browsers))
      fireEvent.click(held)
      expect(browsers.defaultPrevented).toBe(true)
      expect(menu()).toBe(first)
      expect(tapped).not.toHaveBeenCalled()
      // A second on, the item's own again.
      act(() => void vi.advanceTimersByTime(1000))
      fireEvent.click(held)
      expect(tapped).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('holds past another finger lifting, counts from a cancelled lift too, and gives way to a mouse while still held', () => {
    vi.useFakeTimers()
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      const rightClick = (x: number) => fireEvent.contextMenu(button(), { clientX: x, clientY: 90 })
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(button(), 'pointerup', { pointerId: 2, isPrimary: false })
      act(() => void vi.advanceTimersByTime(2000))
      rightClick(90)
      expect(menu().style.left).toBe('50px')
      touch(button(), 'pointercancel')
      act(() => void vi.advanceTimersByTime(999))
      rightClick(90)
      expect(menu().style.left).toBe('50px')
      act(() => void vi.advanceTimersByTime(1))
      rightClick(90)
      expect(menu().style.left).toBe('90px')
      // Held open, a mouse's right-click comes after its own press, which ends the hold.
      act(() => void vi.advanceTimersByTime(5000))
      touch(button(), 'pointerdown')
      act(() => void vi.advanceTimersByTime(500))
      touch(button(), 'pointerdown', { pointerType: 'mouse', button: 2 })
      rightClick(120)
      expect(menu().style.left).toBe('120px')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the system callout off what has a menu', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    expect(button().hasAttribute('data-desk-context-menu')).toBe(true)
    expect(readFileSync('src/css/menus.css', 'utf8')).toMatch(/\[data-desk-context-menu\] \{\s*-webkit-touch-callout: none;/)
  })
})

describe('useContextMenu', () => {
  it('finishes what is typed before an item marked endsEditing, given the focus back first, and not before one unmarked (desk#461)', () => {
    const heard: string[] = []
    function Field() {
      const { target, menu } = useContextMenu({
        label: 'Actions for Draft',
        items: () => [menuAction('Send', () => heard.push('send'), { endsEditing: true }), menuAction('Copy', () => heard.push('copy'))],
      })
      return (
        <>
          <button type="button" aria-label="Draft" {...target} />
          {menu}
        </>
      )
    }
    render(<Field />)
    const field = screen.getByRole('button', { name: 'Draft' })
    const listen = (event: Event) => heard.push(`announced at ${(event.target as HTMLElement).getAttribute('aria-label')}`)
    document.addEventListener(WILL_PERFORM, listen)
    try {
      fireEvent.contextMenu(field, { clientX: 10, clientY: 10 })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }))
      fireEvent.contextMenu(field, { clientX: 10, clientY: 10 })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Send' }))
      expect(heard).toEqual(['copy', 'announced at Draft', 'send'])
    } finally {
      document.removeEventListener(WILL_PERFORM, listen)
    }
  })

  it('opens where the pointer right-clicked, and runs what is chosen', () => {
    const onOpen = vi.fn()
    render(<RideLog onOpen={onOpen} onPin={() => {}} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }), { clientX: 120, clientY: 80 })
    expect(menu()).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }))
    expect(onOpen).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens from the keyboard with the first item ready, and moves past what cannot be chosen', () => {
    const onPin = vi.fn()
    render(<RideLog onOpen={() => {}} onPin={onPin} />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    button.focus()
    fireEvent.keyDown(button, { key: 'F10', shiftKey: true })
    expect(menu().getAttribute('aria-activedescendant')).toBeTruthy()
    fireEvent.keyDown(menu(), { key: 'ArrowDown' })
    fireEvent.keyDown(menu(), { key: 'ArrowDown' })
    // Delete is disabled, so the second step wraps back past it to Open, then on to Keep in Dock.
    fireEvent.keyDown(menu(), { key: 'ArrowDown' })
    fireEvent.keyDown(menu(), { key: 'Enter' })
    expect(onPin).toHaveBeenCalledOnce()
  })

  it('says whether it is open, for a target that marks itself while its menu is up', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    expect(button.hasAttribute('data-open')).toBe(false)
    fireEvent.contextMenu(button)
    expect(button.hasAttribute('data-open')).toBe(true)
    fireEvent.keyDown(menu(), { key: 'Escape' })
    expect(button.hasAttribute('data-open')).toBe(false)
  })

  it('does not run a disabled item', () => {
    const onOpen = vi.fn()
    render(<RideLog onOpen={onOpen} onPin={() => {}} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
    const item = screen.getByRole('menuitem', { name: 'Delete' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(item)
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('closes on Escape and gives focus back to what was right-clicked', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    fireEvent.contextMenu(button)
    fireEvent.keyDown(menu(), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('closes when the pointer goes down outside it', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('stays open while its own list scrolls, and closes when the page behind it scrolls', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
    fireEvent.scroll(menu())
    expect(screen.queryByRole('menu')).not.toBeNull()
    fireEvent.scroll(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('jumps to an item by its first letter', () => {
    const onPin = vi.fn()
    render(<RideLog onOpen={() => {}} onPin={onPin} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
    fireEvent.keyDown(menu(), { key: 'k' })
    fireEvent.keyDown(menu(), { key: 'Enter' })
    expect(onPin).toHaveBeenCalledOnce()
  })

  it('finds a word typed quickly, and starts afresh each time it opens (#480)', () => {
    vi.useFakeTimers()
    try {
      function Words() {
        const { target, menu: element } = useContextMenu({
          label: 'Actions for Ride Log',
          items: () => [menuAction('New', () => {}), menuAction('Save', () => {}), menuAction('Save As…', () => {}), menuAction('Select All', () => {}), menuAction('Share', () => {})],
        })
        return (
          <>
            <button type="button" {...target}>Ride Log</button>
            {element}
          </>
        )
      }
      render(<Words />)
      const active = () => document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent ?? ''
      const type = (k: string) => {
        fireEvent.keyDown(menu(), { key: k })
        act(() => void vi.advanceTimersByTime(100))
      }
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
      type('s')
      expect(active()).toBe('Save')
      type('a')
      expect(active()).toBe('Save')
      type('e')
      // "sae" starts nothing: the highlight stays.
      expect(active()).toBe('Save')
      act(() => void vi.advanceTimersByTime(1000))
      // A miss is part of the word too: "xn" starts nothing, though "n" alone would find New.
      type('x')
      type('n')
      expect(active()).toBe('Save')
      act(() => void vi.advanceTimersByTime(1000))
      type('s')
      type('h')
      expect(active()).toBe('Share')
      act(() => void vi.advanceTimersByTime(1000))
      type('s')
      expect(active()).toBe('Save')
      fireEvent.keyDown(menu(), { key: 'Escape' })
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
      type('s')
      type('e')
      expect(active()).toBe('Select All')
      fireEvent.keyDown(menu(), { key: 'Escape' })
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }))
      // Opened again, "e" is a word of its own, not the end of "se".
      type('e')
      expect(active()).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs a command from the window that was right-clicked in, and asks whether it is enabled', () => {
    function Rides() {
      const [exported, setExported] = useState(0)
      useCommand('rides.export', () => setExported(n => n + 1))
      const { target, menu: element } = useContextMenu({ label: 'Actions for rides', items: () => [menuCommand('Export', 'rides.export'), menuCommand('Print', 'rides.print')] })
      return (
        <>
          <button type="button" {...target}>{`rides exported ${exported}`}</button>
          {element}
        </>
      )
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Rides />} />
      </DeskProvider>,
    )
    act(() => desk.open('rides'))
    fireEvent.contextMenu(screen.getByRole('button', { name: /rides exported/ }))
    expect(screen.getByRole('menuitem', { name: 'Print' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }))
    expect(screen.getByText('rides exported 1')).toBeTruthy()
  })

  // desk#344: the menu sits outside the window, so a shortcut pressed while it is open started from the window.
  it('closes for a key it does not use, which then goes on from the item it was opened on', () => {
    const fromRow = vi.fn()
    const fromWindow = vi.fn()
    function Row() {
      const row = useRef<HTMLButtonElement>(null)
      useCommand('mail.trash', fromRow, { at: row })
      const { target, menu: element } = useContextMenu({ label: 'Actions for Invoice', items: () => [menuCommand('Move to Trash', 'mail.trash')] })
      return (
        <>
          <button type="button" ref={row} {...target}>Invoice</button>
          {element}
        </>
      )
    }
    function Inbox() {
      useCommand('mail.trash', fromWindow)
      useShortcuts(KEYS)
      return <Row />
    }
    const KEYS = { 'mod+backspace': 'mail.trash', delete: 'mail.trash', backspace: 'mail.trash', '/': 'mail.trash', 'shift+x': 'mail.trash', arrowright: 'mail.trash' }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Inbox />} />
      </DeskProvider>,
    )
    act(() => desk.open('inbox'))
    const row = screen.getByRole('button', { name: 'Invoice' })
    fireEvent.contextMenu(row)
    const open = screen.getByRole('menu', { name: 'Actions for Invoice' })
    // A modifier alone may be the start of a shortcut: the menu stays.
    fireEvent.keyDown(open, { key: 'Meta', metaKey: true })
    expect(screen.getByRole('menu')).toBeTruthy()
    // As do a dead key, the start of a letter, and a letter that matches no item: typing is the menu's.
    fireEvent.keyDown(open, { key: 'Dead' })
    fireEvent.keyDown(open, { key: 'x' })
    expect(screen.getByRole('menu')).toBeTruthy()
    // Any character typed alone, with Shift or bound bare, is too; Left and Right have no menu to move to.
    fireEvent.keyDown(open, { key: 'X', shiftKey: true })
    fireEvent.keyDown(open, { key: '/' })
    fireEvent.keyDown(open, { key: 'ArrowRight' })
    // Backspace and Delete alone correct what was typed: they never act on the item, a mail deleted for a typo.
    fireEvent.keyDown(open, { key: 'Backspace' })
    fireEvent.keyDown(open, { key: 'Delete' })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(fromRow).not.toHaveBeenCalled()
    expect(fromWindow).not.toHaveBeenCalled()
    fireEvent.keyDown(open, { key: 'Backspace', ctrlKey: true })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(row)
    expect(fromRow).toHaveBeenCalledOnce()
    expect(fromWindow).not.toHaveBeenCalled()
  })

  it('passes Left and Right with Ctrl on as a shortcut, and keeps a bare Delete from the field it was opened on', () => {
    const trash = vi.fn()
    const back = vi.fn()
    function Field() {
      useCommand('mail.trash', trash)
      useCommand('mail.back', back)
      useShortcuts({ delete: 'mail.trash', 'ctrl+arrowleft': 'mail.back' })
      const { target, menu: element } = useContextMenu({ label: 'Actions for Subject', items: () => [menuCommand('Move to Trash', 'mail.trash')] })
      return (
        <>
          <input aria-label="Subject" {...target} />
          {element}
        </>
      )
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Field />} />
      </DeskProvider>,
    )
    act(() => desk.open('inbox'))
    const field = screen.getByRole('textbox', { name: 'Subject' })
    fireEvent.contextMenu(field)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowLeft', ctrlKey: true })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(back).toHaveBeenCalledOnce()
    // A bare Delete is the menu's: it neither trashes anything nor reaches the field.
    fireEvent.contextMenu(field)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Delete' })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(trash).not.toHaveBeenCalled()
  })

  it('opens nothing, and leaves the browser its own menu, when disabled or with no items', () => {
    function Plain({ disabled, items }: { readonly disabled?: boolean; readonly items: () => ReturnType<typeof menuSeparator>[] }) {
      const { target, menu: element } = useContextMenu({ label: 'Actions for Plain', items, ...(disabled ? { disabled } : {}) })
      return (
        <>
          <button type="button" {...target}>Plain</button>
          {element}
        </>
      )
    }
    const { rerender } = render(<Plain disabled items={() => [menuAction('Open', () => {})]} />)
    const button = screen.getByRole('button', { name: 'Plain' })
    expect(fireEvent.contextMenu(button)).toBe(true)
    fireEvent.keyDown(button, { key: 'ContextMenu' })
    expect(screen.queryByRole('menu')).toBeNull()
    rerender(<Plain items={() => []} />)
    // An item that has nothing to offer right now (an icon view's `contextMenu` giving []) keeps the browser's.
    expect(fireEvent.contextMenu(button)).toBe(true)
    expect(fireEvent.keyDown(button, { key: 'ContextMenu' })).toBe(true)
    expect(fireEvent.keyDown(button, { key: 'F10', shiftKey: true })).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('goes to the first and last item with Home and End, and on Tab closes and gives focus back', () => {
    const onOpen = vi.fn()
    render(<RideLog onOpen={onOpen} onPin={() => {}} />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    button.focus()
    fireEvent.keyDown(button, { key: 'ContextMenu' })
    const active = () => document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent
    fireEvent.keyDown(menu(), { key: 'End' })
    expect(active()).toContain('Keep in Dock') // Delete, after it, cannot be chosen
    fireEvent.keyDown(menu(), { key: 'Home' })
    expect(active()).toContain('Open')
    fireEvent.keyDown(menu(), { key: 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(button)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('opened inside a popover, Escape closes only the menu: it is the topmost layer', () => {
    function InPopover() {
      const [open, setOpen] = useState(true)
      return (
        <Popover open={open} onOpenChange={setOpen} label="Garage" trigger={props => <button type="button" {...props}>Garage</button>}>
          <RideLog onOpen={() => {}} onPin={() => {}} />
        </Popover>
      )
    }
    render(<InPopover />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    button.focus()
    fireEvent.keyDown(button, { key: 'ContextMenu' })
    fireEvent.keyDown(menu(), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Garage' })).toBeTruthy()
    expect(document.activeElement).toBe(button)
    // The next Escape is the popover's.
    fireEvent.keyDown(button, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Garage' })).toBeNull()
  })

  it('is drawn above a popover or an alert it is opened in, and beneath the toasts', () => {
    // The z-index the selector's rules end up with: the last one declared wins.
    const z = (file: string, selector: string) => {
      const rules = readFileSync(`src/css/${file}`, 'utf8').split(`${selector} {`).slice(1).map(rest => rest.slice(0, rest.indexOf('}')))
      return Number(rules.flatMap(rule => /z-index: (\d+);/.exec(rule)?.[1] ?? []).at(-1))
    }
    const menu = z('menus.css', '.desk-context-menu')
    expect(menu).toBeGreaterThan(z('overlays.css', '.desk-popover'))
    expect(menu).toBeGreaterThan(z('overlays.css', '.desk-action-sheet'))
    expect(menu).toBeGreaterThan(z('overlays.css', '.desk-alert-scrim'))
    expect(menu).toBeLessThan(z('overlays.css', '.desk-toasts'))
  })

  it('opened inside a popover, an item chosen with the pointer runs, and the popover stays', () => {
    const onOpen = vi.fn()
    function InPopover() {
      const [open, setOpen] = useState(true)
      return (
        <Popover open={open} onOpenChange={setOpen} label="Garage" trigger={props => <button type="button" {...props}>Garage</button>}>
          <RideLog onOpen={onOpen} onPin={() => {}} />
        </Popover>
      )
    }
    render(<InPopover />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Ride Log' }), { clientX: 120, clientY: 80 })
    const item = screen.getByRole('menuitem', { name: 'Open' })
    fireEvent.pointerDown(item)
    fireEvent.click(item)
    expect(onOpen).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog', { name: 'Garage' })).toBeTruthy()
  })

  it('closes when the window loses focus or changes size, since what it was opened on may have moved', () => {
    render(<RideLog onOpen={() => {}} onPin={() => {}} />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    fireEvent.contextMenu(button)
    fireEvent(window, new Event('blur'))
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.contextMenu(button)
    fireEvent(window, new Event('resize'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  // An owner of several menus and panels hands over from one to the next in the event (desk#511): it hears every open and
  // close, however the menu goes, once each, and closed as the menu goes with its owner.
  it('tells onOpenChange as it opens and as it closes, however it closes, once each', () => {
    const told = vi.fn()
    function Told() {
      const { target, menu: element } = useContextMenu({ label: 'Actions for Ride Log', items: () => [menuAction('Open', () => {})], onOpenChange: told })
      return (
        <>
          <button type="button" {...target}>Ride Log</button>
          {element}
        </>
      )
    }
    const { unmount } = render(<Told />)
    const button = screen.getByRole('button', { name: 'Ride Log' })
    const closes: (() => void)[] = [
      () => fireEvent.click(screen.getByRole('menuitem', { name: 'Open' })),
      () => fireEvent.keyDown(menu(), { key: 'Enter' }),
      () => fireEvent.keyDown(menu(), { key: 'Escape' }),
      () => fireEvent.keyDown(menu(), { key: 'Tab' }),
      () => fireEvent.keyDown(menu(), { key: 'k', ctrlKey: true }),
      () => fireEvent.pointerDown(document.body),
      () => fireEvent(window, new Event('blur')),
      () => fireEvent(window, new Event('resize')),
    ]
    for (const close of closes) {
      told.mockClear()
      fireEvent.contextMenu(button)
      fireEvent.keyDown(menu(), { key: 'ArrowDown' })
      close()
      expect(screen.queryByRole('menu')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false]])
    }
    told.mockClear()
    fireEvent.contextMenu(button, { clientX: 10, clientY: 10 })
    // Opened again at another place while open, it is still the one open.
    fireEvent.contextMenu(button, { clientX: 40, clientY: 40 })
    expect(told.mock.calls).toEqual([[true]])
    unmount()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  it('stays on screen: opened near the right edge it moves left, near the bottom it opens upward', () => {
    vi.stubGlobal('innerWidth', 1024)
    vi.stubGlobal('innerHeight', 768)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100))
    try {
      render(<RideLog onOpen={() => {}} onPin={() => {}} />)
      const button = screen.getByRole('button', { name: 'Ride Log' })
      fireEvent.contextMenu(button, { clientX: 1000, clientY: 740 })
      expect([menu().style.left, menu().style.top]).toEqual(['816px', '640px'])
      fireEvent.keyDown(menu(), { key: 'Escape' })
      // Where it fits, it opens right at the pointer.
      fireEvent.contextMenu(button, { clientX: 120, clientY: 80 })
      expect([menu().style.left, menu().style.top]).toEqual(['120px', '80px'])
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })
})
