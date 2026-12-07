// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canPerform, createDesk, DeskCommands, perform } from '../../src/core/index.js'
import type { Desk, DeskWindow, Frame } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'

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
