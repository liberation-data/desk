// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Pane, usePull } from '../../src/react/index.js'
import type { Pull } from '../../src/react/index.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const steps = (el: Element, n: number, dy = -10) =>
  act(() => {
    for (let i = 0; i < n; i++) el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: dy }))
  })
const pause = (ms = 200) => act(() => void vi.advanceTimersByTime(ms))
const shown = (pull?: Pull) => <StrictMode><Pane label="Inbox" {...(pull ? { pull } : {})}><p>a message</p></Pane></StrictMode>
const body = () => screen.getByRole('region', { name: 'Inbox' })
const state = () => body().getAttribute('data-desk-pull')
const said = () => screen.queryByRole('status')?.textContent

/** A pane whose app is busy from the pull until `done`. */
function inbox(label = 'Checking for new mail') {
  let end = () => {}
  const onPull = vi.fn()
  function Inbox() {
    const [busy, setBusy] = useState(false)
    end = () => setBusy(false)
    return shown({ label, busy, onPull: () => (onPull(), setBusy(true)) })
  }
  render(<Inbox />)
  return { onPull, done: () => act(() => end()) }
}

describe('Pane pull', () => {
  it('draws and hears nothing without one', () => {
    render(shown())
    steps(body(), 30)
    expect(document.querySelector('.desk-pull')).toBeNull()
    expect(state()).toBeNull()
  })

  it('moves the content with the pull, then holds it while the app is busy, says so once, and closes', () => {
    const { onPull, done } = inbox()
    steps(body(), 5)
    expect(state()).toBe('pulling')
    expect(parseFloat(body().style.getPropertyValue('--desk-pull'))).toBeGreaterThan(20)
    expect(said()).toBe('')
    steps(body(), 7)
    expect(onPull).toHaveBeenCalledTimes(1)
    expect([state(), said(), body().style.getPropertyValue('--desk-pull')]).toEqual(['held', 'Checking for new mail', '48px'])
    pause(5000)
    steps(body(), 30)
    expect(onPull).toHaveBeenCalledTimes(1)
    done()
    expect([state(), said()]).toEqual(['closing', ''])
    pause()
    expect(state()).toBe('rest')
  })

  it('closes at once when the app has nothing to wait for', () => {
    render(shown({ label: 'Checking', busy: false, onPull: () => {} }))
    steps(body(), 12)
    expect(state()).toBe('closing')
  })

  it('draws nothing when the app is busy for another reason, and counts no pull then', () => {
    const onPull = vi.fn()
    const { rerender } = render(shown({ label: 'Checking', busy: true, onPull }))
    expect([state(), said()]).toEqual(['rest', ''])
    steps(body(), 30)
    expect([state(), onPull.mock.calls.length]).toEqual(['rest', 0])
    pause()
    rerender(shown({ label: 'Checking', busy: false, onPull }))
    steps(body(), 12)
    expect(onPull).toHaveBeenCalledTimes(1)
  })

  it('springs back from a pull that stops short', () => {
    render(shown({ label: 'Checking', busy: false, onPull: () => {} }))
    steps(body(), 5)
    act(() => void vi.advanceTimersByTime(130))
    expect(state()).toBe('closing')
    pause()
    expect(state()).toBe('rest')
  })

  it('keeps its content, and where it was scrolled, as a pull is given and taken away', () => {
    const pull = { label: 'Checking', busy: false, onPull: () => {} }
    const { rerender } = render(shown())
    const before = body()
    rerender(shown(pull))
    expect(body()).toBe(before)
    steps(body(), 5)
    rerender(shown())
    expect(body()).toBe(before)
    expect([state(), body().style.getPropertyValue('--desk-pull')]).toEqual([null, ''])
  })

  it('hands on the scrolling element to an app that asked for it', () => {
    const ref = { current: null as HTMLDivElement | null }
    render(<Pane label="Inbox" bodyRef={ref} pull={{ label: 'Checking', busy: false, onPull: () => {} }}><p>a message</p></Pane>)
    expect(ref.current).toBe(body())
  })
})

describe('usePull', () => {
  it('gives a list that scrolls itself the same pull', () => {
    const onPull = vi.fn()
    function List() {
      const list = useRef<HTMLUListElement>(null)
      const mark = usePull(list, { label: 'Checking', busy: false, onPull })
      return <div>{mark}<ul ref={list} aria-label="Messages"><li>a message</li></ul></div>
    }
    render(<List />)
    const list = screen.getByRole('list', { name: 'Messages' })
    expect(list.previousElementSibling?.className).toBe('desk-pull')
    steps(list, 12)
    expect(onPull).toHaveBeenCalledTimes(1)
  })
})

describe('its styles', () => {
  it('cut what holds the list as it moves down, so no scroll bar appears around them, and leave it be at rest', () => {
    const css = readFileSync('src/css/windows.css', 'utf8')
    expect(css).toContain(':where(:has(> [data-desk-pull]:not([data-desk-pull="rest"]))) { overflow: clip; }')
  })
})
