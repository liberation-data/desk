// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useRef, useState, useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Alert, Desktop, DeskProvider, menuAction, Popover, PopUpButton, Sheet, useContextMenu } from '../../src/react/index.js'

/*
 * A desk-level sheet (rendered outside every window: modal to the whole desk) opening over what floats beside a
 * window's control (desk#538). A popover, an action sheet and a context menu are drawn in the body above the desk
 * sheet's scrim, so one left open, inert, would still be seen over the sheet. Each closes as the desk sheet opens, as
 * it does when its window's own sheet opens (#536); one drawn inside the desk sheet stays open.
 */

afterEach(cleanup)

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

type Inside = 'popover' | 'action' | 'contextMenu' | 'popup' | 'alertInPopover'

function Window({ inside }: { readonly inside: Inside }) {
  const [popover, setPopover] = useState(false)
  const [asking, setAsking] = useState(false)
  const [alerting, setAlerting] = useState(false)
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
      {inside === 'popup' && <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value="road" onChange={() => {}} />}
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

  it('leaves open a popover drawn inside the desk sheet, as that sheet is up', async () => {
    const user = userEvent.setup()
    mount('popover')
    await act(async () => deskSheet.set(true))
    await user.click(within(sheet()!).getByRole('button', { name: 'Details' }))
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Release notes' }))
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy()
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
