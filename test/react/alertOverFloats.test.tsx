// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands } from '../../src/core/index.js'
import { ActionSheet, Alert, Desktop, DeskProvider, menuAction, Popover, PopUpButton, Sheet, useContextMenu } from '../../src/react/index.js'

/*
 * A desk-level Alert opening over what floats beside a window's control (desk#540). An alert attached nothing to the
 * sheet registry, so a window's context menu (z 1420) stayed drawn over its scrim (1400), and a popover or an action
 * sheet (1350) stayed open, inert, under it. Each closes as an alert opens over it, as under a desk-level sheet (#538).
 * A popover the alert was asked from stays open under it, and the focus goes back into it after Cancel.
 */

afterEach(cleanup)
afterEach(() => void vi.restoreAllMocks())

/** Focus as a browser gives it, which jsdom doesn't: what is inert can't take it, and loses it as it is made inert. */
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

/** Open or closed, kept outside React so a test opens it as a timer or a host would. */
const store = () => {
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
}
const hostAlert = store()
const deskSheet = store()
afterEach(() => {
  hostAlert.set(false)
  deskSheet.set(false)
})

type Inside = 'popover' | 'action' | 'contextMenu' | 'popup' | 'popoverInSheet' | 'alertInPopover' | 'alertInInnerPopover' | 'alertFromAction' | 'timer' | 'alertFromMenuInPopover' | 'alertInPopoverLater'

function Window({ inside }: { readonly inside: Inside }) {
  const [popover, setPopover] = useState(false)
  const [inner, setInner] = useState(false)
  const [asking, setAsking] = useState(false)
  const [alerting, setAlerting] = useState(false)
  const unload = useRef<HTMLButtonElement>(null)
  const { target, menu } = useContextMenu({ label: 'Actions for row', items: () => [menuAction('Open', () => {}), menuAction('Delete…', () => setAlerting(true))] })
  const filter = (children: ReactNode) => (
    <Popover open={popover} onOpenChange={setPopover} label="Filter" trigger={props => <button type="button" {...props}>Filter</button>}>
      {children}
    </Popover>
  )
  return (
    <>
      {(inside === 'popover' || inside === 'timer') && filter(<button type="button">Clear</button>)}
      {inside === 'timer' && <button type="button" onClick={() => setTimeout(() => setAlerting(true))}>Ask later</button>}
      {inside === 'alertInPopover' && filter(
        <>
          <button type="button" onClick={() => setAlerting(true)}>Delete</button>
          <Alert open={alerting} title="Delete?" confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
        </>,
      )}
      {inside === 'alertInPopoverLater' && filter(
        <>
          <button type="button" onClick={async () => setAlerting(await new Promise<boolean>(done => setTimeout(done, 5, true)))}>Delete</button>
          <Alert open={alerting} title="Delete?" confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
        </>,
      )}
      {inside === 'alertInInnerPopover' && filter(
        <Popover open={inner} onOpenChange={setInner} label="More" trigger={props => <button type="button" {...props}>More</button>}>
          <button type="button" onClick={() => setAlerting(true)}>Delete</button>
          <Alert open={alerting} title="Delete?" confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
        </Popover>,
      )}
      {(inside === 'action' || inside === 'alertFromAction') && (
        <>
          <button ref={unload} type="button" onClick={() => setAsking(true)}>Unload</button>
          <ActionSheet open={asking} onDismiss={() => setAsking(false)} anchor={unload} title="Unload"
            actions={[{ label: 'Unload model', onSelect: () => setAlerting(true) }]} />
        </>
      )}
      {inside === 'alertFromAction' && (
        <Alert open={alerting} title="Unload the model?" confirmLabel="Unload" onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
      )}
      {inside === 'timer' && (
        <Alert open={alerting} title="Ride saved elsewhere" confirmLabel="OK" onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
      )}
      {inside === 'alertFromMenuInPopover' && filter(
        <>
          <button type="button" {...target}>Row</button>
          {menu}
        </>,
      )}
      {inside === 'alertFromMenuInPopover' && (
        <Alert open={alerting} title="Delete the row?" confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
      )}
      {inside === 'contextMenu' && (
        <>
          <button type="button" {...target}>Row</button>
          {menu}
        </>
      )}
      {inside === 'popoverInSheet' && (
        <Sheet open onDismiss={() => {}} title="Edit ride">
          {filter(<button type="button">Clear</button>)}
        </Sheet>
      )}
      {inside === 'popup' && <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value="road" onChange={() => {}} />}
    </>
  )
}

/** An alert a host asks, outside the Desktop. */
function HostAlert() {
  const open = useSyncExternalStore(hostAlert.subscribe, hostAlert.get)
  return <Alert open={open} title="Update ready" confirmLabel="Restart" onConfirm={() => hostAlert.set(false)} onCancel={() => hostAlert.set(false)} />
}

/** A desk sheet, outside the Desktop, with a popover of its own and an alert asked later, from a timer. */
function DeskSheet() {
  const open = useSyncExternalStore(deskSheet.subscribe, deskSheet.get)
  const [popover, setPopover] = useState(false)
  const [later, setLater] = useState(false)
  return (
    <Sheet open={open} onDismiss={() => deskSheet.set(false)} title="Settings">
      <button type="button" onClick={() => setTimeout(() => setLater(true))}>Check later</button>
      <Popover open={popover} onOpenChange={setPopover} label="Details" trigger={props => <button type="button" {...props}>Details</button>}>
        <button type="button">Release notes</button>
      </Popover>
      <Alert open={later} title="Offline" confirmLabel="Retry" onConfirm={() => setLater(false)} onCancel={() => setLater(false)} />
    </Sheet>
  )
}

function mount(inside: Inside, strict = false) {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  const tree = (
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={() => <Window inside={inside} />} />
      <HostAlert />
      <DeskSheet />
    </DeskProvider>
  )
  render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  act(() => {
    desk.open('rides')
    desk.float('rides', { x: 50, y: 100, width: 400, height: 300 })
  })
  return desk
}

const alert = () => screen.queryByRole('alertdialog', { name: 'Update ready' })
const cancel = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement | null) =>
  user.click(within(dialog!).getByRole('button', { name: 'Cancel' }))

describe('A desk-level alert opening over what floats beside a window’s control (desk#540)', () => {
  it('closes a popover as a host asks; the focus goes into the alert, and back to the popover’s button after Cancel', async () => {
    const user = userEvent.setup()
    mount('popover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    await act(async () => hostAlert.set(true))
    expect(alert()).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Filter', hidden: true })).toBeNull()
    expect(alert()?.contains(document.activeElement)).toBe(true)
    await cancel(user, alert())
    expect(alert()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter' }))
  })

  it('closes a popover as an alert asked from a timer opens', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      mount('timer')
      fireEvent.click(screen.getByRole('button', { name: 'Ask later' }))
      fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
      expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
      await act(async () => void vi.runAllTimers())
      expect(screen.getByRole('alertdialog', { name: 'Ride saved elsewhere' })).toBeTruthy()
      expect(screen.queryByRole('dialog', { name: 'Filter', hidden: true })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes an action sheet; the focus goes back to the button that opened it after Cancel', async () => {
    const user = userEvent.setup()
    mount('action')
    await user.click(screen.getByRole('button', { name: 'Unload' }))
    expect(screen.getByRole('menu', { name: 'Unload' })).toBeTruthy()
    await act(async () => hostAlert.set(true))
    expect(screen.queryByRole('menu', { name: 'Unload', hidden: true })).toBeNull()
    expect(alert()?.contains(document.activeElement)).toBe(true)
    await cancel(user, alert())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unload' }))
  })

  it('closes a context menu, which was drawn over the alert’s scrim; the focus goes back to the row after Cancel', async () => {
    const user = userEvent.setup()
    mount('contextMenu')
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Row' }), { clientX: 100, clientY: 150 })
    expect(screen.getByRole('menu', { name: 'Actions for row' })).toBeTruthy()
    await act(async () => hostAlert.set(true))
    expect(screen.queryByRole('menu', { name: 'Actions for row', hidden: true })).toBeNull()
    expect(alert()?.contains(document.activeElement)).toBe(true)
    await cancel(user, alert())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Row' }))
  })

  it('closes a pop-up button’s list, as before; the focus goes back to the button after Cancel', async () => {
    const user = userEvent.setup()
    mount('popup')
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox', { name: 'Bike' })).toBeTruthy()
    await act(async () => hostAlert.set(true))
    expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
    await cancel(user, alert())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Bike/ }))
  })

  it('closes a popover drawn in a window’s sheet; the sheet stays', async () => {
    const user = userEvent.setup()
    mount('popoverInSheet')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await act(async () => hostAlert.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter', hidden: true })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Edit ride', hidden: true })).toBeTruthy()
    await cancel(user, alert())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter' }))
  })

  it('closes a popover drawn in a desk sheet as an alert opens over that sheet from a timer; the sheet stays', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      mount('popover')
      await act(async () => deskSheet.set(true))
      const sheet = screen.getByRole('dialog', { name: 'Settings' })
      fireEvent.click(within(sheet).getByRole('button', { name: 'Check later' }))
      fireEvent.click(within(sheet).getByRole('button', { name: 'Details' }))
      expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
      await act(async () => void vi.runAllTimers())
      const offline = screen.getByRole('alertdialog', { name: 'Offline' })
      expect(screen.queryByRole('dialog', { name: 'Details', hidden: true })).toBeNull()
      expect(screen.getByRole('dialog', { name: 'Settings', hidden: true })).toBeTruthy()
      fireEvent.click(within(offline).getByRole('button', { name: 'Cancel' }))
      expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'Details' }))
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens from an action sheet’s item once the action sheet has closed, and gives the focus back to its button after Cancel', async () => {
    const user = userEvent.setup()
    mount('alertFromAction')
    await user.click(screen.getByRole('button', { name: 'Unload' }))
    await user.click(screen.getByRole('menuitem', { name: 'Unload model' }))
    const asked = screen.getByRole('alertdialog', { name: 'Unload the model?' })
    expect(screen.queryByRole('menu', { name: 'Unload', hidden: true })).toBeNull()
    await cancel(user, asked)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unload' }))
  })

  it('leaves open a popover an alert is asked from, and gives the focus back into it after Cancel', async () => {
    const user = userEvent.setup()
    mount('alertInPopover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    const asking = screen.getByRole('button', { name: 'Delete' })
    await user.click(asking)
    const asked = screen.getByRole('alertdialog', { name: 'Delete?' })
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
    await cancel(user, asked)
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    expect(document.activeElement).toBe(asking)
  })

  it.each([false, true])('leaves open the popover an alert is rendered in, asked after an await, rather than take the alert away with it (StrictMode: %s)', async strict => {
    const user = userEvent.setup()
    mount('alertInPopoverLater', strict)
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    const asking = screen.getByRole('button', { name: 'Delete' })
    await user.click(asking)
    const asked = await screen.findByRole('alertdialog', { name: 'Delete?' })
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
    await cancel(user, asked)
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    expect(document.activeElement).toBe(asking)
  })

  it('leaves open a popover whose row’s context menu asks an alert, which closes the menu first', async () => {
    const user = userEvent.setup()
    mount('alertFromMenuInPopover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Row' }), { clientX: 100, clientY: 150 })
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    const asked = screen.getByRole('alertdialog', { name: 'Delete the row?' })
    expect(screen.queryByRole('menu', { name: 'Actions for row', hidden: true })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
    await cancel(user, asked)
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
  })

  it('leaves open both popovers around the inner one an alert is asked from', async () => {
    const user = userEvent.setup()
    mount('alertInInnerPopover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'More' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete?' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'More', hidden: true })).toBeTruthy()
  })

  it('leaves open a popover an alert is asked from as a second alert opens over that one, and the first stays', async () => {
    const user = userEvent.setup()
    mount('alertInPopover')
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await act(async () => hostAlert.set(true))
    expect(alert()).toBeTruthy()
    expect(screen.getByRole('alertdialog', { name: 'Delete?', hidden: true })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Filter', hidden: true })).toBeTruthy()
    await cancel(user, alert())
    expect(screen.getByRole('alertdialog', { name: 'Delete?' }).contains(document.activeElement)).toBe(true)
  })

  it('leaves the key window’s commands as they were: an alert covers no window for the chain (desk#531)', async () => {
    const desk = mount('popover')
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
    await act(async () => hostAlert.set(true))
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
  })
})
