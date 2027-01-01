// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, onDesk, perform } from '../../src/core/index.js'
import { Alert, AppFrame, Button, Desktop, DeskProvider, Disclosure, Dock, dockItem, DragProvider, InfoTip, MenuBar, menuCommand, Popover, RadioGroup, SegmentedControl, Sheet, TextField, ToastProvider, useCommand, useDeskState, useDraggable, useShortcuts, useToast } from '../../src/react/index.js'

afterEach(cleanup)

describe('Popover', () => {
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button">Before</button>
        <Popover
          open={open}
          onOpenChange={setOpen}
          label="Ride filters"
          trigger={props => <Button {...props}>Filters</Button>}
        >
          <TextField label="Longer than" defaultValue="50" />
        </Popover>
      </>
    )
  }

  it('opens from its trigger and says so', () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Filters' })
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('moves focus in, and gives it back when it closes', () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Filters' })
    act(() => trigger.focus())
    fireEvent.click(trigger)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Longer than' }))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes when its trigger is pressed again, and stays closed', () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Filters' })
    fireEvent.click(trigger)
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('closes when the pointer goes down outside', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Before' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Tab inside while it is open', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const field = screen.getByRole('textbox', { name: 'Longer than' })
    await user.tab()
    expect(document.activeElement).toBe(field)
  })

  it('keeps Shift+Tab inside when the popover itself has focus, as after a press on its text', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const dialog = screen.getByRole('dialog')
    act(() => dialog.focus())
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Longer than' }))
  })

  it('brings Shift+Tab back in when nothing has focus, as after a press on nothing in particular', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    act(() => (document.activeElement as HTMLElement).blur())
    fireEvent.keyDown(document.body, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Longer than' }))
  })
})

describe('Tab inside a popover whose controls are one tab stop each', () => {
  it('goes round its tab stops only, past the options a segmented control keeps out of Tab, both ways', async () => {
    const user = userEvent.setup()
    function Filters() {
      const [open, setOpen] = useState(false)
      const [bike, setBike] = useState('road')
      return (
        <Popover open={open} onOpenChange={setOpen} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
          <Button>Reset</Button>
          <SegmentedControl label="Bike" value={bike} onChange={setBike}
            options={[{ value: 'all', label: 'All' }, { value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} />
        </Popover>
      )
    }
    render(<Filters />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const reset = screen.getByRole('button', { name: 'Reset' })
    const road = screen.getByRole('radio', { name: 'Road' })
    expect(document.activeElement).toBe(reset)
    await user.tab()
    expect(document.activeElement).toBe(road)
    await user.tab()
    expect(document.activeElement).toBe(reset)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(road)
  })

  it('goes round past the radios of a group that has a choice: the group is one tab stop', async () => {
    const user = userEvent.setup()
    function Sort() {
      const [open, setOpen] = useState(false)
      const [by, setBy] = useState('date')
      return (
        <Popover open={open} onOpenChange={setOpen} label="Sort rides" trigger={props => <Button {...props}>Sort</Button>}>
          <Button>Reset</Button>
          <RadioGroup label="Sort by" value={by} onChange={setBy}
            options={[{ value: 'date', label: 'Date' }, { value: 'distance', label: 'Distance' }, { value: 'climb', label: 'Climb' }]} />
        </Popover>
      )
    }
    render(<Sort />)
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }))
    const reset = screen.getByRole('button', { name: 'Reset' })
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Date' }))
    await user.tab()
    expect(document.activeElement).toBe(reset)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Date' }))
  })
  it('goes round past what a folded disclosure holds, and a hidden input: neither is a tab stop', () => {
    function Filters() {
      const [open, setOpen] = useState(false)
      return (
        <Popover open={open} onOpenChange={setOpen} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
          <Button>Reset</Button>
          <Disclosure label="Advanced" open={false} onOpenChange={() => {}}>
            <TextField label="Longer than" />
          </Disclosure>
          <input type="hidden" name="units" value="km" />
        </Popover>
      )
    }
    render(<Filters />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const reset = screen.getByRole('button', { name: 'Reset' })
    const advanced = screen.getByRole('button', { name: 'Advanced' })
    act(() => advanced.focus())
    fireEvent.keyDown(advanced, { key: 'Tab' })
    expect(document.activeElement).toBe(reset)
    fireEvent.keyDown(reset, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(advanced)
  })
})

describe('Popover placement', () => {
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

  it('floats over its window instead of growing it, kept inside the window\'s edges', () => {
    render(
      <div data-desk-window="docs">
        <Popover open onOpenChange={() => {}} label="About dates" trigger={props => <Button {...props}>i</Button>}>
          <p>Dates are the document's own.</p>
        </Popover>
      </div>,
    )
    const dialog = screen.getByRole('dialog', { name: 'About dates' })
    // Drawn in the body, not in the window's content, so opening it cannot change the content's size.
    expect(dialog.parentElement).toBe(document.body)

    const frame = document.querySelector<HTMLElement>('[data-desk-window]') as HTMLElement
    const trigger = screen.getByRole('button', { name: 'i' })
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 400, 300))
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(370, 260, 18, 18))
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 240, 120))
    act(() => { window.dispatchEvent(new Event('resize')) })

    // A trigger at the bottom right: pulled in from the right edge, and flipped above for room.
    expect(dialog.style.left).toBe(`${400 - 8 - 240}px`)
    expect(dialog.style.top).toBe(`${260 - 6 - 120}px`)
    expect(dialog.dataset.side).toBe('above')
  })

  it('opens above its control and lines up with its far edge when asked, where there is room', () => {
    render(
      <div data-desk-window="docs">
        <Popover open onOpenChange={() => {}} label="About dates" placement="above" align="end" trigger={props => <Button {...props}>i</Button>}>
          <p>Dates are the document's own.</p>
        </Popover>
      </div>,
    )
    const dialog = screen.getByRole('dialog', { name: 'About dates' })
    vi.spyOn(document.querySelector('[data-desk-window]') as HTMLElement, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1024, 768))
    vi.spyOn(screen.getByRole('button', { name: 'i' }), 'getBoundingClientRect').mockReturnValue(rect(400, 300, 18, 18))
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 240, 120))
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(dialog.style.left).toBe(`${418 - 240}px`)
    expect(dialog.style.top).toBe(`${300 - 6 - 120}px`)
    expect(dialog.dataset.side).toBe('above')
  })

  function Long({ lines = 40 }: { readonly lines?: number }) {
    return (
      <div data-desk-window="readout">
        <Popover open onOpenChange={() => {}} label="About this readout" trigger={props => <Button {...props}>i</Button>}>
          {Array.from({ length: lines }, (_, i) => <p key={i}>Paragraph {i + 1} of the notes.</p>)}
        </Popover>
      </div>
    )
  }

  function placed(frameRect: DOMRect, height: number) {
    const frame = document.querySelector<HTMLElement>('[data-desk-window]') as HTMLElement
    const trigger = screen.getByRole('button', { name: 'i' })
    const dialog = screen.getByRole('dialog')
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(frameRect)
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(20, 40, 18, 18))
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 300, height))
    act(() => { window.dispatchEvent(new Event('resize')) })
    return dialog
  }

  it('holds a tall popover to the room below its trigger, so the rest scrolls inside it', () => {
    render(<Long />)
    // A window the height of the viewport (jsdom's is 768), a popover of 2000 px under an (i) near its top.
    const dialog = placed(rect(0, 0, 1024, 768), 2000)
    expect(dialog.dataset.side).toBe('below')
    expect(dialog.style.top).toBe(`${40 + 18 + 6}px`)
    expect(dialog.style.maxHeight).toBe(`${768 - 8 - (40 + 18) - 6}px`)
  })

  it('stays on the screen when its window reaches past the screen\'s foot', () => {
    render(<Long />)
    // The window runs 600 px below the viewport: the room is the viewport's, not the window's.
    const dialog = placed(rect(0, 0, 1024, 768 + 600), 2000)
    expect(dialog.style.maxHeight).toBe(`${768 - 8 - (40 + 18) - 6}px`)
  })

  it('stays on the screen when its window reaches past the screen\'s top and right edge', () => {
    render(<Long />)
    // The window starts 300 px above the viewport and runs 400 px past its right edge; the (i) is near that edge.
    const dialog = placed(rect(-100, -300, 1024 + 500, 768 + 600), 2000)
    vi.spyOn(screen.getByRole('button', { name: 'i' }), 'getBoundingClientRect').mockReturnValue(rect(1000, 400, 18, 18))
    act(() => { window.dispatchEvent(new Event('resize')) })
    // Above has the more room, counted from the viewport's top, not the window's.
    expect(dialog.dataset.side).toBe('above')
    expect(dialog.style.maxHeight).toBe(`${400 - 8 - 6}px`)
    expect(dialog.style.top).toBe(`${8}px`)
    // Pulled in from the viewport's right edge, not the window's.
    expect(dialog.style.left).toBe(`${1024 - 8 - 300}px`)
  })

  it('is held to its room even when it fits, so what grows later scrolls rather than running off', () => {
    render(<Long lines={2} />)
    const dialog = placed(rect(0, 0, 1024, 768), 100)
    expect(dialog.style.maxHeight).toBe(`${768 - 8 - (40 + 18) - 6}px`)
  })

  it('keeps where it was scrolled to: its own scrolling never places it again, and placing it again keeps the place', () => {
    render(<Long />)
    const dialog = placed(rect(0, 0, 1024, 768), 2000)
    // As a browser does: measuring it with its limit let go puts it back at its top.
    vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => {
      dialog.scrollTop = 0
      return rect(0, 0, 300, 2000)
    })
    const top = dialog.style.top
    // Its control has moved, so placing it now would show: its own scrolling must not.
    vi.spyOn(screen.getByRole('button', { name: 'i' }), 'getBoundingClientRect').mockReturnValue(rect(20, 140, 18, 18))
    dialog.scrollTop = 500
    act(() => { dialog.dispatchEvent(new Event('scroll')) })
    expect(dialog.scrollTop).toBe(500)
    expect(dialog.style.top).toBe(top)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(dialog.style.top).toBe(`${140 + 18 + 6}px`)
    expect(dialog.scrollTop).toBe(500)
  })

  it('follows its control when what is under it scrolls', () => {
    render(<Long />)
    const dialog = placed(rect(0, 0, 1024, 768), 200)
    const trigger = screen.getByRole('button', { name: 'i' })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(20, 140, 18, 18))
    act(() => { document.dispatchEvent(new Event('scroll')) })
    expect(dialog.style.top).toBe(`${140 + 18 + 6}px`)
  })

  it('is placed again when what it shows changes size', () => {
    const observed: { callback: () => void, target: Element | null }[] = []
    vi.stubGlobal('ResizeObserver', class {
      readonly entry: { callback: () => void, target: Element | null }
      constructor(callback: () => void) {
        this.entry = { callback, target: null }
        observed.push(this.entry)
      }
      observe(target: Element) { this.entry.target = target }
      disconnect() {}
    })
    try {
      render(<Long lines={2} />)
      const dialog = placed(rect(0, 0, 1024, 768), 100)
      const watcher = observed.find(o => o.target?.classList.contains('desk-popover-content'))
      expect(watcher?.target?.parentElement).toBe(dialog)
      // Grown past the room below: it flips above, where there is more.
      const trigger = screen.getByRole('button', { name: 'i' })
      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(20, 600, 18, 18))
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 300, 400))
      act(() => watcher?.callback())
      expect(dialog.dataset.side).toBe('above')
      expect(dialog.style.top).toBe(`${600 - 6 - 400}px`)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('takes focus itself when it holds nothing to tab to, so its keys scroll it', () => {
    render(<Long lines={3} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(dialog)
  })

  it('keeps Tab and Shift+Tab on itself when it holds nothing to tab to', async () => {
    const user = userEvent.setup()
    render(<><button type="button">Before</button><Long lines={3} /><button type="button">After</button></>)
    const dialog = screen.getByRole('dialog')
    await user.tab()
    expect(document.activeElement).toBe(dialog)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(dialog)
  })

  it('leaves Tab alone once focus has been moved out of a popover that holds nothing to tab to', async () => {
    const user = userEvent.setup()
    render(<><button type="button">Before</button><Long lines={3} /><button type="button">After</button></>)
    act(() => screen.getByRole('button', { name: 'Before' }).focus())
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'i' }))
  })
})

/*
 * Drawn in the body, a popover no longer moves or hides with its window: one moved from the keyboard or a host's menu
 * fires no scroll or resize, and a minimized one stays mounted (desk#529).
 */
describe('Popover in a window that moves or is minimized', () => {
  afterEach(() => vi.restoreAllMocks())

  function InWindow() {
    const [open, setOpen] = useState(false)
    return (
      <Popover open={open} onOpenChange={setOpen} label="Ride filters" trigger={props => <button type="button" className="trigger" {...props}>Filters</button>}>
        <p>Longer than 50 km</p>
      </Popover>
    )
  }

  function mount() {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <InWindow />} /></DeskProvider>)
    act(() => {
      desk.open('rides')
      desk.float('rides', { x: 100, y: 100, width: 400, height: 300 })
    })
    return desk
  }

  it('follows its control as its window moves', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const frame = this.closest<HTMLElement>('[data-desk-window]')
      const [x, y] = [parseFloat(frame?.style.left ?? '') || 0, parseFloat(frame?.style.top ?? '') || 0]
      const box = this.matches('[data-desk-window]') ? { left: x, top: y, right: x + 400, bottom: y + 300 }
        : this.matches('.trigger') ? { left: x + 20, top: y + 40, right: x + 120, bottom: y + 64 }
        : this.matches('.desk-popover') ? { left: 0, top: 0, right: 120, bottom: 60 } : { left: 0, top: 0, right: 0, bottom: 0 }
      return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect
    })
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const panel = screen.getByRole('dialog', { name: 'Ride filters' })
    expect(panel.style.left).toBe('120px')
    await act(async () => desk.float('rides', { x: 300, y: 100, width: 400, height: 300 }))
    expect(panel.style.left).toBe('320px')
  })

  it('closes as its window is minimized, rather than staying on the desk without it', async () => {
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
    await act(async () => desk.minimize('rides'))
    expect(screen.queryByRole('dialog', { name: 'Ride filters' })).toBeNull()
  })
})

// Drawn above every window, as a menu is, a popover closes as its window stops being the key window, as a menu does on a
// key that isn't its own: else the window now in front would sit under it (desk#529).
describe('Popover when another window comes to the front', () => {
  it('closes as another window is focused, and leaves the focus in that window', async () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    function InWindow() {
      const [open, setOpen] = useState(false)
      return (
        <Popover open={open} onOpenChange={setOpen} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
          <TextField label="Longer than" defaultValue="50" />
        </Popover>
      )
    }
    render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={id => (id === 'rides' ? <InWindow /> : <p>Notes</p>)} /></DeskProvider>)
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
    await act(async () => desk.focus('notes'))
    expect(screen.queryByRole('dialog', { name: 'Ride filters' })).toBeNull()
    expect(screen.getByText('Notes').closest('[data-desk-window]')?.contains(document.activeElement)).toBe(true)
  })
})

// Its window, and what it shows, read the desk: they render again in the commit that minimizes the window or moves the
// focus, so these hold however that commit runs the popover's own effects (desk#529).
describe('Popover and InfoTip whose window reads the desk', () => {
  function Key() {
    const state = useDeskState()
    return <span>{focusedId(state) ?? 'none'} in front</span>
  }
  function InWindow({ tip }: { readonly tip: boolean }) {
    useDeskState()
    const [open, setOpen] = useState(false)
    return tip ? <InfoTip label="Ride filters"><Key /></InfoTip> : (
      <Popover open={open} onOpenChange={setOpen} label="Ride filters" trigger={props => <Button {...props}>Ride filters</Button>}>
        <Key />
      </Popover>
    )
  }
  function mount(tip: boolean) {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={id => (id === 'rides' ? <InWindow tip={tip} /> : <p>Notes</p>)} /></DeskProvider>)
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ride filters' }))
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
    return desk
  }

  for (const tip of [false, true]) {
    const what = tip ? 'An InfoTip' : 'A popover'
    it(`${what} closes as its window is minimized`, async () => {
      const desk = mount(tip)
      await act(async () => desk.minimize('rides'))
      expect(screen.queryByRole('dialog', { name: 'Ride filters' })).toBeNull()
    })

    it(`${what} closes as another window comes to the front`, async () => {
      const desk = mount(tip)
      await act(async () => desk.focus('notes'))
      expect(screen.queryByRole('dialog', { name: 'Ride filters' })).toBeNull()
    })
  }
})

describe('Sheet', () => {
  function Harness({ onDismiss = () => {} }: { readonly onDismiss?: () => void }) {
    const desk = createDesk()
    desk.open('rides')
    return (
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <>
              <button type="button">In the window</button>
              <Sheet
                open
                onDismiss={onDismiss}
                title="Export rides"
                description="Choose what the file holds."
                actions={<Button intent="default">Export</Button>}
              >
                <TextField label="File name" defaultValue="rides.csv" />
              </Sheet>
            </>
          )}
        />
      </DeskProvider>
    )
  }

  it('is a modal dialog inside its own window, not over the whole app', () => {
    render(<Harness />)
    const sheet = screen.getByRole('dialog', { name: 'Export rides', description: 'Choose what the file holds.' })
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(sheet.closest('[data-desk-window="rides"]')).toBeTruthy()
  })

  it('takes focus and dismisses on Escape', () => {
    const onDismiss = vi.fn()
    render(<Harness onDismiss={onDismiss} />)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    // An input method's own, which Safari says by its keyCode alone, puts away only what it was composing.
    for (const own of [{ isComposing: true }, { keyCode: 229 }]) fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape', ...own })
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('leaves the rest of the desk free: nothing outside its window is made inert', () => {
    render(<Harness />)
    expect(screen.getByRole('dialog').parentElement?.dataset.level).toBe('window')
    expect(document.querySelector('[inert]')).toBeNull()
  })

  /*
   * An embedded app's frame is a document of its own: its keys never pass the sheet, and its own script can focus it
   * under the sheet, which the page sees only as its own blur, with the frame then holding the focus (desk#527). The
   * focus comes back to the sheet, where it was; a frame in the sheet, or in a window it doesn't cover, keeps it.
   * scripts/frame-sheet-check.mjs shows the same in Chrome.
   */
  describe('takes the focus back from a frame it covers (desk#527)', () => {
    afterEach(() => vi.useRealTimers())
    function Covered({ level = 'window', open = true, field = <TextField label="File name" />, actions = <Button>Export</Button>, heard, onHostFocus }: { readonly level?: 'window' | 'desk' | 'both'; readonly open?: boolean; readonly field?: ReactNode; readonly actions?: ReactNode; readonly heard?: string[]; readonly onHostFocus?: () => void }) {
      const [desk] = useState(() => {
        const desk = createDesk()
        // The key window last: card, under both sheets, as jsdom has no inert to keep the desk's focus out of a window.
        for (const id of level === 'both' ? ['notes', 'card'] : ['card', 'notes']) desk.open(id)
        return desk
      })
      const sheet = (
        <Sheet open={open} onDismiss={() => {}} title="Export rides" actions={actions}>
          {field}
          <AppFrame title="Preview" srcDoc="<p>preview</p>" />
        </Sheet>
      )
      return (
        <DeskProvider desk={desk}>
          <Desktop
            title={id => id}
            renderWindow={id => (
              <>
                <TextField label={`${id} field`} onFocus={() => (heard?.push('focus'), onHostFocus?.())} onBlur={() => heard?.push('blur')} />
                {onHostFocus && <TextField label={`${id} other`} />}
                <AppFrame title={`${id} app`} srcDoc="<p>app</p>" />
                {id === 'card' && level !== 'desk' && sheet}
              </>
            )}
          />
          {level !== 'window' && sheet}
        </DeskProvider>
      )
    }
    /** What the page sees as a frame's own script takes the focus: the frame focused, and its own window's blur. */
    const frameTakes = (title: string) => {
      act(() => {
        screen.getByTitle(title).focus()
        window.dispatchEvent(new FocusEvent('blur'))
        vi.advanceTimersByTime(0)
      })
    }

    it('from a frame in its window, to where it was in the sheet', () => {
      vi.useFakeTimers()
      render(<Covered />)
      const export_ = screen.getByRole('button', { name: 'Export' })
      act(() => export_.focus())
      frameTakes('card app')
      expect(document.activeElement).toBe(export_)
    })

    it('a desk-level sheet, from a frame in any window', () => {
      vi.useFakeTimers()
      render(<Covered level="desk" />)
      frameTakes('notes app')
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    })

    it('a desk-level sheet over a window sheet: the desk-level one takes it', () => {
      vi.useFakeTimers()
      render(<Covered level="both" />)
      frameTakes('card app')
      expect(document.activeElement?.closest('.desk-sheet')?.closest('[data-desk-window]')).toBeNull()
      expect(document.activeElement).toHaveProperty('tagName', 'INPUT')
    })

    it('an Alert, from a frame in any window', () => {
      vi.useFakeTimers()
      render(<><Covered open={false} /><Alert open title="Delete ride?" confirmLabel="Delete" destructive onConfirm={() => {}} onCancel={() => {}} /></>)
      frameTakes('notes app')
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    })

    it('an Alert that is not destructive, to its action, where it opens, when where it was is off by then', () => {
      vi.useFakeTimers()
      render(<><Covered open={false} /><Alert open title="Save ride?" message={<button type="button">Details</button>} confirmLabel="Save" onConfirm={() => {}} onCancel={() => {}} /></>)
      const details = screen.getByRole<HTMLButtonElement>('button', { name: 'Details' })
      act(() => details.focus())
      details.disabled = true
      frameTakes('notes app')
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }))
    })

    it('a destructive Alert, to Cancel, where it opens, when where it was is off by then: never to its action', () => {
      vi.useFakeTimers()
      render(<><Covered open={false} /><Alert open title="Delete ride?" message={<button type="button">Details</button>} confirmLabel="Delete" destructive onConfirm={() => {}} onCancel={() => {}} /></>)
      const details = screen.getByRole<HTMLButtonElement>('button', { name: 'Details' })
      act(() => details.focus())
      details.disabled = true
      frameTakes('notes app')
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    })

    it('to the first stop, when where it was is off by then', () => {
      vi.useFakeTimers()
      render(<Covered />)
      const export_ = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' })
      act(() => export_.focus())
      export_.disabled = true
      frameTakes('card app')
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    })

    it('to the first stop, when where it was is gone, folded away or inert by then', () => {
      vi.useFakeTimers()
      for (const off of [(el: HTMLElement) => el.remove(), (el: HTMLElement) => el.setAttribute('hidden', ''), (el: HTMLElement) => el.setAttribute('inert', '')]) {
        const { unmount } = render(<Covered field={<><TextField label="File name" /><TextField label="Note" /></>} />)
        const note = screen.getByRole('textbox', { name: 'Note' })
        act(() => note.focus())
        off(note.closest('.desk-field') as HTMLElement)
        frameTakes('card app')
        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
        unmount()
      }
    })

    it('never to a destructive button, as the sheet opens on Cancel', () => {
      vi.useFakeTimers()
      render(<Covered field={null} actions={<><Button intent="destructive">Delete</Button><Button>Cancel</Button><Button intent="default">Export</Button></>} />)
      const export_ = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' })
      act(() => export_.focus())
      export_.disabled = true
      frameTakes('card app')
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    })

    it('from a frame in a window behind, which comes forward with it', () => {
      vi.useFakeTimers()
      render(<Covered />)
      expect(document.querySelector('[data-desk-window="notes"]')?.hasAttribute('data-focused')).toBe(true)
      frameTakes('card app')
      expect(document.querySelector('[data-desk-window="card"]')?.hasAttribute('data-focused')).toBe(true)
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    })

    it('closed in that turn, takes nothing back', () => {
      vi.useFakeTimers()
      const { rerender } = render(<Covered />)
      act(() => {
        screen.getByTitle('card app').focus()
        window.dispatchEvent(new FocusEvent('blur'))
      })
      rerender(<Covered open={false} />)
      act(() => vi.advanceTimersByTime(0))
      expect(document.activeElement).toBe(screen.getByTitle('card app'))
    })

    /*
     * A field of the host's own under the sheet focuses itself by script, an app's autofocus after a fetch (desk#555): the
     * page sees its focusin, so the sheet takes it back as soon as that is heard. A desk-level sheet's page is inert in a
     * browser, where it never gets the focus (scripts/frame-sheet-check.mjs); jsdom has no inert.
     */
    it('from a field of the host in its window, to where it was in the sheet (desk#555)', async () => {
      render(<Covered />)
      const export_ = screen.getByRole('button', { name: 'Export' })
      act(() => export_.focus())
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(document.activeElement).toBe(export_)
    })

    // Sent back once the field has heard its focus come, not as it comes: else its onBlur runs before its onFocus, and it
    // is left thinking it has the focus.
    it('from a field of the host, which hears its focus come and then go, in that order (desk#555)', async () => {
      const heard: string[] = []
      render(<Covered heard={heard} />)
      act(() => screen.getByRole('button', { name: 'Export' }).focus())
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(heard).toEqual(['focus', 'blur'])
    })

    // The app's own onFocus moving it on is not fought: to another field the sheet covers, that one gives it back too;
    // into the sheet, it stays there.
    it('from a field of the host whose onFocus moves it to another the sheet covers (desk#555)', async () => {
      render(<Covered onHostFocus={() => screen.getByRole('textbox', { name: 'card other' }).focus()} />)
      const export_ = screen.getByRole('button', { name: 'Export' })
      act(() => export_.focus())
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(document.activeElement).toBe(export_)
    })

    it('leaves it in the sheet where the onFocus of a field of the host moves it (desk#555)', async () => {
      render(<Covered onHostFocus={() => screen.getByRole('textbox', { name: 'File name' }).focus()} />)
      act(() => screen.getByRole('button', { name: 'Export' }).focus())
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    })

    it('leaves it in a window the sheet does not cover where the onFocus of a field of the host moves it (desk#555)', async () => {
      render(<Covered onHostFocus={() => screen.getByRole('textbox', { name: 'notes field' }).focus()} />)
      act(() => screen.getByRole('button', { name: 'Export' }).focus())
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'notes field' }))
    })

    it('from a field of the host, to the first stop when where it was is off by then (desk#555)', async () => {
      render(<Covered />)
      const export_ = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' })
      act(() => export_.focus())
      export_.disabled = true
      await act(async () => screen.getByRole('textbox', { name: 'card field' }).focus())
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'File name' }))
    })

    it('leaves it to a field in a window the sheet does not cover, and gives it back closed (desk#555)', async () => {
      const { rerender } = render(<Covered />)
      const notes = screen.getByRole('textbox', { name: 'notes field' })
      await act(async () => notes.focus())
      expect(document.activeElement).toBe(notes)
      rerender(<Covered open={false} />)
      const card = screen.getByRole('textbox', { name: 'card field' })
      await act(async () => card.focus())
      expect(document.activeElement).toBe(card)
    })

    it('leaves it to a frame in the sheet, and to one in a window the sheet does not cover', () => {
      vi.useFakeTimers()
      render(<Covered />)
      for (const title of ['Preview', 'notes app']) {
        frameTakes(title)
        expect(document.activeElement).toBe(screen.getByTitle(title))
      }
    })
  })

  it('leaves Shift+Tab in another window to that window: focus is not pulled back into the sheet', () => {
    const desk = createDesk()
    desk.open('rides')
    desk.open('notes')
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={id => (
            <>
              <button type="button">{`${id} first`}</button>
              <button type="button">{`${id} second`}</button>
              {id === 'rides' && <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button>Export</Button>} />}
            </>
          )}
        />
      </DeskProvider>,
    )
    const second = screen.getByRole('button', { name: 'notes second' })
    act(() => second.focus())
    const event = createEvent.keyDown(second, { key: 'Tab', shiftKey: true })
    fireEvent(second, event)
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(second)
  })

  it('leaves Escape in another window to that window: the sheet stays open', () => {
    const desk = createDesk()
    desk.open('rides')
    desk.open('notes')
    const onDismiss = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={id => (
            <>
              <TextField label={`${id} search`} />
              {id === 'rides' && <Sheet open onDismiss={onDismiss} title="Export rides" actions={<Button>Export</Button>} />}
            </>
          )}
        />
      </DeskProvider>,
    )
    const field = screen.getByRole('textbox', { name: 'notes search' })
    act(() => field.focus())
    const event = createEvent.keyDown(field, { key: 'Escape' })
    fireEvent(field, event)
    expect(onDismiss).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    // From its own window it still closes.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'rides search' }), { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('takes Tab and Shift+Tab into the sheet from its own window, which holds focus once brought forward', () => {
    render(<Harness />)
    const frame = document.querySelector<HTMLElement>('[data-desk-window="rides"]') as HTMLElement
    for (const [shiftKey, lands] of [[false, 'File name'], [true, 'Export']] as const) {
      act(() => frame.focus())
      const event = createEvent.keyDown(frame, { key: 'Tab', shiftKey })
      fireEvent(frame, event)
      // Not left to the browser, which would go on to what the sheet covers, or out of the window.
      expect(event.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(within(screen.getByRole('dialog')).getByRole(shiftKey ? 'button' : 'textbox', { name: lands }))
    }
  })

  it('shows its actions', () => {
    render(<Harness />)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Export' })).toBeTruthy()
  })

  it('holds what it asks in a body of its own, between the title and the actions, which scrolls when the window is short', () => {
    render(<Harness />)
    const sheet = screen.getByRole('dialog')
    const body = screen.getByRole('textbox', { name: 'File name' }).closest('.desk-sheet-body')
    expect(body?.parentElement).toBe(sheet)
    // The title and description above it, and the actions below, stay put while it scrolls.
    expect(body?.previousElementSibling?.className).toBe('desk-sheet-description')
    expect(body?.nextElementSibling?.className).toBe('desk-sheet-actions')
  })
})

describe('Return in a sheet', () => {
  function Export({ onExport, disabled = false, children }: { readonly onExport: () => void; readonly disabled?: boolean; readonly children?: ReactNode }) {
    const desk = createDesk()
    desk.open('rides')
    return (
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <Sheet
              open
              onDismiss={() => {}}
              title="Export rides"
              actions={
                <>
                  <Button>Cancel</Button>
                  <Button intent="default" disabled={disabled} onClick={onExport}>Export</Button>
                </>
              }
            >
              <TextField label="File name" defaultValue="rides.csv" />
              {children}
            </Sheet>
          )}
        />
      </DeskProvider>
    )
  }

  it('performs the default button from a field', async () => {
    const onExport = vi.fn()
    render(<Export onExport={onExport} />)
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'File name' }), '{Enter}')
    expect(onExport).toHaveBeenCalledOnce()
  })

  it('performs the default button after a press on the sheet itself, between its controls', async () => {
    const onExport = vi.fn()
    render(<Export onExport={onExport} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('heading', { name: 'Export rides' }))
    await user.keyboard('{Enter}')
    expect(onExport).toHaveBeenCalledOnce()
  })

  it('leaves Return to a text area, a focused button, a modified press and an IME composition', () => {
    const onExport = vi.fn()
    render(<Export onExport={onExport}><textarea aria-label="Notes" /></Export>)
    const field = screen.getByRole('textbox', { name: 'File name' })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Notes' }), { key: 'Enter' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Enter' })
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    // Safari ends the composition before the Return that confirms it.
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
    expect(onExport).not.toHaveBeenCalled()
  })

  it('does nothing while the default button is disabled', () => {
    const onExport = vi.fn()
    render(<Export onExport={onExport} disabled />)
    const field = screen.getByRole('textbox', { name: 'File name' })
    const event = createEvent.keyDown(field, { key: 'Enter' })
    fireEvent(field, event)
    expect(onExport).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves Return in a form with its own submit button to that form', async () => {
    const onExport = vi.fn()
    const onAdd = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
    render(
      <Export onExport={onExport}>
        <form onSubmit={onAdd}>
          <TextField label="Tag" />
          <button type="submit">Add</button>
        </form>
      </Export>,
    )
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Tag' }), 'hills{Enter}')
    expect(onAdd).toHaveBeenCalledOnce()
    expect(onExport).not.toHaveBeenCalled()
  })

  it('leaves Return in a popover drawn from the sheet to the popover', () => {
    const onExport = vi.fn()
    render(
      <Export onExport={onExport}>
        <Popover open onOpenChange={() => {}} label="Options" trigger={props => <button type="button" {...props}>Options</button>}>
          <TextField label="Separator" />
        </Popover>
      </Export>,
    )
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Separator' }), { key: 'Enter' })
    expect(onExport).not.toHaveBeenCalled()
  })
})

describe('A destructive action in a sheet', () => {
  /** A sheet that deletes: Cancel and Delete (destructive), in either order, a field if asked, and a default button too. */
  function Remove({ onDelete, onSave, field = true, deleteFirst = false }: {
    readonly onDelete: () => void; readonly onSave?: () => void; readonly field?: boolean; readonly deleteFirst?: boolean
  }) {
    const desk = createDesk()
    desk.open('rides')
    const [open, setOpen] = useState(true)
    const remove = <Button intent="destructive" onClick={onDelete}>Delete</Button>
    return (
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <Sheet
              open={open}
              onDismiss={() => setOpen(false)}
              title="Delete ride"
              actions={
                <>
                  {deleteFirst && remove}
                  <Button onClick={() => setOpen(false)}>Cancel</Button>
                  {!deleteFirst && remove}
                  {onSave && <Button intent="default" onClick={onSave}>Save</Button>}
                </>
              }
            >
              {field && <TextField label="Name of the ride" />}
            </Sheet>
          )}
        />
      </DeskProvider>
    )
  }

  it('opens on Cancel when it has no field and Cancel comes first, so Return closes it and deletes nothing', async () => {
    const onDelete = vi.fn()
    render(<Remove onDelete={onDelete} field={false} />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.setup().keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('opens on Cancel, not on the destructive action that would be its first stop', async () => {
    const onDelete = vi.fn()
    render(<Remove onDelete={onDelete} field={false} deleteFirst />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.setup().keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('opens on its field, as a sheet that asks for a name to confirm must, and Return there never deletes', async () => {
    const onDelete = vi.fn()
    render(<Remove onDelete={onDelete} />)
    const field = screen.getByRole('textbox', { name: 'Name of the ride' })
    expect(document.activeElement).toBe(field)
    const event = createEvent.keyDown(field, { key: 'Enter' })
    fireEvent(field, event)
    await userEvent.setup().type(field, 'Sunday loop{Enter}')
    expect(onDelete).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('keeps a default button beside it as the default: focus as before, and Return from a field performs it', async () => {
    const onDelete = vi.fn()
    const onSave = vi.fn()
    render(<Remove onDelete={onDelete} onSave={onSave} />)
    const field = screen.getByRole('textbox', { name: 'Name of the ride' })
    expect(document.activeElement).toBe(field)
    await userEvent.setup().type(field, '{Enter}')
    expect(onSave).toHaveBeenCalledOnce()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('opens on itself when its Cancel is disabled, so Return deletes nothing', async () => {
    const onDelete = vi.fn()
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <Sheet open onDismiss={() => {}} title="Delete ride"
              actions={<><Button intent="destructive" onClick={onDelete}>Delete</Button><Button disabled>Cancel</Button></>} />
          )}
        />
      </DeskProvider>,
    )
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
    await userEvent.setup().keyboard('{Enter}')
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('opens on Cancel under StrictMode, whose effects run twice', () => {
    render(<StrictMode><Remove onDelete={() => {}} field={false} deleteFirst /></StrictMode>)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  })

  it('opens on Cancel as the desk sheet, outside any window', () => {
    render(
      <Sheet open onDismiss={() => {}} title="Delete all rides"
        actions={<><Button intent="destructive">Delete</Button><Button>Cancel</Button></>} />,
    )
    expect(screen.getByRole('dialog').closest('[data-level]')?.getAttribute('data-level')).toBe('desk')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  })

  it('leaves a sheet with no destructive action as it was: focus on its first field, Return performs the default', async () => {
    const onSave = vi.fn()
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={() => (
            <Sheet open onDismiss={() => {}} title="Rename ride"
              actions={<><Button>Cancel</Button><Button intent="default" onClick={onSave}>Save</Button></>}>
              <TextField label="Name" />
            </Sheet>
          )}
        />
      </DeskProvider>,
    )
    const field = screen.getByRole('textbox', { name: 'Name' })
    expect(document.activeElement).toBe(field)
    await userEvent.setup().type(field, '{Enter}')
    expect(onSave).toHaveBeenCalledOnce()
  })

  // A window's sheet covers what is behind it, so the window's own commands don't reach it from the keyboard or a menu;
  // the app's do, and so do what the sheet holds (desk#526: Ctrl+Backspace on a sheet's Save trashed the mail behind it).
  describe('keeps the window behind it from its commands', () => {
    function Rides({ trash, newRide, findInSheet }: { trash: () => void; newRide: () => void; findInSheet: () => void }) {
      useCommand('rides.trash', trash)
      useCommand('rides.new', newRide, { at: 'app' })
      useShortcuts(RIDE_KEYS)
      return (
        <Sheet open onDismiss={() => {}} title="Export rides"
          actions={<><Button>Cancel</Button><Button intent="default">Save</Button></>}>
          <SheetFind find={findInSheet} />
        </Sheet>
      )
    }
    function SheetFind({ find }: { find: () => void }) {
      useCommand('rides.find', find)
      return <TextField label="File name" />
    }
    const RIDE_KEYS = { 'mod+backspace': 'rides.trash', 'mod+n': 'rides.new', 'mod+f': 'rides.find' }
    function draw() {
      const desk = createDesk()
      desk.open('rides')
      const calls = { trash: vi.fn(), newRide: vi.fn(), findInSheet: vi.fn() }
      render(
        <DeskProvider desk={desk}>
          <Desktop title={id => id} renderWindow={() => <Rides {...calls} />} />
        </DeskProvider>,
      )
      return { desk, ...calls }
    }

    it('a window command pressed on the sheet does nothing, and a menu shows it off', () => {
      const { desk, trash } = draw()
      const save = screen.getByRole('button', { name: 'Save' })
      act(() => save.focus())
      fireEvent.keyDown(save, { key: 'Backspace', ctrlKey: true, metaKey: false })
      fireEvent.keyDown(save, { key: 'Backspace', metaKey: true })
      expect(trash).not.toHaveBeenCalled()
      expect(canPerform(desk, 'rides.trash')).toBe(false)
    })

    it('an app command still runs from the sheet, and so does one the sheet holds', () => {
      const { desk, newRide, findInSheet } = draw()
      const save = screen.getByRole('button', { name: 'Save' })
      act(() => save.focus())
      expect(canPerform(desk, 'rides.new')).toBe(true)
      expect(perform(desk, 'rides.new')).toBe(true)
      expect(newRide).toHaveBeenCalledOnce()
      expect(perform(desk, 'rides.find')).toBe(true)
      expect(findInSheet).toHaveBeenCalledOnce()
    })

    it('the window can\u2019t be closed, zoomed or minimized from its sheet; another window can be brought forward', () => {
      const { desk } = draw()
      desk.open('notes')
      desk.focus('rides')
      act(() => screen.getByRole('button', { name: 'Save' }).focus())
      for (const command of [DeskCommands.closeWindow, DeskCommands.zoomWindow, DeskCommands.minimizeWindow]) {
        expect(canPerform(desk, command)).toBe(false)
        expect(perform(desk, command)).toBe(false)
      }
      expect(onDesk(desk.getState()).some(w => w.id === 'rides')).toBe(true)
      expect(canPerform(desk, DeskCommands.nextWindow)).toBe(true)
    })

    // Sent from the stage, a command never passes the sheet: the desk still won't move, resize or snap the window.
    it('the window can\u2019t be moved, resized or snapped while its sheet is up, even from the stage', () => {
      const desk = createDesk()
      desk.open('rides')
      const calls = { trash: vi.fn(), newRide: vi.fn(), findInSheet: vi.fn() }
      render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={id => (id === 'rides' ? <Rides {...calls} /> : <p>{id}</p>)} /></DeskProvider>)
      const stage = document.querySelector<HTMLElement>('[data-desk-stage]')!
      const commands = [DeskCommands.moveWindow, DeskCommands.resizeWindow, DeskCommands.snapWindowLeft, DeskCommands.snapWindowRight]
      expect(commands.map(command => canPerform(desk, command, { from: stage }))).toEqual([false, false, false, false])
      act(() => desk.open('notes'))
      expect(commands.map(command => canPerform(desk, command, { from: stage }))).toEqual([true, true, true, true])
    })

    // The buttons are the sheet's as much as its body is: a command one of them answers runs.
    it('answers the commands of what is in its actions too', () => {
      const desk = createDesk()
      desk.open('rides')
      const save = vi.fn()
      function Save() {
        useCommand('rides.save', save)
        return <Button intent="default">Save</Button>
      }
      render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Sheet open onDismiss={() => {}} title="Export rides" actions={<Save />} />} /></DeskProvider>)
      act(() => screen.getByRole('button', { name: 'Save' }).focus())
      expect(perform(desk, 'rides.save')).toBe(true)
      expect(save).toHaveBeenCalledOnce()
    })

    // The focus isn't always in the sheet: on the window it covers once brought forward, on the page after a press on
    // nothing, or in a popover the sheet opened, drawn in the body. The chain starts at the sheet then, as it would at the window.
    it('a window command still does nothing with the focus on the window, or nowhere, and the sheet\u2019s own still answer', () => {
      const { desk, trash, findInSheet, newRide } = draw()
      const window = screen.getByRole('dialog', { name: 'Export rides' }).closest<HTMLElement>('[data-desk-window]')!
      act(() => window.focus())
      fireEvent.keyDown(window, { key: 'Backspace', ctrlKey: true })
      fireEvent.keyDown(window, { key: 'Backspace', metaKey: true })
      expect(canPerform(desk, 'rides.trash')).toBe(false)
      expect(canPerform(desk, DeskCommands.closeWindow)).toBe(false)
      act(() => (document.activeElement as HTMLElement).blur())
      expect(perform(desk, 'rides.trash')).toBe(false)
      expect(trash).not.toHaveBeenCalled()
      expect(perform(desk, 'rides.find')).toBe(true)
      expect(findInSheet).toHaveBeenCalledOnce()
      expect(perform(desk, 'rides.new')).toBe(true)
      expect(newRide).toHaveBeenCalledOnce()
    })

    it('a popover opened from the sheet keeps the window from its commands too, and answers its own', async () => {
      const desk = createDesk()
      desk.open('rides')
      const trash = vi.fn()
      const kept = vi.fn()
      function Keep() {
        useCommand('rides.keep', kept)
        return <Button>Keep</Button>
      }
      function Inside() {
        useCommand('rides.trash', trash)
        useShortcuts(RIDE_KEYS)
        const [open, setOpen] = useState(true)
        return (
          <Sheet open onDismiss={() => {}} title="Export rides">
            <Popover open={open} onOpenChange={setOpen} label="Options" trigger={props => <Button {...props}>Options</Button>}>
              <Keep />
            </Popover>
          </Sheet>
        )
      }
      render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Inside />} /></DeskProvider>)
      const keep = await screen.findByRole('button', { name: 'Keep' })
      act(() => keep.focus())
      fireEvent.keyDown(keep, { key: 'Backspace', ctrlKey: true })
      fireEvent.keyDown(keep, { key: 'Backspace', metaKey: true })
      expect(trash).not.toHaveBeenCalled()
      expect(canPerform(desk, 'rides.trash')).toBe(false)
      expect(perform(desk, 'rides.keep')).toBe(true)
      expect(kept).toHaveBeenCalledOnce()
    })

    it('a sheet over a sheet answers its own commands, and neither lets the window\u2019s through', () => {
      const desk = createDesk()
      desk.open('rides')
      const calls = { trash: vi.fn(), outer: vi.fn(), inner: vi.fn() }
      function Inner() {
        useCommand('rides.inner', calls.inner)
        return <Button>Inner button</Button>
      }
      function Outer() {
        useCommand('rides.outer', calls.outer)
        return <Sheet open onDismiss={() => {}} title="Inner"><Inner /></Sheet>
      }
      function Both() {
        useCommand('rides.trash', calls.trash)
        return <Sheet open onDismiss={() => {}} title="Outer"><Outer /></Sheet>
      }
      render(<StrictMode><DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Both />} /></DeskProvider></StrictMode>)
      act(() => screen.getByRole('button', { name: 'Inner button' }).focus())
      expect(perform(desk, 'rides.inner')).toBe(true)
      expect(perform(desk, 'rides.trash')).toBe(false)
      expect(calls.inner).toHaveBeenCalledOnce()
      expect(calls.trash).not.toHaveBeenCalled()
      const window = screen.getByRole('button', { name: 'Inner button' }).closest<HTMLElement>('[data-desk-window]')!
      act(() => window.focus())
      expect(perform(desk, 'rides.inner')).toBe(true)
      expect(perform(desk, 'rides.trash')).toBe(false)
      expect(calls.inner).toHaveBeenCalledTimes(2)
      expect(calls.trash).not.toHaveBeenCalled()
    })

    it('gives the window its commands back once the sheet closes, under StrictMode too', () => {
      const desk = createDesk()
      desk.open('rides')
      const trash = vi.fn()
      let close = () => {}
      function Toggle() {
        useCommand('rides.trash', trash)
        const [open, setOpen] = useState(true)
        close = () => setOpen(false)
        return <Sheet open={open} onDismiss={() => {}} title="Export rides"><Button>Keep</Button></Sheet>
      }
      render(<StrictMode><DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Toggle />} /></DeskProvider></StrictMode>)
      expect(perform(desk, 'rides.trash')).toBe(false)
      act(() => close())
      expect(canPerform(desk, 'rides.trash')).toBe(true)
      expect(perform(desk, 'rides.trash')).toBe(true)
      expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
      expect(trash).toHaveBeenCalledOnce()
    })

    // Sent on from the sheet, the command's target is the sheet's panel, not where it started: one that ends editing
    // still finds the page from it.
    it('runs a sheet\u2019s endsEditing command with the focus on the window it covers', () => {
      const desk = createDesk()
      desk.open('rides')
      const send = vi.fn()
      function Send() {
        useCommand('rides.send', send, { endsEditing: true })
        return <Button>Keep</Button>
      }
      render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Sheet open onDismiss={() => {}} title="Export rides"><Send /></Sheet>} /></DeskProvider>)
      const window = screen.getByRole('dialog', { name: 'Export rides' }).closest<HTMLElement>('[data-desk-window]')!
      act(() => window.focus())
      expect(perform(desk, 'rides.send')).toBe(true)
      expect(send).toHaveBeenCalledOnce()
    })

    // desk#357: a desk drawn in another's window. A sheet on the inner desk's window blocks that window only: not the
    // inner desk's other windows, nor the outer desk's window it is drawn in.
    it('blocks only its own window when desks are nested', () => {
      const outer = createDesk()
      const inner = createDesk()
      const ran: string[] = []
      function Content({ name, sheet }: { readonly name: string; readonly sheet?: boolean }) {
        useCommand('test.where', () => void ran.push(name))
        return <><p>{name}</p><Sheet open={sheet === true} onDismiss={() => {}} title={`${name} sheet`} /></>
      }
      render(
        <DeskProvider desk={outer}>
          <Desktop title={id => id} renderWindow={id =>
            id === 'notes' ? (
              <DeskProvider desk={inner}>
                <Desktop title={id => id} renderWindow={id => <Content name={`inner ${id}`} sheet={id === 'clock'} />} />
              </DeskProvider>
            ) : <Content name={`outer ${id}`} />
          } />
        </DeskProvider>,
      )
      act(() => outer.open('clock'))
      act(() => outer.open('notes'))
      act(() => inner.open('todo'))
      act(() => inner.open('clock'))
      act(() => inner.focus('clock'))
      // The inner clock's sheet answers nothing, and its window's own handler is behind it.
      expect(perform(inner, 'test.where')).toBe(false)
      expect(canPerform(inner, DeskCommands.closeWindow)).toBe(false)
      act(() => inner.focus('todo'))
      expect(perform(inner, 'test.where')).toBe(true)
      expect(canPerform(inner, DeskCommands.closeWindow)).toBe(true)
      act(() => outer.focus('clock'))
      expect(perform(outer, 'test.where')).toBe(true)
      expect(ran).toEqual(['inner todo', 'outer clock'])
    })

    // The outer window's sheet covers the desk drawn in that window too: that desk's windows can't act either.
    it('covers a desk drawn in the window it blocks', () => {
      const outer = createDesk()
      const inner = createDesk()
      const ran: string[] = []
      function Content({ name }: { readonly name: string }) {
        useCommand('test.where', () => void ran.push(name))
        return <p>{name}</p>
      }
      render(
        <DeskProvider desk={outer}>
          <Desktop title={id => id} renderWindow={() => (
            <>
              <DeskProvider desk={inner}>
                <Desktop title={id => id} renderWindow={id => <Content name={`inner ${id}`} />} />
              </DeskProvider>
              <Sheet open onDismiss={() => {}} title="Outer sheet" />
            </>
          )} />
        </DeskProvider>,
      )
      act(() => outer.open('notes'))
      act(() => inner.open('clock'))
      act(() => inner.focus('clock'))
      expect(perform(inner, 'test.where')).toBe(false)
      expect(canPerform(inner, DeskCommands.closeWindow)).toBe(false)
      expect(ran).toEqual([])
    })
  })
})

describe('Sheet at the desk level, before any window', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /**
   * jsdom keeps focus where inert would take it away, so this does as a browser does: an inert element can't take
   * focus, and one made inert loses it at once, before the sheet's passive effects run.
   */
  function focusLikeABrowser() {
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
  }

  function NewRide({ onNew }: { readonly onNew: () => void }) {
    const [open, setOpen] = useState(false)
    const start = () => {
      onNew()
      setOpen(true)
    }
    useCommand('rides.new', start)
    return (
      <>
        <Dock entries={[dockItem({ id: 'new-ride', label: 'New Ride', icon: <i />, onSelect: start })]} />
        <Sheet
          open={open}
          onDismiss={() => setOpen(false)}
          title="New ride"
          actions={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button intent="default">Create</Button>
            </>
          }
        >
          <TextField label="Name" />
        </Sheet>
      </>
    )
  }

  function Harness({ onNew }: { readonly onNew: () => void }) {
    const [desk] = useState(() => createDesk())
    return (
      <DeskProvider desk={desk}>
        <MenuBar menus={[{ id: 'rides', label: 'Rides', items: [menuCommand('New Ride…', 'rides.new', { shortcut: 'mod+n' })] }]} />
        <Desktop title={id => id} renderWindow={() => null} />
        <NewRide onNew={onNew} />
      </DeskProvider>
    )
  }

  const dockButton = () => within(screen.getByRole('toolbar', { name: 'Dock' })).getByRole('button', { name: /New Ride/ })
  const openFromDock = () => {
    const onNew = vi.fn()
    render(<Harness onNew={onNew} />)
    const opener = dockButton()
    act(() => opener.focus())
    fireEvent.click(opener)
    return { opener, onNew }
  }

  it('opens with no window open, centred over the whole desk rather than in a window', () => {
    openFromDock()
    const sheet = screen.getByRole('dialog', { name: 'New ride' })
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(sheet.closest('[data-desk-window]')).toBeNull()
    const scrim = sheet.parentElement as HTMLElement
    expect(scrim.dataset.level).toBe('desk')
    expect(scrim.parentElement).toBe(document.body)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }))
  })

  it('closes on Escape, and focus goes back to the dock item that opened it', () => {
    const { opener } = openFromDock()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('gives focus back to its opener even where a browser drops focus from what turns inert at once', () => {
    focusLikeABrowser()
    const { opener } = openFromDock()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(document.activeElement).toBe(opener)
  })

  it('closes on Cancel, and focus goes back to the dock item that opened it', () => {
    const { opener } = openFromDock()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('opened by a menu command, gives focus back to where the command was given from', () => {
    const onNew = vi.fn()
    render(<Harness onNew={onNew} />)
    const before = screen.getByRole('button', { name: /New Ride/ })
    act(() => before.focus())
    fireEvent.keyDown(before, { key: 'n', ctrlKey: true })
    expect(onNew).toHaveBeenCalledOnce()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(document.activeElement).toBe(before)
  })

  it('is modal to the dock and the menu bar: they are inert, and its keys do not reach their shortcuts', () => {
    const { onNew } = openFromDock()
    expect(onNew).toHaveBeenCalledOnce()
    expect(screen.getByRole('toolbar', { name: 'Dock', hidden: true }).closest('[inert]')).toBeTruthy()
    expect(screen.getByRole('menubar', { hidden: true }).closest('[inert]')).toBeTruthy()
    expect(screen.getByRole('dialog').closest('[inert]')).toBeNull()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'n', ctrlKey: true })
    expect(onNew).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('lets an alert asked from it be answered: the alert is not made inert', () => {
    function Ask() {
      const [asking, setAsking] = useState(false)
      return (
        <>
          <Sheet open onDismiss={() => {}} title="New ride" actions={<Button onClick={() => setAsking(true)}>Create</Button>} />
          <Alert open={asking} title="Replace the ride?" confirmLabel="Replace" onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />
        </>
      )
    }
    render(<DeskProvider desk={createDesk()}><Ask /></DeskProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    const alert = screen.getByRole('alertdialog', { name: 'Replace the ride?' })
    expect(alert.closest('[inert]')).toBeNull()
    expect(document.activeElement).toBe(within(alert).getByRole('button', { name: 'Replace' }))
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'New ride' }).closest('[inert]')).toBeNull()
  })

  it('answers an alert asked from it first: Escape cancels only the alert, the desk stays held, and focus goes back to what asked', () => {
    focusLikeABrowser()
    function Ask() {
      const [asking, setAsking] = useState(false)
      return (
        <>
          <Dock entries={[dockItem({ id: 'rides', label: 'Rides', icon: <i />, onSelect: () => {} })]} />
          <Sheet open onDismiss={() => {}} title="New ride" actions={<Button onClick={() => setAsking(true)}>Create</Button>} />
          <Alert open={asking} title="Replace the ride?" confirmLabel="Replace" onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />
        </>
      )
    }
    render(<DeskProvider desk={createDesk()}><Ask /></DeskProvider>)
    const create = screen.getByRole('button', { name: 'Create' })
    act(() => create.focus())
    fireEvent.click(create)
    const dock = screen.getByRole('toolbar', { name: 'Dock', hidden: true })
    expect(screen.getByRole('dialog', { name: 'New ride', hidden: true }).closest('[inert]')).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'New ride' }).closest('[inert]')).toBeNull()
    expect(dock.closest('[inert]')).toBeTruthy()
    expect(document.activeElement).toBe(create)
  })

  it('asked from a window\'s sheet, holds that sheet too, and gives focus back to it', () => {
    focusLikeABrowser()
    function Ask() {
      const [asking, setAsking] = useState(false)
      return (
        <>
          <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button onClick={() => setAsking(true)}>Export</Button>} />
          <Alert open={asking} title="Replace rides.csv?" confirmLabel="Replace" onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />
        </>
      )
    }
    const desk = createDesk()
    desk.open('rides')
    render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <Ask />} /></DeskProvider>)
    const exportButton = screen.getByRole('button', { name: 'Export' })
    expect(exportButton.closest('[data-desk-window="rides"]')).toBeTruthy()
    act(() => exportButton.focus())
    fireEvent.click(exportButton)
    expect(exportButton.closest('[inert]')).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Export rides' })).toBeTruthy()
    expect(document.querySelector('[inert]')).toBeNull()
    expect(document.activeElement).toBe(exportButton)
  })

  it('asked from a popover that stays open, leaves it open under the alert and gives focus back into it', () => {
    focusLikeABrowser()
    function Ask() {
      const [filters, setFilters] = useState(false)
      const [asking, setAsking] = useState(false)
      return (
        <>
          <Popover open={filters} onOpenChange={setFilters} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
            <Button onClick={() => setAsking(true)}>Clear all</Button>
          </Popover>
          <Alert open={asking} title="Clear every filter?" confirmLabel="Clear" onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />
        </>
      )
    }
    render(<Ask />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const clear = screen.getByRole('button', { name: 'Clear all' })
    act(() => clear.focus())
    fireEvent.click(clear)
    const alert = screen.getByRole('alertdialog', { name: 'Clear every filter?' })
    expect(clear.closest('[inert]')).toBeTruthy()
    const cancel = within(alert).getByRole('button', { name: 'Cancel' })
    fireEvent.pointerDown(cancel)
    fireEvent.click(cancel)
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
    expect(document.querySelector('[inert]')).toBeNull()
    expect(document.activeElement).toBe(clear)
  })

  it('leaves alone what was inert before it', () => {
    const elsewhere = document.createElement('div')
    elsewhere.setAttribute('inert', '')
    document.body.append(elsewhere)
    try {
      openFromDock()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(elsewhere.hasAttribute('inert')).toBe(true)
    } finally {
      elsewhere.remove()
    }
  })

  it.each([['First', 'Second'], ['Second', 'First']])('keeps the desk held while another desk sheet is up: %s closing first', (closed, left) => {
    function Two() {
      const [first, setFirst] = useState(true)
      const [second, setSecond] = useState(false)
      return (
        <>
          <Dock entries={[dockItem({ id: 'more', label: 'More', icon: <i />, onSelect: () => setSecond(true) })]} />
          <Sheet open={first} onDismiss={() => setFirst(false)} title="First"
            actions={<Button onClick={() => setFirst(false)}>Close first</Button>} />
          <Sheet open={second} onDismiss={() => setSecond(false)} title="Second"
            actions={<Button onClick={() => setSecond(false)}>Close second</Button>} />
        </>
      )
    }
    const desk = createDesk()
    render(<DeskProvider desk={desk}><Two /></DeskProvider>)
    const dock = screen.getByRole('toolbar', { name: 'Dock', hidden: true })
    fireEvent.click(within(dock).getByRole('button', { name: /More/, hidden: true }))
    expect(screen.getByRole('dialog', { name: 'Second' }).closest('[inert]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `Close ${closed.toLowerCase()}`, hidden: true }))
    expect(dock.closest('[inert]')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: left }).closest('[inert]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `Close ${left.toLowerCase()}` }))
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('asked from a popover that closes as it opens, gives focus back to the popover’s control', () => {
    focusLikeABrowser()
    function Ask() {
      const [menu, setMenu] = useState(false)
      const [asking, setAsking] = useState(false)
      const start = () => {
        setMenu(false)
        setAsking(true)
      }
      return (
        <>
          <Popover open={menu} onOpenChange={setMenu} label="Rides" trigger={props => <Button {...props}>Rides</Button>}>
            <Button onClick={start}>New ride…</Button>
          </Popover>
          <Sheet open={asking} onDismiss={() => setAsking(false)} title="New ride" />
        </>
      )
    }
    render(<DeskProvider desk={createDesk()}><Ask /></DeskProvider>)
    const trigger = screen.getByRole('button', { name: 'Rides' })
    act(() => trigger.focus())
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'New ride…' }))
    expect(screen.getByRole('dialog', { name: 'New ride' }).parentElement?.dataset.level).toBe('desk')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
  })

  it('renders closed on a server, where there is no document', async () => {
    const { renderToString } = await import('react-dom/server')
    vi.stubGlobal('document', undefined)
    try {
      expect(renderToString(<Sheet open={false} onDismiss={() => {}} title="New ride" />)).toBe('')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Alert', () => {
  const setup = (destructive = true) => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <Alert
        open
        title="Delete this ride?"
        message="Deleting a ride cannot be undone."
        confirmLabel="Delete ride"
        onConfirm={onConfirm}
        onCancel={onCancel}
        destructive={destructive}
      />,
    )
    return { onConfirm, onCancel }
  }

  it('is an alert dialog naming the action in its button', () => {
    setup()
    const alert = screen.getByRole('alertdialog', { name: 'Delete this ride?' })
    expect(alert.getAttribute('aria-modal')).toBe('true')
    expect(within(alert).getByRole('button', { name: 'Delete ride' })).toBeTruthy()
  })

  it('puts Cancel before the action, and a destructive action is not the default', () => {
    setup()
    const buttons = within(screen.getByRole('alertdialog')).getAllByRole('button')
    expect(buttons.map(b => b.textContent)).toEqual(['Cancel', 'Delete ride'])
    expect(buttons[1]?.dataset.intent).toBe('destructive')
  })

  it('cancels on Escape', () => {
    const { onCancel, onConfirm } = setup()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('makes a non-destructive action the default button', () => {
    setup(false)
    const buttons = within(screen.getByRole('alertdialog')).getAllByRole('button')
    expect(buttons[1]?.dataset.intent).toBe('default')
  })

  it('starts on the default button, so Return performs it; a destructive alert starts on Cancel', () => {
    setup(false)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete ride' }))
    cleanup()
    setup(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  })

  it('performs its default on Return after a press on its text, and never a destructive one', async () => {
    const user = userEvent.setup()
    const safe = setup(false)
    await user.click(screen.getByText('Deleting a ride cannot be undone.'))
    await user.keyboard('{Enter}')
    expect(safe.onConfirm).toHaveBeenCalledOnce()
    cleanup()
    const risky = setup(true)
    await user.click(screen.getByText('Deleting a ride cannot be undone.'))
    await user.keyboard('{Enter}')
    expect(risky.onConfirm).not.toHaveBeenCalled()
  })

  it('is modal to the whole desk: what is behind it is inert, and its keys do not reach the menu bar\'s shortcuts', () => {
    const onNew = vi.fn()
    function Ask() {
      useCommand('rides.new', onNew)
      return <Alert open title="Delete this ride?" confirmLabel="Delete ride" onConfirm={() => {}} onCancel={() => {}} />
    }
    const { unmount } = render(
      <DeskProvider desk={createDesk()}>
        <MenuBar menus={[{ id: 'rides', label: 'Rides', items: [menuCommand('New Ride…', 'rides.new', { shortcut: 'mod+n' })] }]} />
        <Ask />
      </DeskProvider>,
    )
    expect(screen.getByRole('menubar', { hidden: true }).closest('[inert]')).toBeTruthy()
    expect(screen.getByRole('alertdialog').closest('[inert]')).toBeNull()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'n', ctrlKey: true })
    expect(onNew).not.toHaveBeenCalled()
    unmount()
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('asked from a popover that closes as it opens, gives focus back to the popover’s control', () => {
    function Ask() {
      const [filters, setFilters] = useState(false)
      const [asking, setAsking] = useState(false)
      const clear = () => {
        setFilters(false)
        setAsking(true)
      }
      return (
        <>
          <Popover open={filters} onOpenChange={setFilters} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
            <Button onClick={clear}>Clear all</Button>
          </Popover>
          <Alert open={asking} title="Clear every filter?" confirmLabel="Clear" onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />
        </>
      )
    }
    render(<Ask />)
    const trigger = screen.getByRole('button', { name: 'Filters' })
    act(() => trigger.focus())
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    const alert = screen.getByRole('alertdialog', { name: 'Clear every filter?' })
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(trigger)
  })
})

describe('Toast', () => {
  function Harness() {
    const toast = useToast()
    const [undone, setUndone] = useState(false)
    return (
      <>
        <Button onClick={() => toast.show({ message: 'Ride deleted', action: { label: 'Undo', onSelect: () => setUndone(true) } })}>
          Delete
        </Button>
        {undone && <p>undone</p>}
      </>
    )
  }
  const mount = () => render(<ToastProvider><Harness /></ToastProvider>)
  /** The toast itself, as seen: its words are read from live regions beside it (#649). */
  const shown = () => document.querySelector<HTMLElement>('.desk-toast')

  it('announces without interrupting, and offers Undo', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const toast = shown() as HTMLElement
    expect(within(toast).getByText('Ride deleted')).toBeTruthy()
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('undone')).toBeTruthy()
    expect(shown()).toBeNull()
  })

  it('goes away on its own', () => {
    vi.useFakeTimers()
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      expect(shown()).toBeTruthy()
      act(() => vi.advanceTimersByTime(6000))
      expect(shown()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits while the pointer is on it', () => {
    vi.useFakeTimers()
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      fireEvent.pointerEnter(shown() as HTMLElement)
      act(() => vi.advanceTimersByTime(20000))
      expect(shown()).toBeTruthy()
      fireEvent.pointerLeave(shown() as HTMLElement)
      act(() => vi.advanceTimersByTime(6000))
      expect(shown()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits while focus is on it after the pointer has passed over and left', () => {
    vi.useFakeTimers()
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      act(() => screen.getByRole('button', { name: 'Undo' }).focus())
      fireEvent.pointerEnter(shown() as HTMLElement)
      fireEvent.pointerLeave(shown() as HTMLElement)
      act(() => vi.advanceTimersByTime(20000))
      expect(shown()).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('can be dismissed by hand', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(shown()).toBeNull()
  })
})

describe('Toasts shown through the API', () => {
  let api: ReturnType<typeof useToast> | null = null
  const shown = () => document.querySelector<HTMLElement>('.desk-toast')
  /** What the toasts on screen say (their words are in the live regions too, #649). */
  const says = () => [...document.querySelectorAll('.desk-toast-message')].map(m => m.textContent)
  function Grab() {
    api = useToast()
    return null
  }
  const show = (toast: Parameters<ReturnType<typeof useToast>['show']>[0]) => {
    let id = ''
    act(() => { id = (api as ReturnType<typeof useToast>).show(toast) })
    return id
  }

  it('keeps each toast to its own time, however many come after it', () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><Grab /></ToastProvider>)
      show({ message: 'Ride saved' })
      act(() => vi.advanceTimersByTime(4000))
      show({ message: 'Route saved' })
      act(() => vi.advanceTimersByTime(2000))
      expect(says()).not.toContain('Ride saved')
      expect(says()).toContain('Route saved')
      act(() => vi.advanceTimersByTime(4000))
      expect(says()).not.toContain('Route saved')
    } finally {
      vi.useRealTimers()
    }
  })

  it('says a failure assertively, keeps one with no duration, replaces one by its id, and dismisses by id', () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><Grab /></ToastProvider>)
      act(() => vi.advanceTimersByTime(1000))
      show({ message: 'Upload failed', tone: 'bad' })
      expect(document.querySelector('[aria-live="assertive"]')?.textContent).toBe('Upload failed')
      const id = show({ id: 'sync', message: 'Syncing…', duration: 0 })
      expect(id).toBe('sync')
      show({ id: 'sync', message: 'Synced', duration: 0 })
      expect(says()).not.toContain('Syncing…')
      act(() => vi.advanceTimersByTime(60000))
      expect(says()).toContain('Synced')
      act(() => (api as ReturnType<typeof useToast>).dismiss('sync'))
      expect(says()).not.toContain('Synced')
    } finally {
      vi.useRealTimers()
    }
  })

  it('replaces one by its id where it stands in the stack, and keeps focus that was on it', () => {
    render(<ToastProvider><Grab /></ToastProvider>)
    show({ id: 'sync', message: 'Syncing…', action: { label: 'Stop', onSelect: () => {} }, duration: 0 })
    show({ message: 'Ride saved', duration: 0 })
    const stop = screen.getByRole('button', { name: 'Stop' })
    act(() => stop.focus())
    show({ id: 'sync', message: 'Synced', action: { label: 'Stop', onSelect: () => {} }, duration: 0 })
    const messages = [...document.querySelectorAll('.desk-toast-message')].map(m => m.textContent)
    expect(messages).toEqual(['Synced', 'Ride saved'])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stop' }))
  })

  it('waits while focus is on it', () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><Grab /></ToastProvider>)
      show({ message: 'Ride deleted', action: { label: 'Undo', onSelect: () => {} } })
      act(() => screen.getByRole('button', { name: 'Undo' }).focus())
      act(() => vi.advanceTimersByTime(20000))
      expect(shown()).toBeTruthy()
      act(() => screen.getByRole('button', { name: 'Undo' }).blur())
      act(() => vi.advanceTimersByTime(6000))
      expect(shown()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Toasts read out (#649)', () => {
  /*
   * A live region reads its changes, not what it held when it arrived, and a role changed in place is a new element
   * to a screen reader (ARIA asks authors never to do it). So the toasts' words are read from live regions that stay in
   * the page from before the first toast, hold only the words (not Undo or Dismiss), and never change role or
   * politeness: polite for neutral and ok, assertive for bad.
   */
  let api: ReturnType<typeof useToast> | null = null
  function Grab() {
    api = useToast()
    return null
  }
  const show = (toast: Parameters<ReturnType<typeof useToast>['show']>[0]) => {
    act(() => { (api as ReturnType<typeof useToast>).show(toast) })
  }
  const regions = () => [...document.querySelectorAll<HTMLElement>('[aria-live], [role="status"], [role="alert"]')]
  /** The innermost live region holding these words. */
  const liveFor = (words: string) => regions().filter(r => r.textContent?.includes(words)).at(-1)
  /** Mounted, and a moment given for its live regions to be known to a screen reader. */
  const mount = (strict = false) => {
    const tree = <ToastProvider><Grab /></ToastProvider>
    render(strict ? <StrictMode>{tree}</StrictMode> : tree)
    act(() => vi.advanceTimersByTime(1000))
  }

  it('has its live regions in the page, empty, before the first toast, so the first is read as its words come', () => {
    vi.useFakeTimers()
    try {
      mount()
      const before = regions()
      expect(before.length).toBeGreaterThan(0)
      expect(before.map(r => r.textContent).join('')).toBe('')
      show({ message: 'Ride saved' })
      act(() => vi.advanceTimersByTime(200))
      expect(before).toContain(liveFor('Ride saved'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the live node and its role as a toast turns bad in place, and reads the change assertively', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ id: 'sync', message: 'Syncing…', duration: 0 })
      const before = regions()
      const roles = before.map(r => [r.getAttribute('role'), r.getAttribute('aria-live')])
      expect(liveFor('Syncing…')?.getAttribute('aria-live')).toBe('polite')
      show({ id: 'sync', message: 'Sync failed', tone: 'bad', duration: 0 })
      expect(regions()).toEqual(before)
      expect(regions().map(r => [r.getAttribute('role'), r.getAttribute('aria-live')])).toEqual(roles)
      expect(liveFor('Sync failed')?.getAttribute('aria-live')).toBe('assertive')
      expect(document.querySelector('[role="alert"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads only the words: Undo and Dismiss are outside the live region, and still there to press', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ message: 'Ride deleted', action: { label: 'Undo', onSelect: () => {} } })
      const live = liveFor('Ride deleted') as HTMLElement
      expect(live.textContent).toBe('Ride deleted')
      expect(live.querySelector('button')).toBeNull()
      for (const region of regions()) expect(region.querySelector('button')).toBeNull()
      expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('is assertive for bad and polite for neutral and ok, said outright', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ message: 'Ride noted', duration: 0 })
      show({ message: 'Ride saved', tone: 'ok', duration: 0 })
      show({ message: 'Upload failed', tone: 'bad', duration: 0 })
      expect(liveFor('Ride noted')?.getAttribute('aria-live')).toBe('polite')
      expect(liveFor('Ride saved')?.getAttribute('aria-live')).toBe('polite')
      expect(liveFor('Upload failed')?.getAttribute('aria-live')).toBe('assertive')
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a toast shown as the app starts, once its live regions have been in the page a moment', () => {
    vi.useFakeTimers()
    try {
      function Starting() {
        const toast = useToast()
        useEffect(() => { toast.show({ message: 'Rides synced' }) }, [toast])
        return null
      }
      render(<ToastProvider><Starting /></ToastProvider>)
      const before = regions()
      expect(before.length).toBeGreaterThan(0)
      expect(before.map(r => r.textContent).join('')).toBe('')
      act(() => vi.advanceTimersByTime(200))
      expect(before).toContain(liveFor('Rides synced'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('says each toast once under StrictMode, whose effects run twice', () => {
    vi.useFakeTimers()
    try {
      mount(true)
      show({ message: 'Ride saved' })
      act(() => vi.advanceTimersByTime(200))
      const said = regions().map(r => r.textContent).join('|')
      expect(said.split('Ride saved').length - 1).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  /** The entry holding these words in a live region (what a screen reader is told came). */
  const entryFor = (words: string) =>
    [...document.querySelectorAll<HTMLElement>('[aria-live] > [aria-atomic="true"]')].find(e => e.textContent === words)

  it('reads a toast replaced with the same words again: a second "Saved" after a second save is heard', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ id: 'save', message: 'Saved' })
      const first = entryFor('Saved')
      expect(first).toBeTruthy()
      show({ id: 'save', message: 'Saved' })
      const second = entryFor('Saved')
      // A new entry, so the region reads it as it comes; the same node with the same words is read by nothing.
      expect(second).toBeTruthy()
      expect(second).not.toBe(first)
      expect(first?.isConnected).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a burst in the order it came, each once, and lets a dismissed toast\'s words go', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ message: 'One saved', duration: 0 })
      show({ message: 'Two saved', duration: 0 })
      const third = (api as ReturnType<typeof useToast>)
      let id = ''
      act(() => { id = third.show({ message: 'Three saved', duration: 0 }) })
      const polite = document.querySelector('[aria-live="polite"]') as HTMLElement
      expect([...polite.children].map(c => c.textContent)).toEqual(['One saved', 'Two saved', 'Three saved'])
      act(() => third.dismiss(id))
      expect([...polite.children].map(c => c.textContent)).toEqual(['One saved', 'Two saved'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a burst shown before its live regions take words once they do, in the order it came', () => {
    vi.useFakeTimers()
    try {
      render(<ToastProvider><Grab /></ToastProvider>)
      show({ message: 'One saved', duration: 0 })
      show({ message: 'Two saved', duration: 0 })
      show({ message: 'Upload failed', tone: 'bad', duration: 0 })
      expect(regions().map(r => r.textContent).join('')).toBe('')
      act(() => vi.advanceTimersByTime(200))
      const polite = document.querySelector('[aria-live="polite"]') as HTMLElement
      expect([...polite.children].map(c => c.textContent)).toEqual(['One saved', 'Two saved'])
      expect(document.querySelector('[aria-live="assertive"]')?.textContent).toBe('Upload failed')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a link in the message out of the live region, and still reads its words', () => {
    vi.useFakeTimers()
    try {
      mount()
      show({ message: <>Ride saved to <a id="saved-in" href="#rides">Rides</a></> })
      expect(liveFor('Ride saved to Rides')?.getAttribute('aria-live')).toBe('polite')
      for (const region of regions()) expect(region.querySelector('a, [id], [tabindex]')).toBeNull()
      expect(document.querySelectorAll('#saved-in')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders a message once a show, so a component in it mounts once', () => {
    vi.useFakeTimers()
    try {
      let mounts = 0
      function Counted() {
        useEffect(() => { mounts += 1 }, [])
        return <span>Counted words</span>
      }
      mount()
      show({ message: <Counted /> })
      act(() => vi.advanceTimersByTime(200))
      expect(mounts).toBe(1)
      expect(liveFor('Counted words')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads words a message fills in after it arrives, and as they change', async () => {
    let fill: (words: string) => void = () => {}
    function Later() {
      const [words, setWords] = useState('')
      fill = setWords
      useEffect(() => { setWords('Uploading') }, [])
      return <>{words}</>
    }
    render(<ToastProvider><Grab /></ToastProvider>)
    await act(() => new Promise(resolve => setTimeout(resolve, 200)))
    show({ message: <Later />, duration: 0 })
    await act(async () => {})
    expect(entryFor('Uploading')).toBeTruthy()
    await act(async () => fill('Uploaded'))
    expect(entryFor('Uploaded')).toBeTruthy()
  })

  it('leaves no timer behind when it goes before its live regions take words', () => {
    vi.useFakeTimers()
    try {
      const { unmount } = render(<ToastProvider><Grab /></ToastProvider>)
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Layers stacked on a popover', () => {
  /** An outer popover holding a second one, which draws into the body as a context menu does. */
  function Nested({ onPick = () => {} }: { readonly onPick?: () => void }) {
    const [outer, setOuter] = useState(false)
    const [inner, setInner] = useState(false)
    const [, setTicks] = useState(0)
    return (
      <Popover open={outer} onOpenChange={setOuter} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
        <Button onClick={() => setTicks(n => n + 1)}>Tick</Button>
        <Popover open={inner} onOpenChange={setInner} label="Bike" trigger={props => <Button {...props}>Bike</Button>}>
          <Button onClick={onPick}>Road</Button>
        </Popover>
      </Popover>
    )
  }

  const openBoth = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bike' }))
  }

  it('brings Tab and Shift+Tab from nothing focused into the layer on top, not the one under it', () => {
    render(<Nested />)
    openBoth()
    for (const shiftKey of [false, true]) {
      act(() => (document.activeElement as HTMLElement).blur())
      fireEvent.keyDown(document.body, { key: 'Tab', shiftKey })
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Road' }))
    }
  })

  it('keeps the layer on top taking Tab from nothing focused after the one under it closes first', () => {
    function Both({ under }: { readonly under: boolean }) {
      return (
        <>
          <Popover open={under} onOpenChange={() => {}} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
            <Button>Tick</Button>
          </Popover>
          <Popover open onOpenChange={() => {}} label="Bike" trigger={props => <Button {...props}>Bike</Button>}>
            <Button>Road</Button>
          </Popover>
        </>
      )
    }
    const { rerender } = render(<Both under />)
    rerender(<Both under={false} />)
    for (const shiftKey of [false, true]) {
      act(() => (document.activeElement as HTMLElement).blur())
      fireEvent.keyDown(document.body, { key: 'Tab', shiftKey })
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Road' }))
    }
  })

  it('lets the pointer choose in a layer opened above it: that is not outside the popover', () => {
    const onPick = vi.fn()
    render(<Nested onPick={onPick} />)
    openBoth()
    const road = screen.getByRole('button', { name: 'Road' })
    fireEvent.pointerDown(road)
    fireEvent.click(road)
    expect(onPick).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
  })

  it('still closes when the pointer goes down outside it with nothing above', () => {
    render(<Nested />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps its place under a layer opened after it, however often it renders again', () => {
    render(<Nested />)
    openBoth()
    // The outer popover renders again while the inner one is open: Escape still folds the inner one first.
    fireEvent.click(screen.getByRole('button', { name: 'Tick' }))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Bike' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Ride filters' })).toBeTruthy()
  })

  it('leaves Shift+Tab inside the layer on top to the layer on top: the one under it does not pull focus out', () => {
    function Stacked() {
      const [outer, setOuter] = useState(false)
      const [inner, setInner] = useState(false)
      return (
        <Popover open={outer} onOpenChange={setOuter} label="Ride filters" trigger={props => <Button {...props}>Filters</Button>}>
          <Popover open={inner} onOpenChange={setInner} label="Bike" trigger={props => <Button {...props}>Bike</Button>}>
            <Button>Road</Button>
            <Button>Gravel</Button>
            <Button>MTB</Button>
          </Popover>
        </Popover>
      )
    }
    render(<Stacked />)
    openBoth()
    const gravel = screen.getByRole('button', { name: 'Gravel' })
    act(() => gravel.focus())
    // From the middle of the top layer, the browser's own move to Road is left alone.
    const event = createEvent.keyDown(gravel, { key: 'Tab', shiftKey: true })
    fireEvent(gravel, event)
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(gravel)
  })
})

describe('Escape while something is carried out of a layer', () => {
  function Carry() {
    const [open, setOpen] = useState(true)
    const { dragProps } = useDraggable({ type: 'ride', payload: 'Morning loop', preview: 'Morning loop' })
    return (
      <Popover open={open} onOpenChange={setOpen} label="Rides" trigger={props => <Button {...props}>Rides</Button>}>
        <span data-testid="ride" {...dragProps}>Morning loop</span>
      </Popover>
    )
  }

  it('calls the drag off first, and only the next Escape folds the layer', () => {
    Element.prototype.setPointerCapture = () => {}
    // jsdom has no layout: nothing is under the pointer.
    document.elementFromPoint = () => null
    render(<DragProvider><Carry /></DragProvider>)
    fireEvent.pointerDown(screen.getByTestId('ride'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    act(() => {
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('.desk-drag-preview')).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Rides' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Rides' })).toBeNull()
  })
})
