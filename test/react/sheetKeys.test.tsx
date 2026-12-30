// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { Alert, Button, Desktop, DeskProvider, MenuBar, menuCommand, PopUpButton, Sheet, TextField, useCommand, useShortcuts } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/*
 * A window's sheet is drawn in its window, but React's events go up React's tree: a key handler on a component that
 * holds the <Sheet> heard the keys typed in it, so Delete in the sheet's field deleted the list's selection behind it
 * (desk#528). The sheet keeps them from what it covers; the native event still goes on to the window and the document,
 * where Desk's shortcuts, the menus and the Escape layers listen.
 */

const KEYS = ['Delete', 'Backspace', 'Enter'] as const

/** What a window's content heard, from React handlers on an ancestor of the sheet and from inside the sheet. */
function heard() {
  return { behind: vi.fn(), behindUp: vi.fn(), inside: vi.fn(), save: vi.fn(), dismissed: vi.fn(), newRide: vi.fn(), trash: vi.fn() }
}
type Heard = ReturnType<typeof heard>

const keyOf = (fn: (key: string) => void) => (event: ReactKeyboardEvent) => fn(event.key)

function Rides({ calls, sheet, setSheet }: { readonly calls: Heard; readonly sheet: boolean; readonly setSheet: (open: boolean) => void }) {
  useCommand('rides.new', calls.newRide, { at: 'app' })
  useCommand('rides.trash', calls.trash)
  useShortcuts({ 'mod+n': 'rides.new', 'mod+backspace': 'rides.trash' })
  return (
    // A list that deletes its selection on Delete or Backspace and opens it on Return, as Mail's does.
    <div role="listbox" aria-label="Rides" tabIndex={0} onKeyDown={keyOf(calls.behind)} onKeyUp={keyOf(calls.behindUp)}>
      <Sheet
        open={sheet}
        onDismiss={() => {
          calls.dismissed()
          setSheet(false)
        }}
        title="Export rides"
        actions={<><Button onClick={() => setSheet(false)}>Cancel</Button><Button intent="default" onClick={calls.save}>Save</Button></>}
      >
        <div onKeyDown={keyOf(calls.inside)}>
          <TextField label="File name" defaultValue="rides.csv" />
        </div>
      </Sheet>
    </div>
  )
}

function draw() {
  const desk = createDesk()
  desk.open('rides')
  const calls = heard()
  let setSheet: (open: boolean) => void = () => {}
  function Window() {
    const [sheet, set] = useState(true)
    setSheet = set
    return <Rides calls={calls} sheet={sheet} setSheet={set} />
  }
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={() => <Window />} />
    </DeskProvider>,
  )
  return { desk, calls, setSheet: (open: boolean) => act(() => setSheet(open)) }
}

const field = () => screen.getByRole('textbox', { name: 'File name' })
const save = () => screen.getByRole('button', { name: 'Save' })

describe("a window's Sheet keeps its keys from what it covers (desk#528)", () => {
  it('a key handler on a React ancestor of the sheet hears no Delete, Backspace or Return typed in its field', () => {
    const { calls } = draw()
    expect(screen.getByRole('dialog').closest('[data-desk-window="rides"]')).toBeTruthy()
    for (const key of KEYS) {
      fireEvent.keyDown(field(), { key })
      fireEvent.keyUp(field(), { key })
    }
    expect(calls.behind).not.toHaveBeenCalled()
    expect(calls.behindUp).not.toHaveBeenCalled()
  })

  it('nor on its buttons', () => {
    const { calls } = draw()
    act(() => save().focus())
    for (const key of ['Delete', 'Backspace']) {
      fireEvent.keyDown(save(), { key })
      fireEvent.keyUp(save(), { key })
    }
    expect(calls.behind).not.toHaveBeenCalled()
    expect(calls.behindUp).not.toHaveBeenCalled()
  })

  it('nor typed with a real keyboard: Return in the field performs the default button, and only that', async () => {
    const { calls } = draw()
    const user = userEvent.setup()
    await user.click(field())
    await user.keyboard('{Backspace}{Delete}{Enter}')
    expect(calls.save).toHaveBeenCalledOnce()
    expect(calls.behind).not.toHaveBeenCalled()
    expect(calls.behindUp).not.toHaveBeenCalled()
  })

  it('hears them again once the sheet closes', () => {
    const { calls, setSheet } = draw()
    setSheet(false)
    const list = screen.getByRole('listbox', { name: 'Rides' })
    for (const key of KEYS) {
      fireEvent.keyDown(list, { key })
      fireEvent.keyUp(list, { key })
    }
    expect(calls.behind.mock.calls.map(([key]) => key)).toEqual([...KEYS])
    expect(calls.behindUp.mock.calls.map(([key]) => key)).toEqual([...KEYS])
  })

  it('a handler inside the sheet still hears them', () => {
    const { calls } = draw()
    for (const key of KEYS) fireEvent.keyDown(field(), { key })
    expect(calls.inside.mock.calls.map(([key]) => key)).toEqual([...KEYS])
  })

  // The scrim ends the walk after the panel's own handler (Return) and those in its content have run, not before.
  it('one Return is heard by a handler in its content and by the sheet itself, which presses Save, and not behind', () => {
    const { calls } = draw()
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(calls.inside.mock.calls).toEqual([['Enter']])
    expect(calls.save).toHaveBeenCalledOnce()
    expect(calls.behind).not.toHaveBeenCalled()
  })

  it('Escape still dismisses the sheet through the layers', () => {
    const { calls } = draw()
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(calls.dismissed).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls.behind).not.toHaveBeenCalled()
  })

  it('the native event still reaches listeners on the document and the window', () => {
    draw()
    const onDocument = vi.fn()
    const onWindow = vi.fn()
    const toDocument = (event: KeyboardEvent) => onDocument(event.key)
    const toWindow = (event: KeyboardEvent) => onWindow(event.key)
    const types = ['keydown', 'keyup', 'keypress'] as const
    for (const type of types) {
      document.addEventListener(type, toDocument)
      addEventListener(type, toWindow)
    }
    try {
      fireEvent.keyDown(field(), { key: 'Delete' })
      fireEvent.keyDown(save(), { key: 'Backspace' })
      fireEvent.keyUp(save(), { key: 'Backspace' })
      fireEvent.keyPress(field(), { key: 'a', charCode: 97 })
    } finally {
      for (const type of types) {
        document.removeEventListener(type, toDocument)
        removeEventListener(type, toWindow)
      }
    }
    expect(onDocument.mock.calls).toEqual([['Delete'], ['Backspace'], ['Backspace'], ['a']])
    expect(onWindow.mock.calls).toEqual([['Delete'], ['Backspace'], ['Backspace'], ['a']])
  })

  // desk#526's rules for what answers in a sheet are kept by listeners on the window: they must still hear its keys.
  it("an app's shortcut still runs from the sheet; the window's own still doesn't", () => {
    const { calls } = draw()
    act(() => save().focus())
    // Ctrl or ⌘, whichever is mod here: one of the two runs it.
    fireEvent.keyDown(save(), { key: 'n', ctrlKey: true })
    fireEvent.keyDown(save(), { key: 'n', metaKey: true })
    expect(calls.newRide).toHaveBeenCalledOnce()
    fireEvent.keyDown(save(), { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(save(), { key: 'Backspace', metaKey: true })
    expect(calls.trash).not.toHaveBeenCalled()
  })

  it("a menu bar item's shortcut still runs from the sheet", () => {
    const exported = vi.fn()
    function App({ children }: { readonly children: ReactNode }) {
      useCommand('rides.export', exported, { at: 'app' })
      return <>{children}</>
    }
    const desk = createDesk()
    desk.open('rides')
    const calls = heard()
    render(
      <DeskProvider desk={desk}>
        <App>
          <MenuBar menus={[{ id: 'rides', label: 'Rides', items: [menuCommand('Export…', 'rides.export', { shortcut: 'mod+e' })] }]} />
          <Desktop title={id => id} renderWindow={() => <Rides calls={calls} sheet setSheet={() => {}} />} />
        </App>
      </DeskProvider>,
    )
    fireEvent.keyDown(field(), { key: 'e', ctrlKey: true })
    fireEvent.keyDown(field(), { key: 'e', metaKey: true })
    expect(exported).toHaveBeenCalledOnce()
    expect(calls.behind).not.toHaveBeenCalled()
  })
})

// Desk's own lists, drawn in the body from inside a sheet, are still the sheet's in React: they keep their keys (desk#529).
describe("a PopUpButton in a window's Sheet (desk#528)", () => {
  function Form({ behind }: { readonly behind: () => void }) {
    const [open, setOpen] = useState(true)
    const [bike, setBike] = useState<'road' | 'gravel' | 'mtb'>('road')
    return (
      <div onKeyDown={behind}>
        <Sheet open={open} title="New ride" onDismiss={() => setOpen(false)}>
          <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'gravel', label: 'Gravel' }, { value: 'mtb', label: 'MTB' }]} value={bike} onChange={setBike} />
        </Sheet>
      </div>
    )
  }

  it('takes the arrows and Return, and Escape closes the list alone, then the sheet', async () => {
    const desk = createDesk()
    desk.open('rides')
    const behind = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Form behind={behind} />} />
      </DeskProvider>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: /Bike/ })
    expect(button.closest('[data-desk-window="rides"]')).toBeTruthy()
    act(() => button.focus())
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('listbox', { name: 'Bike' }))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(button.textContent).toContain('Gravel')
    expect(document.activeElement).toBe(button)
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'New ride' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'New ride' })).toBeNull()
    expect(behind).not.toHaveBeenCalled()
  })
})

/*
 * A desk-level sheet and an Alert are modal to the whole desk: their scrims stop the key outright, the native event
 * too, so no shortcut behind them runs. A React ancestor hears nothing from them either; that is not new.
 */
describe('a desk-level Sheet and an Alert keep their keys from React ancestors too (desk#528)', () => {
  it('a desk-level sheet', () => {
    const behind = vi.fn()
    const behindUp = vi.fn()
    render(
      <div onKeyDown={keyOf(behind)} onKeyUp={keyOf(behindUp)}>
        <Sheet open title="New ride" onDismiss={() => {}} actions={<Button intent="default">Create</Button>}>
          <TextField label="Name" />
        </Sheet>
      </div>,
    )
    expect((screen.getByRole('dialog').parentElement as HTMLElement).dataset.level).toBe('desk')
    const name = screen.getByRole('textbox', { name: 'Name' })
    for (const key of KEYS) {
      fireEvent.keyDown(name, { key })
      fireEvent.keyUp(name, { key })
    }
    expect(behind).not.toHaveBeenCalled()
    expect(behindUp).not.toHaveBeenCalled()
  })

  it('an Alert, from a window too', () => {
    const desk = createDesk()
    desk.open('rides')
    const behind = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <div onKeyDown={keyOf(behind)}>
              <Alert open title="Delete this ride?" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />
            </div>
          )}
        />
      </DeskProvider>,
    )
    const alert = screen.getByRole('alertdialog')
    for (const key of KEYS) fireEvent.keyDown(within(alert).getByRole('button', { name: 'Delete' }), { key })
    expect(behind).not.toHaveBeenCalled()
  })
})

describe("what else a window's Sheet keeps, and what it doesn't (desk#528)", () => {
  function inWindow(content: () => ReactNode) {
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={content} />
      </DeskProvider>,
    )
  }

  it('an onKeyPress around it hears nothing typed in it', () => {
    const behind = vi.fn()
    inWindow(() => (
      <div onKeyPress={keyOf(behind)}>
        <Sheet open title="Export rides" onDismiss={() => {}}>
          <TextField label="File name" />
        </Sheet>
      </div>
    ))
    fireEvent.keyPress(field(), { key: 'a', charCode: 97 })
    expect(behind).not.toHaveBeenCalled()
  })

  // React's capture phase runs from the root down before the key reaches the sheet: the sheet can't end it, so an
  // ancestor's onKeyDownCapture still hears, as the README says.
  it('an onKeyDownCapture around it still hears, as it runs before the key reaches the sheet', () => {
    const capture = vi.fn()
    inWindow(() => (
      <div onKeyDownCapture={keyOf(capture)}>
        <Sheet open title="Export rides" onDismiss={() => {}}>
          <TextField label="File name" />
        </Sheet>
      </div>
    ))
    fireEvent.keyDown(field(), { key: 'Delete' })
    expect(capture.mock.calls).toEqual([['Delete']])
  })

  it('a sheet opened from a sheet keeps its keys from the sheet under it, and Return presses its own default alone', () => {
    const outerSave = vi.fn()
    const innerSave = vi.fn()
    const inOuter = vi.fn()
    const behind = vi.fn()
    inWindow(() => (
      <div onKeyDown={keyOf(behind)}>
        <Sheet open title="Export rides" onDismiss={() => {}} actions={<Button intent="default" onClick={outerSave}>Save</Button>}>
          <div onKeyDown={keyOf(inOuter)}>
            <Sheet open title="Replace rides.csv?" onDismiss={() => {}} actions={<Button intent="default" onClick={innerSave}>Replace</Button>}>
              <TextField label="New name" />
            </Sheet>
          </div>
        </Sheet>
      </div>
    ))
    const name = screen.getByRole('textbox', { name: 'New name' })
    for (const key of KEYS) fireEvent.keyDown(name, { key })
    expect(innerSave).toHaveBeenCalledOnce()
    expect(outerSave).not.toHaveBeenCalled()
    expect(inOuter).not.toHaveBeenCalled()
    expect(behind).not.toHaveBeenCalled()
  })

  it("an Alert in a window keeps its key-ups and key presses from what it covers too", () => {
    const behindUp = vi.fn()
    const behindPress = vi.fn()
    inWindow(() => (
      <div onKeyUp={keyOf(behindUp)} onKeyPress={keyOf(behindPress)}>
        <Alert open title="Delete this ride?" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />
      </div>
    ))
    const alert = screen.getByRole('alertdialog')
    const confirm = within(alert).getByRole('button', { name: 'Delete' })
    // Only React's walk stops: the native key-ups and key presses still reach the document.
    const reached: string[] = []
    const note = (e: Event) => reached.push(e.type)
    document.addEventListener('keyup', note)
    document.addEventListener('keypress', note)
    try {
      for (const key of KEYS) fireEvent.keyUp(confirm, { key })
      fireEvent.keyPress(confirm, { key: 'a', charCode: 97 })
    } finally {
      document.removeEventListener('keyup', note)
      document.removeEventListener('keypress', note)
    }
    expect(behindUp).not.toHaveBeenCalled()
    expect(behindPress).not.toHaveBeenCalled()
    expect(reached).toEqual([...KEYS.map(() => 'keyup'), 'keypress'])
  })
})
