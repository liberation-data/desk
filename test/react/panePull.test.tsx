// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { renderToString } from 'react-dom/server'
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

  it('lets go of a pull under way as the app turns busy for another reason', () => {
    const onPull = vi.fn()
    const { rerender } = render(shown({ label: 'Checking', busy: false, onPull }))
    steps(body(), 5)
    rerender(shown({ label: 'Checking', busy: true, onPull }))
    steps(body(), 7)
    expect([state(), said(), onPull.mock.calls.length]).toEqual(['closing', '', 0])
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

  it('hands it to a function too, a new one each render, running the clean-up of one that returns it', () => {
    const heard: string[] = []
    const pull = { label: 'Checking', busy: false, onPull: () => {} }
    const plain = (name: string) => (el: HTMLElement | null) => void heard.push(`${name} ${el ? 'on' : 'off'}`)
    const cleaning = (name: string) => (el: HTMLElement | null) => (heard.push(`${name} ${el ? 'on' : 'off'}`), () => void heard.push(`${name} cleaned`))
    const pane = (bodyRef: (el: HTMLElement | null) => void) => <Pane label="Inbox" bodyRef={bodyRef} pull={pull}><p>a message</p></Pane>
    const { rerender, unmount } = render(pane(plain('a')))
    rerender(pane(cleaning('b')))
    steps(body(), 5)
    rerender(pane(cleaning('c')))
    expect(state()).toBe('pulling')
    unmount()
    expect(heard).toEqual(['a on', 'a off', 'b on', 'b cleaned', 'c on', 'c cleaned'])
  })

  it('leaves no timer behind when it goes as the content closes', () => {
    const { unmount } = render(shown({ label: 'Checking', busy: false, onPull: () => {} }))
    steps(body(), 5)
    pause(130)
    expect(state()).toBe('closing')
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is drawn by a server, at rest', () => {
    expect(renderToString(shown({ label: 'Checking', busy: true, onPull: () => {} }))).not.toContain('Checking')
    expect(renderToString(shown())).not.toContain('desk-pull')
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

  it('follows a list that goes and comes back as another element', () => {
    const onPull = vi.fn()
    function List({ rows }: { readonly rows: 'ul' | 'ol' | null }) {
      const list = useRef<HTMLElement>(null)
      const mark = usePull(list, { label: 'Checking', busy: false, onPull })
      const Rows = rows as 'ul'
      return <div>{mark}{rows && <Rows key={rows} ref={list as never} aria-label="Messages" />}</div>
    }
    const { rerender } = render(<List rows="ul" />)
    const first = screen.getByRole('list')
    steps(first, 5)
    rerender(<List rows={null} />)
    expect(first.hasAttribute('data-desk-pull')).toBe(false)
    expect(document.querySelector('.desk-pull-mark')?.hasAttribute('data-desk-pull')).toBe(false)
    rerender(<List rows="ol" />)
    steps(first, 12)
    expect(onPull).not.toHaveBeenCalled()
    steps(screen.getByRole('list'), 12)
    expect(onPull).toHaveBeenCalledTimes(1)
  })

  it('starts at rest, and says nothing, for a list replaced while it was held', () => {
    function List({ name }: { readonly name: string }) {
      const list = useRef<HTMLUListElement>(null)
      const [busy, setBusy] = useState(false)
      const mark = usePull(list, { label: 'Checking', busy, onPull: () => setBusy(true) })
      return <div>{mark}<ul key={name} ref={list} /></div>
    }
    const { rerender } = render(<List name="a" />)
    steps(screen.getByRole('list'), 12)
    expect([screen.getByRole('list').getAttribute('data-desk-pull'), said()]).toEqual(['held', 'Checking'])
    rerender(<List name="b" />)
    expect([screen.getByRole('list').getAttribute('data-desk-pull'), said()]).toEqual(['rest', ''])
  })
})

describe('its styles', () => {
  it('cut what holds the list as it moves down, so no scroll bar appears around them, and leave it be at rest', () => {
    const held = /:where\(:has\(> (.+)\)\) \{ overflow: clip; \}/.exec(readFileSync('src/css/windows.css', 'utf8'))![1]!
    inbox()
    expect(document.querySelector(held)).toBeNull()
    steps(body(), 12)
    // The list alone: its mark's own parent has no height, and would cut the mark away.
    expect([...document.querySelectorAll(held)]).toEqual([body()])
  })

  it('size a list the same at rest as while it is down, so one with a set height and padding keeps its height', () => {
    const always = /\n:where\((.+)\) \{[^}]*box-sizing: border-box;[^}]*\}/.exec(readFileSync('src/css/windows.css', 'utf8'))?.[1]
    inbox()
    expect([...document.querySelectorAll(always!)]).toEqual([body()])
  })

  it('leave the last row in reach while the list is held down, and turn the spinner only then', () => {
    const css = readFileSync('src/css/windows.css', 'utf8')
    const room = /\n  (.+) \{\n[^}]*border-block-end: var\(--desk-pull, 0px\) solid transparent;\n    box-sizing: border-box;\n  \}/.exec(css)![1]!
    const still = /\n(.+) \{ animation-play-state: paused; \}/.exec(css)![1]!
    const { done } = inbox()
    const matched = () => [document.querySelectorAll(room).length, document.querySelectorAll(still).length]
    expect(matched()).toEqual([0, 1])
    steps(body(), 5)
    expect(matched()).toEqual([1, 1])
    steps(body(), 7)
    expect([...document.querySelectorAll(room)]).toEqual([body()])
    expect(matched()).toEqual([1, 0])
    done()
    pause()
    expect(matched()).toEqual([0, 1])
  })
})
