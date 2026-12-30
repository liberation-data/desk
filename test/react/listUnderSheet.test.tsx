// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode, useRef, useState, useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Alert, Desktop, DeskProvider, menuAction, Popover, PopUpButton, Sheet, TextField, TokenField, useContextMenu } from '../../src/react/index.js'

/*
 * A window's sheet opening over what floats beside one of its controls (desk#536). A pop-up button's list, a token
 * field's suggestions, a popover and an action sheet are drawn in the body, above the window's sheet (#529), so one
 * left open as a sheet opens by state (a shortcut of the window's) would sit over the sheet, and take the first
 * Escape's place in what the person sees while the sheet took the key. Each closes as a sheet attaches to its window,
 * as it does when its window is minimized or goes behind another. One drawn inside that sheet is left open, and so is
 * one in another window.
 */

afterEach(cleanup)

const OPTIONS = [{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }] as const

/** Which window's sheet is open, kept outside React so a test opens one as a shortcut would. */
const sheets = (() => {
  let open: Record<string, boolean> = {}
  const listeners = new Set<() => void>()
  return {
    set(id: string, on: boolean) {
      open = { ...open, [id]: on }
      listeners.forEach(listener => listener())
    },
    reset: () => void (open = {}),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    get: () => open,
  }
})()
afterEach(sheets.reset)

/** A token field's answers, held till a test gives them: suggestions that come from a server. */
const answers: (() => void)[] = []
afterEach(() => void answers.splice(0))
const late = (text: string) =>
  new Promise<string[]>(resolve => answers.push(() => resolve(['Ada', 'Alan'].filter(name => name.toLowerCase().startsWith(text.toLowerCase())))))

const useSheetOpen = (id: string) => useSyncExternalStore(sheets.subscribe, () => !!sheets.get()[id])

type Inside = 'popup' | 'tokens' | 'popover' | 'action' | 'actionNoAnchor' | 'popupInSheet' | 'actionInSheet' | 'actionOpenInSheet' | 'contextMenu' | 'contextMenuInSheet' | 'alertInPopover' | 'steps' | 'actionBesideSheet' | 'tokensLate'

function Window({ id, inside }: { readonly id: string; readonly inside: Inside }) {
  const open = useSheetOpen(id)
  const second = useSheetOpen(`${id}2`)
  const [step, setStep] = useState(0)
  const [bike, setBike] = useState<'road' | 'mtb'>('road')
  const [popover, setPopover] = useState(false)
  const [asking, setAsking] = useState(inside === 'actionOpenInSheet')
  const [alerting, setAlerting] = useState(false)
  const unload = useRef<HTMLButtonElement>(null)
  const popup = <PopUpButton label={`Bike ${id}`} options={OPTIONS} value={bike} onChange={setBike} />
  const actionNoAnchor = (
    <>
      <button type="button" onClick={() => setAsking(true)}>Unload {id}</button>
      <ActionSheet open={asking} onDismiss={() => setAsking(false)} title={`Unload ${id}`} actions={[{ label: 'Unload', onSelect: () => {} }]} />
    </>
  )
  return (
    <>
      {inside === 'popup' && popup}
      {inside === 'tokens' && (
        <TokenField<string> label={`To ${id}`} value={[]} onChange={() => {}} parse={text => [text]} format={text => text}
          suggest={text => ['Ada', 'Alan'].filter(name => name.toLowerCase().startsWith(text.toLowerCase()))} />
      )}
      {inside === 'tokensLate' && <TokenField<string> label={`To ${id}`} value={[]} onChange={() => {}} parse={text => [text]} format={text => text} suggest={late} />}
      {inside === 'popover' && (
        <Popover open={popover} onOpenChange={setPopover} label={`Filter ${id}`} trigger={props => <button type="button" {...props}>Filter {id}</button>}>
          <button type="button">Clear {id}</button>
        </Popover>
      )}
      {inside === 'action' && (
        <>
          <button ref={unload} type="button" onClick={() => setAsking(true)}>Unload {id}</button>
          <ActionSheet open={asking} onDismiss={() => setAsking(false)} anchor={unload} title={`Unload ${id}`} actions={[{ label: 'Unload', onSelect: () => {} }]} />
        </>
      )}
      {inside === 'actionNoAnchor' && actionNoAnchor}
      {inside === 'contextMenu' && <Row id={id} />}
      {inside === 'actionBesideSheet' && (
        <ActionSheet open={asking} onDismiss={() => setAsking(false)} title={`Remove ${id}`} actions={[{ label: 'Remove', onSelect: () => {} }]} />
      )}
      {inside === 'alertInPopover' && (
        <Popover open={popover} onOpenChange={setPopover} label={`Filter ${id}`} trigger={props => <button type="button" {...props}>Filter {id}</button>}>
          <button type="button" onClick={() => setAlerting(true)}>Delete {id}</button>
          <Alert open={alerting} title={`Delete ${id}?`} confirmLabel="Delete" destructive onConfirm={() => setAlerting(false)} onCancel={() => setAlerting(false)} />
        </Popover>
      )}
      {inside === 'steps' && (
        <>
          <button type="button" onClick={() => setStep(1)}>Start {id}</button>
          <Sheet open={step === 1} onDismiss={() => setStep(0)} title={`Step one ${id}`}>
            <button type="button" onClick={() => setStep(2)}>Next {id}</button>
          </Sheet>
          <Sheet open={step === 2} onDismiss={() => setStep(0)} title={`Step two ${id}`}>
            <TextField label={`Step name ${id}`} />
          </Sheet>
        </>
      )}
      <Sheet open={second} onDismiss={() => sheets.set(`${id}2`, false)} title={`Second ${id}`}>
        <TextField label={`Second name ${id}`} />
      </Sheet>
      <Sheet open={open || inside === 'popupInSheet' || inside === 'actionInSheet' || inside === 'actionOpenInSheet' || inside === 'contextMenuInSheet'} onDismiss={() => sheets.set(id, false)} title={`Sheet ${id}`}>
        <TextField label={`Name ${id}`} />
        {inside === 'popupInSheet' && popup}
        {(inside === 'actionInSheet' || inside === 'actionOpenInSheet') && actionNoAnchor}
        {inside === 'contextMenuInSheet' && <Row id={id} />}
        {inside === 'actionBesideSheet' && <button type="button" onClick={() => setAsking(true)}>Remove {id}</button>}
      </Sheet>
    </>
  )
}

/** A button with a context menu, as a list row would have. */
function Row({ id }: { readonly id: string }) {
  const { target, menu } = useContextMenu({ label: `Actions for ${id}`, items: () => [menuAction('Open', () => {})] })
  return (
    <>
      <button type="button" {...target}>Row {id}</button>
      {menu}
    </>
  )
}

/** Two windows, `a` and `b`, each holding what `inside` names; `a` is the key window. */
function mount(inside: Record<'a' | 'b', Inside>, strict = false) {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  const tree = (
    <DeskProvider desk={desk}>
      <Row id="desk" />
      <Desktop title={id => id} renderWindow={id => <Window id={id} inside={inside[id as 'a' | 'b']} />} />
    </DeskProvider>
  )
  render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  act(() => {
    desk.open('b')
    desk.float('b', { x: 500, y: 100, width: 400, height: 300 })
    desk.open('a')
    desk.float('a', { x: 50, y: 100, width: 400, height: 300 })
  })
  return desk
}

const sheet = (id: string) => screen.queryByRole('dialog', { name: `Sheet ${id}` })

describe('A window’s sheet opening over what floats beside its controls (desk#536)', () => {
  it('closes a pop-up button’s open list; the focus goes into the sheet, and the first Escape closes the sheet', async () => {
    const user = userEvent.setup()
    mount({ a: 'popup', b: 'popup' })
    await user.click(screen.getByRole('button', { name: /Bike a/ }))
    expect(screen.getByRole('listbox', { name: 'Bike a' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Bike a/ }))
  })

  it('closes a token field’s suggestions; the focus goes into the sheet, and the first Escape closes the sheet', async () => {
    const user = userEvent.setup()
    mount({ a: 'tokens', b: 'tokens' })
    await user.click(screen.getByRole('combobox', { name: 'To a' }))
    await user.keyboard('a')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
  })

  it('keeps a token field’s suggestions closed as an answer comes after the sheet, whether the list was open or not yet', async () => {
    const user = userEvent.setup()
    mount({ a: 'tokensLate', b: 'tokens' })
    await user.click(screen.getByRole('combobox', { name: 'To a' }))
    await user.keyboard('a')
    await act(async () => answers.shift()!())
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('d')
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('listbox')).toBeNull()
    await act(async () => answers.shift()!())
    expect(screen.queryByRole('listbox')).toBeNull()
    await act(async () => sheets.set('a', false))
    await user.click(screen.getByRole('combobox', { name: 'To a' }))
    await user.keyboard('{Backspace}{Backspace}a')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(answers.length).toBeGreaterThan(0)
    await act(async () => sheets.set('a', true))
    await act(async () => answers.splice(0).forEach(answer => answer()))
    expect(sheet('a')).toBeTruthy()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('closes a popover, as a window in front of it would; the focus goes into the sheet, and the first Escape closes the sheet', async () => {
    const user = userEvent.setup()
    mount({ a: 'popover', b: 'popover' })
    await user.click(screen.getByRole('button', { name: 'Filter a' }))
    expect(screen.getByRole('dialog', { name: 'Filter a' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('dialog', { name: 'Filter a' })).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filter a' }))
  })

  it('closes an action sheet; the focus goes into the sheet, and the first Escape closes the sheet', async () => {
    const user = userEvent.setup()
    mount({ a: 'action', b: 'action' })
    await user.click(screen.getByRole('button', { name: 'Unload a' }))
    expect(screen.getByRole('menu', { name: 'Unload a' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('menu', { name: 'Unload a' })).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unload a' }))
  })

  it('leaves open a list in another window: a sheet in window a doesn’t close window b’s', async () => {
    const user = userEvent.setup()
    const desk = mount({ a: 'popup', b: 'popup' })
    act(() => desk.focus('b'))
    await user.click(screen.getByRole('button', { name: /Bike b/ }))
    expect(screen.getByRole('listbox', { name: 'Bike b' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(sheet('a')).toBeTruthy()
    expect(screen.getByRole('listbox', { name: 'Bike b' })).toBeTruthy()
  })

  it('leaves open a list drawn inside the sheet: its own sheet attaching (StrictMode runs it twice) and one in another window', async () => {
    const user = userEvent.setup()
    mount({ a: 'popupInSheet', b: 'popup' }, true)
    await user.click(within(sheet('a')!).getByRole('button', { name: /Bike a/ }))
    expect(screen.getByRole('listbox', { name: 'Bike a' })).toBeTruthy()
    await act(async () => sheets.set('b', true))
    expect(sheet('b')).toBeTruthy()
    expect(screen.getByRole('listbox', { name: 'Bike a' })).toBeTruthy()
    await user.click(within(screen.getByRole('listbox', { name: 'Bike a' })).getByRole('option', { name: 'MTB' }))
    expect(within(sheet('a')!).getByRole('button', { name: /Bike a/ }).textContent).toContain('MTB')
  })

  it('closes a list drawn inside a sheet as a second sheet attaches to that window over it; the focus goes back there', async () => {
    const user = userEvent.setup()
    mount({ a: 'popupInSheet', b: 'popup' })
    await user.click(within(sheet('a')!).getByRole('button', { name: /Bike a/ }))
    expect(screen.getByRole('listbox', { name: 'Bike a' })).toBeTruthy()
    await act(async () => sheets.set('a2', true))
    expect(screen.queryByRole('listbox')).toBeNull()
    const second = screen.getByRole('dialog', { name: 'Second a' })
    expect(second.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Second a' })).toBeNull()
    expect(document.activeElement).toBe(within(sheet('a')!).getByRole('button', { name: /Bike a/ }))
  })

  it('closes an action sheet with no anchor; the focus goes into the sheet, and back to the button that opened the action sheet', async () => {
    const user = userEvent.setup()
    mount({ a: 'actionNoAnchor', b: 'action' })
    await user.click(screen.getByRole('button', { name: 'Unload a' }))
    expect(screen.getByRole('menu', { name: 'Unload a' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('menu', { name: 'Unload a' })).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unload a' }))
  })

  it('leaves open an action sheet with no anchor opened in a sheet, as a sheet attaches to another window', async () => {
    const user = userEvent.setup()
    mount({ a: 'actionInSheet', b: 'popup' })
    await user.click(within(sheet('a')!).getByRole('button', { name: 'Unload a' }))
    expect(screen.getByRole('menu', { name: 'Unload a' })).toBeTruthy()
    await act(async () => sheets.set('b', true))
    expect(sheet('b')).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Unload a' })).toBeTruthy()
  })

  it('closes an action sheet with no anchor opened in a sheet as a second sheet attaches over it; the focus goes back to its opener', async () => {
    const user = userEvent.setup()
    mount({ a: 'actionInSheet', b: 'popup' })
    await user.click(within(sheet('a')!).getByRole('button', { name: 'Unload a' }))
    await act(async () => sheets.set('a2', true))
    expect(screen.queryByRole('menu', { name: 'Unload a' })).toBeNull()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Second a' })).toBeNull()
    expect(document.activeElement).toBe(within(sheet('a')!).getByRole('button', { name: 'Unload a' }))
  })

  it('leaves open an action sheet with no anchor that opens with the sheet it is in, as that sheet attaches', async () => {
    mount({ a: 'actionOpenInSheet', b: 'popup' })
    await act(async () => {})
    expect(sheet('a')).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Unload a' })).toBeTruthy()
  })

  it('leaves open an action sheet a sheet’s button opens, drawn beside that sheet, as a sheet attaches to another window', async () => {
    const user = userEvent.setup()
    mount({ a: 'actionBesideSheet', b: 'popup' })
    act(() => sheets.set('a', true))
    await user.click(within(sheet('a')!).getByRole('button', { name: 'Remove a' }))
    expect(screen.getByRole('menu', { name: 'Remove a' })).toBeTruthy()
    await act(async () => sheets.set('b', true))
    expect(sheet('b')).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Remove a' })).toBeTruthy()
    await act(async () => sheets.set('a2', true))
    expect(screen.queryByRole('menu', { name: 'Remove a' })).toBeNull()
  })

  it('closes a context menu; the focus goes into the sheet, the first Escape closes the sheet, and the focus goes back to the row', async () => {
    const user = userEvent.setup()
    mount({ a: 'contextMenu', b: 'contextMenu' })
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Row a' }), { clientX: 100, clientY: 150 })
    expect(screen.getByRole('menu', { name: 'Actions for a' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(screen.queryByRole('menu', { name: 'Actions for a' })).toBeNull()
    expect(sheet('a')?.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(sheet('a')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Row a' }))
  })

  it('leaves open a context menu in another window, or in the sheet that covers its own, until a second sheet covers it', async () => {
    mount({ a: 'contextMenuInSheet', b: 'contextMenu' })
    fireEvent.contextMenu(within(sheet('a')!).getByRole('button', { name: 'Row a' }), { clientX: 100, clientY: 150 })
    expect(screen.getByRole('menu', { name: 'Actions for a' })).toBeTruthy()
    await act(async () => sheets.set('b', true))
    expect(screen.getByRole('menu', { name: 'Actions for a' })).toBeTruthy()
    await act(async () => sheets.set('a2', true))
    expect(screen.queryByRole('menu', { name: 'Actions for a' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Second a' }).contains(document.activeElement)).toBe(true)
  })

  it('leaves open a context menu opened outside any window, as the dock’s is, as a window’s sheet attaches', async () => {
    mount({ a: 'popup', b: 'popup' })
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Row desk' }), { clientX: 10, clientY: 10 })
    expect(screen.getByRole('menu', { name: 'Actions for desk' })).toBeTruthy()
    await act(async () => sheets.set('a', true))
    expect(sheet('a')).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Actions for desk' })).toBeTruthy()
  })

  it('leaves open a popover an alert opens from, and gives the focus back into it after Cancel', async () => {
    const user = userEvent.setup()
    mount({ a: 'alertInPopover', b: 'popup' })
    await user.click(screen.getByRole('button', { name: 'Filter a' }))
    await user.click(screen.getByRole('button', { name: 'Delete a' }))
    const alert = screen.getByRole('alertdialog', { name: 'Delete a?' })
    expect(screen.getByRole('dialog', { name: 'Filter a', hidden: true })).toBeTruthy()
    await user.click(within(alert).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    const popover = screen.getByRole('dialog', { name: 'Filter a' })
    expect(popover.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(within(popover).getByRole('button', { name: 'Delete a' }))
  })

  it('gives the focus back to the opener when one sheet gives way to the next in the same window', async () => {
    const user = userEvent.setup()
    mount({ a: 'steps', b: 'popup' })
    await user.click(screen.getByRole('button', { name: 'Start a' }))
    await user.click(screen.getByRole('button', { name: 'Next a' }))
    const two = screen.getByRole('dialog', { name: 'Step two a' })
    expect(two.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Step two a' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start a' }))
  })
})
