// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Alert, Desktop, DeskProvider, useDeskState } from '../../src/react/index.js'
import type { SheetAction } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

/** A pinned model's Unload button, which asks how. */
function Harness({ actions, anchored = true, onSelect = vi.fn() }: { actions?: readonly SheetAction[]; anchored?: boolean; onSelect?: (what: string) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)}>Unload</button>
      <button type="button">Elsewhere</button>
      <ActionSheet
        open={open}
        onDismiss={() => setOpen(false)}
        {...(anchored ? { anchor: button } : {})}
        title="Qwen3 4B is pinned"
        message="Unloading it frees 3 GB."
        actions={actions ?? [
          { label: 'Unload', destructive: true, onSelect: () => onSelect('unload') },
          { label: 'Unpin only', onSelect: () => onSelect('unpin') },
          { label: 'Keep for now', disabled: true, onSelect: () => onSelect('keep') },
        ]}
      />
    </>
  )
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Unload' }))
const items = () => screen.getAllByRole('menuitem').map(item => item.textContent)

describe('ActionSheet', () => {
  it('lists its actions, with Cancel last, as a menu named by its title', () => {
    render(<Harness />)
    expect(screen.queryByRole('menu')).toBeNull()
    open()
    const menu = screen.getByRole('menu', { name: 'Qwen3 4B is pinned' })
    expect(menu.getAttribute('aria-describedby')).toBeTruthy()
    expect(items()).toEqual(['Unload', 'Unpin only', 'Keep for now', 'Cancel'])
  })

  it('draws a destructive action in the danger style, and a disabled one disabled', () => {
    render(<Harness />)
    open()
    const [unload, unpin, keep] = screen.getAllByRole('menuitem') as HTMLButtonElement[]
    expect(unload?.hasAttribute('data-destructive')).toBe(true)
    expect(unpin?.hasAttribute('data-destructive')).toBe(false)
    expect(keep?.disabled).toBe(true)
  })

  it('starts on the first action that isn’t destructive, and the arrows move past disabled ones, round', () => {
    render(<Harness />)
    open()
    expect(document.activeElement?.textContent).toBe('Unpin only')
    const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k })
    key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Cancel')
    key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Unload')
    key('ArrowUp')
    expect(document.activeElement?.textContent).toBe('Cancel')
    key('Home')
    expect(document.activeElement?.textContent).toBe('Unload')
    key('End')
    expect(document.activeElement?.textContent).toBe('Cancel')
  })

  it('starts on Cancel when every action is destructive', () => {
    render(<Harness actions={[{ label: 'Delete', destructive: true, onSelect: () => {} }]} />)
    open()
    expect(document.activeElement?.textContent).toBe('Cancel')
  })

  it('does the chosen action and closes, giving focus back to its control', () => {
    const onSelect = vi.fn()
    render(<Harness onSelect={onSelect} />)
    const trigger = screen.getByRole('button', { name: 'Unload' })
    trigger.focus()
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin only' }))
    expect(onSelect).toHaveBeenCalledWith('unpin')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('cancels on Cancel, Escape, or a click outside, doing nothing', () => {
    const onSelect = vi.fn()
    render(<Harness onSelect={onSelect} />)
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel' }))
    expect(screen.queryByRole('menu')).toBeNull()
    open()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    open()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('is named Actions without a title, and starts past a disabled first action', () => {
    function Untitled() {
      return <ActionSheet open onDismiss={() => {}} actions={[
        { label: 'Archive', disabled: true, onSelect: () => {} },
        { label: 'Move', onSelect: () => {} },
      ]} />
    }
    render(<Untitled />)
    const menu = screen.getByRole('menu', { name: 'Actions' })
    expect(menu.hasAttribute('aria-labelledby')).toBe(false)
    expect(menu.hasAttribute('aria-describedby')).toBe(false)
    expect(document.activeElement?.textContent).toBe('Move')
  })

  it('is described by its message without a title', () => {
    render(<ActionSheet open onDismiss={() => {}} message="Unloading it frees 3 GB." actions={[{ label: 'Unload', onSelect: () => {} }]} />)
    const menu = screen.getByRole('menu', { name: 'Actions' })
    expect(document.getElementById(menu.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Unloading it frees 3 GB.')
    expect(menu.querySelector('h2')).toBeNull()
  })

  it('wraps Up from the first item to Cancel, and leaves other keys alone', () => {
    render(<Harness />)
    open()
    const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k })
    key('Home')
    key('ArrowUp')
    expect(document.activeElement?.textContent).toBe('Cancel')
    const other = fireEvent.keyDown(document.activeElement as Element, { key: 'a' })
    expect(other).toBe(true)
    expect(document.activeElement?.textContent).toBe('Cancel')
  })

  it('leaves focus where the chosen action puts it', () => {
    function Rename() {
      const [open, setOpen] = useState(false)
      const field = useRef<HTMLInputElement>(null)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>More</button>
          <input ref={field} aria-label="Name" />
          <ActionSheet open={open} onDismiss={() => setOpen(false)}
            actions={[{ label: 'Rename', onSelect: () => field.current?.focus() }]} />
        </>
      )
    }
    render(<Rename />)
    const more = screen.getByRole('button', { name: 'More' })
    more.focus()
    fireEvent.click(more)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }))
  })

  it('calls the onDismiss it was last given on a click outside', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const actions = [{ label: 'Archive', onSelect: () => {} }]
    const { rerender } = render(<><button type="button">Elsewhere</button><ActionSheet open onDismiss={first} actions={actions} /></>)
    rerender(<><button type="button">Elsewhere</button><ActionSheet open onDismiss={latest} actions={actions} /></>)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('names Cancel as asked, and stays open on a press on its own control', () => {
    function Labelled() {
      const [open, setOpen] = useState(true)
      const button = useRef<HTMLButtonElement>(null)
      return <><button ref={button} type="button">Unload</button>
        <ActionSheet open={open} onDismiss={() => setOpen(false)} anchor={button} cancelLabel="Keep it"
          actions={[{ label: 'Unload', onSelect: () => {} }]} /></>
    }
    render(<Labelled />)
    expect(items()).toEqual(['Unload', 'Keep it'])
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Unload' }))
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Keep it' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('takes Escape before an alert under it', () => {
    const onCancel = vi.fn()
    render(<><Alert open title="Quit?" confirmLabel="Quit" onConfirm={() => {}} onCancel={onCancel} /><Harness /></>)
    open()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onCancel).not.toHaveBeenCalled()
  })

  describe('where it appears', () => {
    /** The window is 800 × 600; the sheet is `size` tall and 240 wide; the control is at (`x`, `y`). */
    function layout(x: number, y: number, height: number) {
      vi.stubGlobal('innerWidth', 800)
      vi.stubGlobal('innerHeight', 600)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('desk-action-sheet')) return rect(0, 0, 240, height)
        if (this.textContent === 'Unload' && this.tagName === 'BUTTON' && !this.getAttribute('role')) return rect(x, y, 80, 24)
        return rect(0, 0, 0, 0)
      })
    }
    const sheet = () => screen.getByRole('menu')

    it('hangs beside its control when there is room', () => {
      layout(100, 100, 200)
      render(<Harness />)
      open()
      expect(sheet().dataset.mode).toBe('anchored')
      expect(sheet().style.top).toBe('130px')
      expect(sheet().style.left).toBe('100px')
    })

    it('rises from the foot of the window when there is no room either side', () => {
      layout(100, 280, 400)
      render(<Harness />)
      open()
      expect(sheet().dataset.mode).toBe('bottom')
      expect(sheet().style.left).toBe('8px')
      expect(sheet().style.width).toBe('784px')
      expect(sheet().style.top).toBe(`${592 - 400}px`)
    })

    it('rises from the foot when it is wider than its window has room for', () => {
      layout(10, 100, 200)
      vi.stubGlobal('innerWidth', 250)
      render(<Harness />)
      open()
      expect(sheet().dataset.mode).toBe('bottom')
      expect(sheet().style.width).toBe('234px')
    })

    it('rises from the foot without a control to hang from, and in a narrow window', () => {
      layout(100, 100, 200)
      const { unmount } = render(<Harness anchored={false} />)
      open()
      expect(sheet().dataset.mode).toBe('bottom')
      unmount()
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} }))
      render(<Harness />)
      open()
      expect(sheet().dataset.mode).toBe('bottom')
    })

    it('stays inside the window\'s foot when its actions grow while it is open', () => {
      vi.stubGlobal('innerWidth', 800)
      vi.stubGlobal('innerHeight', 600)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('desk-action-sheet')) return rect(0, 0, 240, this.querySelectorAll('[role="menuitem"]').length * 50)
        return rect(0, 0, 0, 0)
      })
      const one = [{ label: 'Archive', onSelect: () => {} }]
      const { rerender } = render(<ActionSheet open onDismiss={() => {}} actions={one} />)
      expect(sheet().style.top).toBe(`${592 - 100}px`)
      rerender(<ActionSheet open onDismiss={() => {}} actions={[...one, { label: 'Delete', destructive: true, onSelect: () => {} }]} />)
      expect(sheet().style.top).toBe(`${592 - 150}px`)
    })

    it('rises from the foot of its own window, not the screen\'s, without a control', () => {
      vi.stubGlobal('innerWidth', 800)
      vi.stubGlobal('innerHeight', 600)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('desk-action-sheet')) return rect(0, 0, 240, 100)
        if (this.hasAttribute('data-desk-window')) return rect(200, 100, 300, 300)
        return rect(0, 0, 0, 0)
      })
      const desk = createDesk()
      desk.open('rides')
      render(
        <DeskProvider desk={desk}>
          <Desktop title={id => id} renderWindow={() => <ActionSheet open onDismiss={() => {}} actions={[{ label: 'Archive', onSelect: () => {} }]} />} />
        </DeskProvider>,
      )
      expect(sheet().dataset.mode).toBe('bottom')
      expect(sheet().style.left).toBe('208px')
      expect(sheet().style.width).toBe('284px')
      expect(sheet().style.top).toBe(`${392 - 100}px`)
    })

    it('follows its control when what is under it scrolls, but not when it scrolls itself', () => {
      let y = 100
      vi.stubGlobal('innerWidth', 800)
      vi.stubGlobal('innerHeight', 600)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('desk-action-sheet')) return rect(0, 0, 240, 200)
        if (this.textContent === 'Unload' && this.tagName === 'BUTTON' && !this.getAttribute('role')) return rect(100, y, 80, 24)
        return rect(0, 0, 0, 0)
      })
      render(<Harness />)
      open()
      expect(sheet().style.top).toBe('130px')
      y = 50
      fireEvent.scroll(screen.getByRole('button', { name: 'Elsewhere' }))
      expect(sheet().style.top).toBe('80px')
      y = 20
      fireEvent.scroll(sheet())
      expect(sheet().style.top).toBe('80px')
    })

    it('moves to the foot when the window shrinks under it', () => {
      layout(100, 100, 200)
      render(<Harness />)
      open()
      expect(sheet().dataset.mode).toBe('anchored')
      vi.stubGlobal('innerHeight', 250)
      act(() => void dispatchEvent(new Event('resize')))
      expect(sheet().dataset.mode).toBe('bottom')
      act(() => void dispatchEvent(new Event('resize')))
      vi.stubGlobal('innerHeight', 600)
      act(() => void dispatchEvent(new Event('resize')))
      expect(sheet().dataset.mode).toBe('anchored')
      expect(sheet().style.width).toBe('')
    })
  })
})

// Drawn in the body, an action sheet no longer hides with its window, nor stays under one brought in front of it: it
// closes as its window is minimized or another becomes the key window, as a popover does (desk#529). Its window's
// content renders again as the desk changes, so these hold however often its own effect runs.
describe('ActionSheet in a window that is minimized or goes behind another', () => {
  // Reads the desk, as a window that names the key one does: it renders again in the commit that changes it.
  function Models({ anchored }: { readonly anchored: boolean }) {
    useDeskState()
    return <Harness anchored={anchored} />
  }

  function mount(anchored: boolean) {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'models' ? <Models anchored={anchored} /> : <p>Notes</p>)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('models')
    })
    open()
    expect(screen.getByRole('menu')).toBeTruthy()
    return desk
  }

  for (const anchored of [true, false]) {
    const where = anchored ? 'beside its control' : 'at its window\'s foot'
    it(`closes as its window is minimized, ${where}`, async () => {
      const desk = mount(anchored)
      await act(async () => desk.minimize('models'))
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it(`closes as another window comes to the front, ${where}`, async () => {
      const desk = mount(anchored)
      await act(async () => desk.focus('notes'))
      expect(screen.queryByRole('menu')).toBeNull()
    })
  }

  it('stays open as its own window is pressed, and as the desk changes around it', async () => {
    const desk = mount(true)
    fireEvent.pointerDown(screen.getByRole('menu'))
    await act(async () => desk.float('models', { x: 500, y: 100, width: 300, height: 200 }))
    expect(screen.getByRole('menu')).toBeTruthy()
  })
})
