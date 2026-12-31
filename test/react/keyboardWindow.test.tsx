// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, perform } from '../../src/core/index.js'
import type { Desk, DeskWindow, Frame } from '../../src/core/index.js'
import { Desktop, DeskProvider, MenuBar, menuCommand, Sheet } from '../../src/react/index.js'

/*
 * Moving, resizing and snapping the key window from the keyboard (#158), as a pointer would.
 * jsdom has no layout, so the stage and each window say where they are.
 */

afterEach(cleanup)

const STAGE = { width: 1000, height: 700 }

/** Where each window is drawn right now. The tests start from two windows side by side. */
let drawn = {} as { a: Frame; b: Frame } & Record<string, Frame>

const FULL: Frame = { x: 0, y: 0, width: 1000, height: 700 }

const rect = (f: Frame) =>
  ({ left: f.x, top: f.y, right: f.x + f.width, bottom: f.y + f.height, width: f.width, height: f.height, x: f.x, y: f.y, toJSON: () => ({}) }) as DOMRect

beforeEach(() => {
  Object.assign(STAGE, { width: 1000, height: 700 })
  Element.prototype.setPointerCapture = () => {}
  drawn = { a: { x: 0, y: 0, width: 494, height: 700 }, b: { x: 506, y: 0, width: 494, height: 700 } }
  Element.prototype.getBoundingClientRect = function () {
    if (this.hasAttribute('data-desk-stage')) return rect({ x: 0, y: 0, ...STAGE })
    const id = this.getAttribute('data-desk-window')
    return rect((id && drawn[id]) || { x: 0, y: 0, width: 0, height: 0 })
  }
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? STAGE.width : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? STAGE.height : 0 } })
})

function mount(actions?: (id: string) => ReactNode): Desk {
  const desk = createDesk({ stage: () => STAGE })
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={id => <p>{id}</p>} {...(actions ? { actions } : {})} />
    </DeskProvider>,
  )
  return desk
}

const titleBar = (id: string) => {
  const bar = document.querySelector<HTMLElement>(`[data-desk-window="${id}"] .desk-titlebar`)
  if (!bar) throw new Error(`No title bar for ${id}`)
  return bar
}
const stage = () => document.querySelector<HTMLElement>('[data-desk-stage]') as HTMLElement
const windowOf = (desk: Desk, id: string): DeskWindow => {
  const found = desk.getState().windows.find(w => w.id === id)
  if (!found) throw new Error(`No window ${id}`)
  return found
}
const frameOf = (desk: Desk, id: string) => {
  const w = windowOf(desk, id)
  if (w.mode !== 'floating') throw new Error(`${id} still fills the desk`)
  return w.frame
}

const said = () => document.querySelector('.desk-stage > [aria-live="polite"]')?.textContent ?? ''
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init })
const run = (desk: Desk, command: string) => act(() => void perform(desk, command))

function twoFree() {
  const desk = mount()
  act(() => {
    desk.open('a', { frame: { x: 100, y: 100, width: 400, height: 300 } })
    desk.open('b', { frame: { x: 520, y: 100, width: 400, height: 300 } })
  })
  drawn = { a: { x: 100, y: 100, width: 400, height: 300 }, b: { x: 520, y: 100, width: 400, height: 300 } }
  return desk
}

describe('moving a window from the keyboard', () => {
  it('steps by 10, and 50 with Shift, shows the frame as it goes, and keeps it on Return', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    expect(said()).toMatch(/^Moving b\./)
    press('ArrowRight')
    press('ArrowDown', { shiftKey: true })
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 100, width: 400, height: 300 })
    const shown = document.querySelector<HTMLElement>('[data-desk-window="b"]')!
    expect([shown.style.left, shown.style.top]).toEqual(['530px', '150px'])
    expect(said()).toBe('530, 150')
    press('Enter')
    expect(frameOf(desk, 'b')).toEqual({ x: 530, y: 150, width: 400, height: 300 })
    expect(said()).toBe('b kept there.')
    press('ArrowLeft')
    expect(frameOf(desk, 'b').x).toBe(530)
  })

  it('puts the window back on Escape, a filled one filling the desk again', () => {
    const desk = mount()
    act(() => desk.open('a'))
    drawn = { a: FULL, b: FULL }
    run(desk, DeskCommands.moveWindow)
    press('ArrowLeft')
    press('Escape')
    expect(windowOf(desk, 'a').mode).toBe('filled')
    expect(said()).toBe('a put back.')
  })

  it('puts a filled window back as it was: zoomed out again, it goes where it last was free', () => {
    const desk = twoFree()
    act(() => desk.fill('b'))
    drawn.b = FULL
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    // Drawn free where it is going, as a drag draws it, while the desk still has it filling.
    expect(document.querySelector<HTMLElement>('[data-desk-window="b"]')?.dataset.mode).toBe('floating')
    expect(windowOf(desk, 'b').mode).toBe('filled')
    press('Escape')
    act(() => desk.toggleMode('b'))
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 100, width: 400, height: 300 })
  })

  it('leaves a window not stepped, or stepped back to where it was, exactly as it was: a filled one stays filled', () => {
    const desk = twoFree()
    act(() => desk.fill('b'))
    drawn.b = FULL
    run(desk, DeskCommands.moveWindow)
    press('Enter')
    expect(windowOf(desk, 'b').mode).toBe('filled')
    run(desk, DeskCommands.resizeWindow)
    fireEvent.pointerDown(document.body)
    expect(windowOf(desk, 'b').mode).toBe('filled')
    run(desk, DeskCommands.moveWindow)
    act(() => desk.focus('a'))
    expect(windowOf(desk, 'b').mode).toBe('filled')
    act(() => desk.focus('b'))
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    press('ArrowLeft')
    press('Enter')
    expect(windowOf(desk, 'b').mode).toBe('filled')
    act(() => desk.toggleMode('b'))
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 100, width: 400, height: 300 })
  })

  it('still keeps a move when a resize after it takes no step', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    run(desk, DeskCommands.resizeWindow)
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
  })

  it('holds the window to the desk as a drag does: never above its top', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    for (let i = 0; i < 5; i++) press('ArrowUp', { shiftKey: true })
    press('Enter')
    expect(frameOf(desk, 'b').y).toBe(0)
  })

  it('keeps what was shown when a pointer goes down elsewhere, and leaves other keys to the window', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowDown')
    expect(press('a')).toBe(true)
    fireEvent.pointerDown(document.body)
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 110, width: 400, height: 300 })
  })

  it('puts the window back when the page loses the focus, as to another workspace, and leaves the arrows alone on return', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowDown')
    act(() => void window.dispatchEvent(new Event('blur')))
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 100, width: 400, height: 300 })
    expect(document.querySelector('.desk-stage-announce')?.textContent).toMatch(/put back/)
    // Back again: the arrows are the window's, the mode is over.
    expect(press('ArrowDown')).toBe(true)
    expect(frameOf(desk, 'b').y).toBe(100)
  })

  it('goes on when a field in the window loses the focus, and, ended, minds the page losing it no more', () => {
    const desk = twoFree()
    const field = document.querySelector('[data-desk-window="b"]')?.appendChild(document.createElement('input')) as HTMLInputElement
    act(() => field.focus())
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    // The field's own blur passes the window on its way down: only the page's own ends the mode.
    act(() => field.blur())
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(540)
    act(() => void window.dispatchEvent(new Event('blur')))
    expect(frameOf(desk, 'b').x).toBe(540)
    expect(said()).toMatch(/kept there/)
  })

  it('keeps what was shown when focus goes outside the window, as to a context menu opened from the keyboard, and leaves it the keys', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    // Focus within the window leaves the mode alone.
    act(() => document.querySelector<HTMLElement>('[data-desk-window="b"]')?.focus())
    press('ArrowRight')
    const menu = document.body.appendChild(document.createElement('button'))
    act(() => menu.focus())
    expect(frameOf(desk, 'b').x).toBe(530)
    expect(press('ArrowDown')).toBe(true)
    expect(press('Escape')).toBe(true)
    expect(frameOf(desk, 'b').x).toBe(530)
    menu.remove()
  })

  it('takes the keyboard into the window when started from outside it, as from a toolbar, so the arrows step it', () => {
    const desk = twoFree()
    const toolbar = document.body.appendChild(document.createElement('button'))
    act(() => toolbar.focus())
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    expect(document.querySelector<HTMLElement>('[data-desk-window="b"]')!.style.left).toBe('530px')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
    toolbar.remove()
  })

  it('leaves the keyboard on a field in the window that has it, and takes it without scrolling when not', () => {
    const desk = mount(id => <input aria-label={`Find in ${id}`} />)
    act(() => {
      desk.open('a', { frame: { x: 100, y: 100, width: 400, height: 300 } })
      desk.open('b', { frame: { x: 520, y: 100, width: 400, height: 300 } })
    })
    drawn = { a: { x: 100, y: 100, width: 400, height: 300 }, b: { x: 520, y: 100, width: 400, height: 300 } }
    const field = document.querySelector<HTMLInputElement>('[data-desk-window="b"] input')!
    act(() => field.focus())
    run(desk, DeskCommands.moveWindow)
    expect(document.activeElement).toBe(field)
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
    const shown = document.querySelector<HTMLElement>('[data-desk-window="b"]')!
    const focus = shown.focus.bind(shown)
    const asked: unknown[] = []
    shown.focus = (options?: FocusOptions) => void (asked.push(options), focus(options))
    act(() => field.blur())
    run(desk, DeskCommands.moveWindow)
    expect(asked).toEqual([{ preventScroll: true }])
    expect(document.activeElement).toBe(shown)
  })

  it('keeps the keys with nothing focused, as when the field that had them goes away', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    act(() => (document.activeElement as HTMLElement).blur())
    expect(document.activeElement).toBe(document.body)
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
  })

  it('keeps what was shown when another window becomes key', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    act(() => desk.focus('a'))
    expect(frameOf(desk, 'b').x).toBe(530)
    press('ArrowRight')
    expect(frameOf(desk, 'a').x).toBe(100)
  })
})

describe('resizing a window from the keyboard', () => {
  it('grows and shrinks from its bottom-right corner, never below the least a window may be', () => {
    const desk = twoFree()
    run(desk, DeskCommands.resizeWindow)
    expect(said()).toMatch(/^Resizing b\./)
    press('ArrowRight', { shiftKey: true })
    press('ArrowUp')
    expect(said()).toBe('450 by 290')
    for (let i = 0; i < 20; i++) press('ArrowLeft', { shiftKey: true })
    press('Enter')
    const frame = frameOf(desk, 'b')
    expect([frame.x, frame.y, frame.height]).toEqual([520, 100, 290])
    expect(frame.width).toBeGreaterThan(0)
    expect(frame.width).toBeLessThan(400)
  })
})

describe('snapping a window from the keyboard', () => {
  it('gives the key window the left or right half, as a drag to that edge does, and says so', () => {
    const desk = twoFree()
    run(desk, DeskCommands.snapWindowLeft)
    expect(frameOf(desk, 'b')).toEqual({ x: 0, y: 0, width: 500, height: 700 })
    expect(said()).toBe('b takes the left half.')
    run(desk, DeskCommands.snapWindowRight)
    expect(frameOf(desk, 'b')).toEqual({ x: 500, y: 0, width: 500, height: 700 })
    expect(frameOf(desk, 'a')).toEqual({ x: 100, y: 100, width: 400, height: 300 })
  })

  it('offers none of the commands with no key window', () => {
    const desk = mount()
    for (const command of [DeskCommands.moveWindow, DeskCommands.resizeWindow, DeskCommands.snapWindowLeft, DeskCommands.snapWindowRight]) {
      expect(canPerform(desk, command)).toBe(false)
    }
  })
})

describe('the keyboard mode, when the desk changes under it', () => {
  it('leaves the new key window in front, and a minimized one in the dock', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    act(() => desk.focus('a'))
    expect(focusedId(desk.getState())).toBe('a')
    run(desk, DeskCommands.moveWindow)
    press('ArrowLeft')
    act(() => desk.minimize('a'))
    expect(desk.getState().minimized).toEqual(['a'])
    expect(frameOf(desk, 'a').x).toBe(90)
  })

  it('says nothing of a window closed while it was moved', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    act(() => desk.close('b'))
    expect(said()).not.toMatch(/kept/)
  })

  it('shows what the desk did to the window in the same change that made another key', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    act(() => {
      desk.placeAll({ b: { x: 0, y: 0, width: 400, height: 300 } })
      desk.focus('a')
    })
    expect(frameOf(desk, 'b').x).toBe(0)
  })

  it('remembers nothing of a window closed while it was moved: opened again, it frees to a place of its own', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    act(() => desk.close('b'))
    act(() => desk.open('b', { mode: 'filled' }))
    act(() => desk.toggleMode('b'))
    expect(frameOf(desk, 'b').x).not.toBe(530)
  })

  it('a second command carries on from what is shown, and Escape still fills a filled window again', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    run(desk, DeskCommands.resizeWindow)
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b')).toEqual({ x: 530, y: 100, width: 410, height: 300 })
    act(() => desk.fill('b'))
    drawn.b = FULL
    run(desk, DeskCommands.moveWindow)
    run(desk, DeskCommands.moveWindow)
    press('Escape')
    expect(windowOf(desk, 'b').mode).toBe('filled')
  })

  it('shows what a snap, an Arrange or a zoom did, rather than the frame it was being moved to', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    run(desk, DeskCommands.snapWindowLeft)
    const shown = document.querySelector<HTMLElement>('[data-desk-window="b"]')!
    expect(shown.style.left).toBe('0px')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(0)
  })

  it('leaves keys with Ctrl, Alt or Cmd, and those composing text, to the window', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    expect(press('ArrowRight', { altKey: true })).toBe(true)
    expect(press('ArrowRight', { ctrlKey: true })).toBe(true)
    expect(press('Enter', { isComposing: true })).toBe(true)
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(520)
  })

  it('ends, putting the window back, when the layout goes to one window at a time', () => {
    const desk = createDesk({ stage: () => STAGE })
    const view = (layout: 'desktop' | 'fullscreen') => (
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} layout={layout} />
      </DeskProvider>
    )
    const { rerender } = render(view('desktop'))
    act(() => desk.open('a'))
    drawn = { a: FULL, b: FULL }
    run(desk, DeskCommands.moveWindow)
    rerender(view('fullscreen'))
    expect(press('ArrowRight')).toBe(true)
    expect(windowOf(desk, 'a').mode).toBe('filled')
  })

  it('a drag straight after starts from where the window is shown', () => {
    const desk = twoFree()
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    const bar = titleBar('b')
    fireEvent.pointerDown(bar, { button: 0, clientX: 600, clientY: 110, pointerId: 1 })
    act(() => {
      bar.dispatchEvent(new PointerEvent('pointermove', { clientX: 650, clientY: 110, bubbles: true }))
      bar.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    expect(frameOf(desk, 'b').x).toBe(580)
  })

  it('starts a capped window of Desk’s own from the size it is drawn at', () => {
    const desk = createDesk({ stage: () => STAGE })
    render(
      <DeskProvider desk={desk} app={{ name: 'Garage', version: '1.0' }}>
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    act(() => desk.open('about', { frame: { x: 0, y: 0, width: 900, height: 600 } }))
    drawn = { ...drawn, about: { x: 0, y: 0, width: 400, height: 300 } }
    run(desk, DeskCommands.resizeWindow)
    press('ArrowLeft')
    expect(said()).toBe('390 by 300')
    // Stepped back to the size it is drawn at, its frame is left as it was rather than set to that size.
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'about')).toEqual({ x: 0, y: 0, width: 900, height: 600 })
  })
})

describe('moving a window from the menu bar', () => {
  function withBar() {
    const desk = createDesk({ stage: () => STAGE })
    render(
      <DeskProvider desk={desk}>
        <MenuBar menus={[{ id: 'window', label: 'Window', items: [menuCommand('Move', DeskCommands.moveWindow)] }]} />
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} actions={id => <input aria-label={`Find in ${id}`} />} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('a', { frame: { x: 100, y: 100, width: 400, height: 300 } })
      desk.open('b', { frame: { x: 520, y: 100, width: 400, height: 300 } })
    })
    drawn = { a: { x: 100, y: 100, width: 400, height: 300 }, b: { x: 520, y: 100, width: 400, height: 300 } }
    return desk
  }
  const windowTitle = () => within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Window' })

  it('chosen from the keyboard, gives the keys back to the field in the window and steps it', () => {
    const desk = withBar()
    const field = document.querySelector<HTMLInputElement>('[data-desk-window="b"] input')!
    act(() => field.focus())
    act(() => windowTitle().focus())
    press('ArrowDown')
    press('Enter')
    expect(document.activeElement).toBe(field)
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
  })

  it('chosen with the pointer, takes the keys into the window from the menu', () => {
    const desk = withBar()
    act(() => windowTitle().focus())
    fireEvent.click(windowTitle())
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Move/ }))
    expect(document.activeElement).toBe(document.querySelector('[data-desk-window="b"]'))
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(530)
  })
})

describe('the keyboard mode, when a sheet opens (#530)', () => {
  // A sheet with a field, opened from outside as an app's own command would open it.
  let openSheet: (open: boolean) => void = () => {}
  function Rename() {
    const [open, setOpen] = useState(false)
    openSheet = setOpen
    return (
      <Sheet open={open} onDismiss={() => setOpen(false)} title="Rename">
        <input aria-label="Name" defaultValue="draft" />
      </Sheet>
    )
  }
  /** Two free windows, as twoFree, with the sheet in window `inside`, or the desk's own sheet outside every window. */
  function withSheet(level: 'window' | 'desk', inside = 'b') {
    const desk = createDesk({ stage: () => STAGE })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (level === 'window' && id === inside ? <Rename /> : <p>{id}</p>)} />
        {level === 'desk' && <Rename />}
      </DeskProvider>,
    )
    act(() => {
      desk.open('a', { frame: { x: 100, y: 100, width: 400, height: 300 } })
      desk.open('b', { frame: { x: 520, y: 100, width: 400, height: 300 } })
    })
    drawn = { a: { x: 100, y: 100, width: 400, height: 300 }, b: { x: 520, y: 100, width: 400, height: 300 } }
    return desk
  }

  for (const level of ['window', 'desk'] as const) {
    for (const [command, gesture] of [[DeskCommands.moveWindow, 'move'], [DeskCommands.resizeWindow, 'resize']] as const) {
      it(`a ${level}'s sheet ends a ${gesture} as Return would, keeping where the window got to, and leaves the arrows to its field`, () => {
        const desk = withSheet(level)
        run(desk, command)
        press('ArrowRight')
        act(() => openSheet(true))
        const field = screen.getByRole('textbox', { name: 'Name' })
        expect(document.activeElement).toBe(field)
        // Not prevented: the caret's, not the window's.
        expect(fireEvent.keyDown(field, { key: 'ArrowRight' })).toBe(true)
        const kept = gesture === 'move' ? { x: 530, y: 100, width: 400, height: 300 } : { x: 520, y: 100, width: 410, height: 300 }
        expect(frameOf(desk, 'b')).toEqual(kept)
        expect(said()).toBe('b kept there.')
        // Closed again, the arrows are the window's, as after Return: the mode is over.
        act(() => openSheet(false))
        act(() => document.querySelector<HTMLElement>('[data-desk-window="b"]')?.focus())
        expect(press('ArrowRight')).toBe(true)
        expect(frameOf(desk, 'b')).toEqual(kept)
      })
    }
  }

  it("another window's sheet closing leaves the mode running", () => {
    const desk = withSheet('window', 'a')
    act(() => openSheet(true))
    act(() => document.querySelector<HTMLElement>('[data-desk-window="b"]')?.focus())
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    act(() => openSheet(false))
    press('ArrowRight')
    press('Enter')
    expect(frameOf(desk, 'b').x).toBe(540)
  })

  it('a sheet opening after the mode has ended changes nothing: the mode no longer listens', () => {
    const desk = withSheet('window')
    run(desk, DeskCommands.moveWindow)
    press('ArrowRight')
    press('Escape')
    act(() => openSheet(true))
    expect(frameOf(desk, 'b')).toEqual({ x: 520, y: 100, width: 400, height: 300 })
    expect(said()).toBe('b put back.')
  })
})
