// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useRef, useState, useSyncExternalStore } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands } from '../../src/core/index.js'
import { ActionSheet, Alert, Desktop, DeskProvider, menuAction, Popover, PopUpButton, Sheet, useContextMenu } from '../../src/react/index.js'

/*
 * A desk-level sheet (rendered outside every window: modal to the whole desk) opening over what floats beside a
 * window's control (desk#538). A popover, an action sheet and a context menu are drawn in the body above the desk
 * sheet's scrim, so one left open, inert, would still be seen over the sheet. Each closes as the desk sheet opens, as
 * it does when its window's own sheet opens (#536); one drawn inside the desk sheet stays open.
 */

afterEach(cleanup)
afterEach(() => void vi.restoreAllMocks())

/**
 * Focus as a browser gives it, which jsdom doesn't: what is inert can't take it, and loses it as it is made inert. A
 * popover closing under the desk sheet gives the focus back to its button, which the desk sheet holds inert by then.
 */
beforeEach(() => {
  const focus = HTMLElement.prototype.focus
  const setAttribute = Element.prototype.setAttribute
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (!this.closest('[inert]')) focus.call(this, options)
  })
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name: string, value: string) {
    setAttribute.call(this, name, value)
    const active = document.activeElement
    if (name === 'inert' && active instanceof HTMLElement && this.contains(active)) active.blur()
  })
})

/** Whether the desk sheet is open, kept outside React so a test opens it as a timer or a host would. */
const deskSheet = (() => {
  let open = false
  const listeners = new Set<() => void>()
  return {
    set(on: boolean) {
      open = on
      listeners.forEach(listener => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    get: () => open,
  }
})()
afterEach(() => void deskSheet.set(false))

type Inside = 'popover' | 'action' | 'contextMenu' | 'popup' | 'alertInPopover' | 'popoverInSheet' | 'alertOverPopup' | 'actionBesideSheet'

function Window({ inside }: { readonly inside: Inside }) {
  const [popover, setPopover] = useState(false)
  const [asking, setAsking] = useState(false)
  const [alerting, setAlerting] = useState(false)
  const [later, setLater] = useState(false)
  const unload = useRef<HTMLButtonElement>(null)
  const { target, menu } = useContextMenu({ label: 'Actions for row', items: () => [menuAction('Open', () => {})] })
  return (
    <>
      {inside === 'popover' && (
        <Popover open={popover} onOpenChange={setPopover} label="Filter" trigger={props => <button type="button" {...props}>Filter</button>}>
          <button type="button">Clear</button>
        </Popover>
      )}
      {inside === 'alertInPopover' && (
        <Popover open={popover} onOpenChange={setPopover} label="Filter" trigger={props => <button type="button" {...props}>Filter</button>}>
          <button type="button" onClick={() => setAlerting(true)}>Delete</button>
          <Alert open={alerting} title="Delete?" confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
        </Popover>
      )}
      {inside === 'action' && (
        <>
          <button ref={unload} type="button" onClick={() => setAsking(true)}>Unload</button>
          <ActionSheet open={asking} onDismiss={() => setAsking(false)} anchor={unload} title="Unload" actions={[{ label: 'Unload model', onSelect: () => {} }]} />
        </>
      )}
      {inside === 'contextMenu' && (
        <>
          <button type="button" {...target}>Row</button>
          {menu}
        </>
      )}
      {inside === 'popoverInSheet' && (
        <Sheet open onDismiss={() => {}} title="Edit ride">
          <Popover open={popover} onOpenChange={setPopover} label="Filter" trigger={props => <button type="button" {...props}>Filter</button>}>
            <button type="button">Clear</button>
          </Popover>
        </Sheet>
      )}
      {inside === 'actionBesideSheet' && (
        <>
          <Sheet open onDismiss={() => {}} title="Edit ride">
            <button type="button" onClick={() => setAsking(true)}>Remove</button>
          </Sheet>
          <ActionSheet open={asking} onDismiss={() => setAsking(false)} title="Remove" actions={[{ label: 'Remove ride', onSelect: () => {} }]} />
        </>
      )}
      {inside === 'alertOverPopup' && (
        <>
          <button type="button" onClick={() => setTimeout(() => setLater(true))}>Ask later</button>
          <Alert open={later} title="Ride saved elsewhere" confirmLabel="OK" onConfirm={() => setLater(false)} onCancel={() => setLater(false)} />
        </>
      )}
      {(inside === 'popup' || inside === 'alertOverPopup') && <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value="road" onChange={() => {}} />}
    </>
  )
}

/** The desk sheet, outside the Desktop, with a popover of its own. */
function DeskSheet() {
  const open = useSyncExternalStore(deskSheet.subscribe, deskSheet.get)
  const [popover, setPopover] = useState(false)
  return (
    <Sheet open={open} onDismiss={() => deskSheet.set(false)} title="Update ready">
      <Popover open={popover} onOpenChange={setPopover} label="Details" trigger={props => <button type="button" {...props}>Details</button>}>
        <button type="button">Release notes</button>
      </Popover>
    </Sheet>
  )
}

function mount(inside: Inside) {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={() => <Window inside={inside} />} />
      <DeskSheet />
    </DeskProvider>,
  )
  act(() => {
    desk.open('rides')
    desk.float('rides', { x: 50, y: 100, width: 400, height: 300 })
  })
  return desk
}

const sheet = () => screen.queryByRole('dialog', { name: 'Update ready' })

describe('A desk-level sheet opening over what floats beside a window’s control (desk#538)', () => {
  it('closes a popover; the focus goes into the desk sheet, and back to the popover’s button as it closes', async () => {
    const user = userEvent.setup()
    mount('popover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(sheet()).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter' }))
  })

  it('closes a popover as the desk sheet opens by state alone, and gives the focus back to its button as the sheet closes by state', async () => {
    const user = userEvent.setup()
    mount('popover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
    await act(async () => deskSheet.set(false))
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter' }))
  })

  it('closes an action sheet; the focus goes into the desk sheet, and back to the button that opened it', async () => {
    const user = userEvent.setup()
    mount('action')
    await user.click(screen.getByRole('button', { name: 'Unload' }))
    expect(screen.getByRole('menu', { name: 'Unload' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('menu', { name: 'Unload' })).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unload' }))
  })

  it('closes a context menu; the focus goes into the desk sheet, and back to the row', async () => {
    const user = userEvent.setup()
    mount('contextMenu')
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Row' }), { clientX: 100, clientY: 150 })
    expect(screen.getByRole('menu', { name: 'Actions for row' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('menu', { name: 'Actions for row' })).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Row' }))
  })

  it('closes a pop-up button’s list, as before; the focus goes back to the button', async () => {
    const user = userEvent.setup()
    mount('popup')
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox', { name: 'Bike' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Bike/ }))
  })

  it('closes a popover drawn in a window’s sheet, which the desk sheet covers too', async () => {
    const user = userEvent.setup()
    mount('popoverInSheet')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
    await user.keyboard('{Escape}')
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter' }))
  })

  it('closes an action sheet drawn beside the window’s sheet whose button opened it', async () => {
    const user = userEvent.setup()
    mount('actionBesideSheet')
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('menu', { name: 'Remove' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('menu', { name: 'Remove' })).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
  })

  it('closes a pop-up button’s list as a desk-level alert opens over it, from a timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      mount('alertOverPopup')
      fireEvent.click(screen.getByRole('button', { name: 'Ask later' }))
      fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
      expect(screen.getByRole('listbox', { name: 'Bike' })).toBeTruthy()
      await act(async () => void vi.runAllTimers())
      expect(screen.getByRole('alertdialog', { name: 'Ride saved elsewhere' })).toBeTruthy()
      expect(screen.queryByRole('listbox')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the key window’s commands as they were: the desk sheet covers no window for the chain (desk#531)', async () => {
    const desk = mount('popover')
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
    await act(async () => deskSheet.set(true))
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
  })

  it('leaves open a popover drawn inside the desk sheet, as that sheet is up', async () => {
    const user = userEvent.setup()
    mount('popover')
    await act(async () => deskSheet.set(true))
    await user.click(within(sheet()!).getByRole('button', { name: 'Details' }))
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Release notes' }))
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
  })

  it('closes a popover in another desk on the page, which the desk sheet holds inert too', async () => {
    const user = userEvent.setup()
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    const other = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <>
        <DeskProvider desk={desk}>
          <Desktop title={id => id} renderWindow={() => null} />
          <DeskSheet />
        </DeskProvider>
        <DeskProvider desk={other}>
          <Desktop title={id => id} renderWindow={() => <Window inside="popover" />} />
        </DeskProvider>
      </>,
    )
    act(() => {
      other.open('rides')
      other.float('rides', { x: 50, y: 100, width: 400, height: 300 })
    })
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
  })

  /** What floats outside every window: in a host's own page furniture, beside the Desktop. */
  function Outside() {
    const [popover, setPopover] = useState(false)
    const [asking, setAsking] = useState(false)
    return (
      <>
        <Popover open={popover} onOpenChange={setPopover} label="Status" trigger={props => <button type="button" {...props}>Status</button>}>
          <button type="button">Sync</button>
        </Popover>
        <button type="button" onClick={() => setAsking(true)}>Sign out</button>
        <ActionSheet open={asking} onDismiss={() => setAsking(false)} title="Sign out" actions={[{ label: 'Sign out now', onSelect: () => {} }]} />
      </>
    )
  }

  it.each([
    ['a popover', 'Status', 'dialog'],
    ['an action sheet with no anchor', 'Sign out', 'menu'],
  ] as const)('closes %s opened outside every window, and the focus goes back to its button', async (_, name, role) => {
    const user = userEvent.setup()
    render(
      <>
        <Outside />
        <DeskSheet />
      </>,
    )
    await user.click(screen.getByRole('button', { name }))
    expect(screen.getByRole(role, { name })).toBeTruthy()
    await act(async () => deskSheet.set(true))
    expect(screen.queryByRole(role, { name })).toBeNull()
    expect(sheet()?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByRole('button', { name }))
  })

  it('closes a popover drawn in a desk sheet as a second desk sheet opens over it', async () => {
    const user = userEvent.setup()
    const Both = ({ second }: { readonly second: boolean }) => (
      <>
        <DeskSheet />
        <Sheet open={second} onDismiss={() => {}} title="Sign in again">
          <button type="button">Later</button>
        </Sheet>
      </>
    )
    const { rerender } = render(<Both second={false} />)
    await act(async () => deskSheet.set(true))
    await user.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
    await act(async () => rerender(<Both second />))
    expect(screen.queryByRole('dialog', { name: 'Details' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Sign in again' }).contains(document.activeElement)).toBe(true)
  })

  /** A desk sheet with an action sheet in it that has no anchor: open from its button, or open as the sheet opens. */
  function DeskSheetAsking({ asking: initial = false }: { readonly asking?: boolean }) {
    const open = useSyncExternalStore(deskSheet.subscribe, deskSheet.get)
    const [asking, setAsking] = useState(initial)
    return (
      <Sheet open={open} onDismiss={() => deskSheet.set(false)} title="Update ready">
        <button type="button" onClick={() => setAsking(true)}>Skip</button>
        <ActionSheet open={asking} onDismiss={() => setAsking(false)} title="Skip" actions={[{ label: 'Skip this version', onSelect: () => {} }]} />
      </Sheet>
    )
  }

  it('leaves open an action sheet with no anchor drawn inside the desk sheet, and closes it as a second opens over it', async () => {
    const user = userEvent.setup()
    const Both = ({ second }: { readonly second: boolean }) => (
      <>
        <DeskSheetAsking />
        <Sheet open={second} onDismiss={() => {}} title="Sign in again">
          <button type="button">Later</button>
        </Sheet>
      </>
    )
    const { rerender } = render(<Both second={false} />)
    await act(async () => deskSheet.set(true))
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByRole('menu', { name: 'Skip' })).toBeTruthy()
    await act(async () => rerender(<Both second={false} />))
    expect(screen.getByRole('menu', { name: 'Skip' })).toBeTruthy()
    await act(async () => rerender(<Both second />))
    expect(screen.queryByRole('menu', { name: 'Skip' })).toBeNull()
  })

  it('leaves open an action sheet with no anchor drawn inside the desk sheet as both open together', async () => {
    render(<DeskSheetAsking asking />)
    await act(async () => deskSheet.set(true))
    expect(sheet()).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Skip' })).toBeTruthy()
  })

  it('leaves open a popover an alert opens from, as before', async () => {
    const user = userEvent.setup()
    mount('alertInPopover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete?' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
  })
})
