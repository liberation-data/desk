// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Composer, Thread } from '../../src/react/index.js'
import { inMedia, parse } from '../stylesheet.js'
import type { Message } from '../../src/react/index.js'

afterEach(cleanup)

const MESSAGES: Message[] = [
  { id: '1', from: 'clerk', authorName: 'Ledger clerk', body: 'Two suppliers are overdue.', at: '09:41' },
  { id: '2', from: 'clerk', authorName: 'Ledger clerk', body: 'Halden is the older one.', at: '09:41' },
  { id: '3', from: 'me', body: 'Draft a reminder to Halden.', at: '09:42' },
]

// jsdom gives every element a zero height, so scrolling is described here.
function measure(element: HTMLElement, { scrollHeight, clientHeight, scrollTop }: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
  Object.defineProperty(element, 'scrollHeight', { value: scrollHeight, configurable: true })
  Object.defineProperty(element, 'clientHeight', { value: clientHeight, configurable: true })
  Object.defineProperty(element, 'scrollTop', { value: scrollTop, writable: true, configurable: true })
}

/** The reader scrolls from the end of a 900px thread back up to its top, as a reader gets there. */
function scrollBack(log: HTMLElement) {
  measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
  fireEvent.scroll(log)
  measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 0 })
  fireEvent.scroll(log)
}

describe('Thread', () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn()
  })

  it('is a log, with your messages set apart from theirs', () => {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log', { name: 'Conversation' })
    const messages = within(log).getAllByRole('article')
    expect(messages).toHaveLength(3)
    expect(messages[0]?.dataset.mine).toBeUndefined()
    expect(messages[2]?.dataset.mine).toBe('true')
  })

  it('names the author once per run', () => {
    render(<Thread messages={MESSAGES} />)
    expect(screen.getAllByText('Ledger clerk')).toHaveLength(1)
  })

  it('offers Retry on a message that did not send', () => {
    const onRetry = vi.fn()
    render(<Thread messages={[{ id: '9', from: 'me', body: 'Send this', state: 'failed' }]} onRetry={onRetry} />)
    expect(screen.getByText('Not sent')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledWith('9')
  })

  it('dims a message only while it is sending, briefly, and never one that failed (desk#475)', () => {
    // Its words are read: dimmed for the moment a send takes, then in full however long the app leaves it pending, with
    // "Sending…" under it; a failed one is in full, with "Not sent" and Retry.
    const { rerender } = render(<Thread messages={[{ id: '9', from: 'me', body: 'Send this', state: 'sending' }]} />)
    expect(screen.getByText('Sending…')).toBeTruthy()
    rerender(<Thread messages={[{ id: '9', from: 'me', body: 'Send this', state: 'failed' }]} onRetry={() => {}} />)
    expect(screen.queryByText('Sending…')).toBeNull()
    const rules = parse([{ part: 'conversation', css: readFileSync('src/css/conversation.css', 'utf8') }])
    const SENDING = '.desk-message[data-state="sending"] .desk-bubble'
    const of = (selector: string, reduced = false) => rules.filter(rule => rule.selectors.includes(selector) && inMedia(rule, 'prefers-reduced-motion: reduce') === reduced)
    // Held, not faded: a step back to full at the end, kept there, and no opacity of its own that would outlast it.
    expect(of(SENDING).map(rule => rule.decls.get('animation'))).toEqual(['desk-sending 3s step-end forwards'])
    expect(of(SENDING).some(rule => rule.decls.has('opacity'))).toBe(false)
    const frames = rules.filter(rule => rule.at.includes('@keyframes desk-sending'))
    expect(frames.map(rule => [rule.selectors.join(), rule.decls.get('opacity')])).toEqual([['from', '.6'], ['to', '1']])
    expect(of('.desk-message[data-state="failed"] .desk-bubble').some(rule => rule.decls.has('opacity') || rule.decls.has('animation'))).toBe(false)
    // Stopped under reduced motion, as every animation is: then it is never dimmed, and "Sending…" alone says so.
    expect(of(SENDING, true).map(rule => rule.decls.get('animation'))).toEqual(['none'])
  })

  it('shows a typing indicator, and an empty state only when there is nothing at all', () => {
    const { rerender } = render(<Thread messages={[]} empty={<p>No messages yet</p>} />)
    expect(screen.getByText('No messages yet')).toBeTruthy()
    rerender(<Thread messages={[]} typing empty={<p>No messages yet</p>} />)
    expect(screen.queryByText('No messages yet')).toBeNull()
    expect(screen.getByLabelText('Typing')).toBeTruthy()
  })

  it('follows the conversation while you are at the end of it', () => {
    const { rerender } = render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }]} />)
    expect(log.scrollTo).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('does not yank you away when you have scrolled back, and counts what you missed', () => {
    const { rerender } = render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    scrollBack(log)
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }]} />)
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }, { id: '5', from: 'clerk', body: 'Sent.' }]} />)
    const jump = screen.getByRole('button', { name: /2 new messages/ })
    fireEvent.click(jump)
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })
})

describe('Thread, keeping the end in view while a message or the window changes size', () => {
  // jsdom has no ResizeObserver and no layout: both are stood in for here.
  class FakeObserver {
    static all: FakeObserver[] = []
    disconnected = false
    readonly targets: Element[] = []
    constructor(readonly callback: () => void) {
      FakeObserver.all.push(this)
    }
    observe(target: Element) {
      this.targets.push(target)
    }
    disconnect() {
      this.disconnected = true
    }
  }
  let height = 600
  const column = () => document.querySelector('.desk-thread-column') as HTMLElement
  /** The thread's content is now `to` pixels tall, and the observer hears of it. */
  const grow = (to: number) => {
    height = to
    act(() => {
      for (const observer of FakeObserver.all) if (!observer.disconnected && observer.targets.includes(column())) observer.callback()
    })
  }

  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn()
    FakeObserver.all = []
    height = 600
    vi.stubGlobal('ResizeObserver', FakeObserver)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height }) as DOMRect)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps the end in view while you are at it, without animating', () => {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    grow(800)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('leaves you where you are when you have scrolled back, and counts no message for it', () => {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    scrollBack(log)
    vi.mocked(log.scrollTo).mockClear()
    grow(800)
    expect(log.scrollTo).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('does not jump when a message shrinks', () => {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    grow(400)
    expect(log.scrollTo).not.toHaveBeenCalled()
    // Growing back from the smaller height is growth again.
    grow(500)
    expect(log.scrollTo).toHaveBeenCalledTimes(1)
  })

  /** Scrolled back with a message missed, then the jump pressed: it is on its way, 400px from the end. */
  function jumpBack() {
    const { rerender } = render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    scrollBack(log)
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }]} />)
    fireEvent.click(screen.getByRole('button', { name: /1 new message/ }))
    expect(log.scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: 'smooth' })
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 200 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    return log
  }

  it('follows what grows while the jump to the end is on its way', () => {
    const log = jumpBack()
    grow(800)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
  })

  it('stops following the jump when the reader scrolls back up', () => {
    const log = jumpBack()
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 100 })
    fireEvent.scroll(log)
    grow(800)
    expect(log.scrollTo).not.toHaveBeenCalled()
  })

  it('does not follow again when you scroll back down short of the end', () => {
    const { rerender } = render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    scrollBack(log)
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 300 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    grow(800)
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }]} />)
    expect(log.scrollTo).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /1 new message/ })).toBeTruthy()
  })

  it('keeps following when more grows before the last follow has been heard as a scroll', () => {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    // A picture's worth of growth lands first: the scroll event finds the end 200px off, though the reader never moved.
    measure(log, { scrollHeight: 1100, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    grow(800)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 1100, behavior: 'auto' })
  })

  /** The thread's own window is now `to` pixels tall, and the observer hears of it. */
  const resizeView = (log: HTMLElement, to: number, scrollTop: number) => {
    measure(log, { scrollHeight: 900, clientHeight: to, scrollTop })
    act(() => {
      for (const observer of FakeObserver.all) if (!observer.disconnected && observer.targets.includes(log)) observer.callback()
    })
  }

  /** At the end of a 900px thread in a 300px window, and the observer has seen that window. */
  function atTheEnd() {
    render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    resizeView(log, 300, 600)
    vi.mocked(log.scrollTo).mockClear()
    return log
  }

  it('keeps the end in view when the thread\'s own window gets shorter while you are at the end', () => {
    const log = atTheEnd()
    // A composer under the thread grows: the window loses 100px, and scrollTop doesn't move.
    resizeView(log, 200, 600)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('leaves you where you are when the window gets shorter after you have scrolled back', () => {
    const log = atTheEnd()
    scrollBack(log)
    resizeView(log, 300, 0)
    vi.mocked(log.scrollTo).mockClear()
    resizeView(log, 200, 0)
    expect(log.scrollTo).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('does not scroll when the window gets taller: the browser keeps you at the end', () => {
    const log = atTheEnd()
    // The browser clamps the scroll to the new end and says so with a scroll event.
    measure(log, { scrollHeight: 900, clientHeight: 400, scrollTop: 500 })
    fireEvent.scroll(log)
    resizeView(log, 400, 500)
    expect(log.scrollTo).not.toHaveBeenCalled()
    // Still at the end: the next shorter window is followed.
    resizeView(log, 250, 500)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
  })

  it('keeps following when a scroll event lands between the window getting shorter and the observer', () => {
    const log = atTheEnd()
    // The window loses 200px; a scroll event runs first and finds the end 200px off, though the reader never moved.
    measure(log, { scrollHeight: 900, clientHeight: 100, scrollTop: 600 })
    fireEvent.scroll(log)
    resizeView(log, 100, 600)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
  })

  /** The thread is hidden (display:none, a collapsed pane, another tab) and shown again: both sizes go to 0 and back. */
  const hideAndShow = (log: HTMLElement) => {
    height = 0
    resizeView(log, 0, 0)
    height = 600
    resizeView(log, 300, 0)
  }

  it('is back at the end when a thread hidden at the end is shown again', () => {
    const log = atTheEnd()
    hideAndShow(log)
    expect(log.scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: 'auto' })
  })

  it('does not move a reader who scrolled back when the thread is hidden and shown again', () => {
    const log = atTheEnd()
    scrollBack(log)
    vi.mocked(log.scrollTo).mockClear()
    hideAndShow(log)
    expect(log.scrollTo).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
  })

  it('leaves one live observer on both under StrictMode', () => {
    render(<StrictMode><Thread messages={MESSAGES} /></StrictMode>)
    const live = FakeObserver.all.filter(observer => !observer.disconnected)
    expect(live.map(observer => observer.targets)).toEqual([[column(), screen.getByRole('log')]])
  })

  it('stops watching once the thread is gone', () => {
    const { unmount } = render(<Thread messages={MESSAGES} />)
    const [observer] = FakeObserver.all
    expect(observer?.targets).toEqual([column(), screen.getByRole('log')])
    unmount()
    expect(observer?.disconnected).toBe(true)
  })

  it('still follows new messages where there is no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const { rerender } = render(<Thread messages={MESSAGES} />)
    const log = screen.getByRole('log')
    measure(log, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 })
    fireEvent.scroll(log)
    vi.mocked(log.scrollTo).mockClear()
    rerender(<Thread messages={[...MESSAGES, { id: '4', from: 'clerk', body: 'Drafted.' }]} />)
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'auto' })
  })
})

describe('Composer', () => {
  function Harness({ busy, onStop }: { readonly busy?: boolean; readonly onStop?: () => void }) {
    const [value, setValue] = useState('')
    const [sent, setSent] = useState<string[]>([])
    return (
      <>
        <Composer
          value={value}
          onChange={setValue}
          onSubmit={text => {
            setSent(list => [...list, text])
            setValue('')
          }}
          {...(busy === undefined ? {} : { busy })}
          {...(onStop ? { onStop } : {})}
        />
        <ul>{sent.map(text => <li key={text}>{text}</li>)}</ul>
      </>
    )
  }

  it('sends on Enter, and keeps Shift+Enter for a new line', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const field = screen.getByRole('textbox', { name: 'Message' })
    await user.type(field, 'first line{Shift>}{Enter}{/Shift}second line')
    expect(field).toHaveProperty('value', 'first line\nsecond line')
    await user.type(field, '{Enter}')
    expect(screen.getByRole('listitem').textContent).toBe('first line\nsecond line')
    expect(field).toHaveProperty('value', '')
  })

  /*
   * Without the touch ramp the field is content-box, and grows as on main: to what scrolls, at most maxRows of lines. Under
   * the ramp it is border-box (desk#629), so the height it grows to has its border as well as what scrolls, and its
   * maxRows of lines have their padding round them.
   */
  it.each([
    ['its text (content-box, as on main)', '', 44, '44px'],
    ['at most its rows (content-box, as on main)', '', 900, '160px'],
    ['its text and its border (border-box)', 'box-sizing: border-box; ', 64, '66px'],
    ['at most its rows, with their padding and border (border-box)', 'box-sizing: border-box; ', 900, '196px'],
  ])('grows to %s', (_, boxSizing, scrolls, height) => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = `.desk-composer-field { ${boxSizing}line-height: 20px; padding-top: 17px; padding-bottom: 17px }`
    const sizes = { scrollHeight: scrolls, offsetHeight: 66, clientHeight: 64 }
    for (const [name, size] of Object.entries(sizes)) Object.defineProperty(HTMLTextAreaElement.prototype, name, { configurable: true, get: () => size })
    try {
      render(<Harness />)
      expect(screen.getByRole('textbox').style.height).toBe(height)
    } finally {
      for (const name of Object.keys(sizes)) delete (HTMLTextAreaElement.prototype as unknown as Record<string, unknown>)[name]
      sheet.remove()
    }
  })

  it('will not send nothing', () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true)
  })

  it('sends from the button', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox'), '  Draft a reminder  ')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByRole('listitem').textContent).toBe('Draft a reminder')
  })

  it('offers Stop while an answer is arriving', async () => {
    const user = userEvent.setup()
    const onStop = vi.fn()
    render(<Harness busy onStop={onStop} />)
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(onStop).toHaveBeenCalledOnce()
  })

  it('does not send while an input method is composing', () => {
    render(<Harness />)
    const field = screen.getByRole('textbox')
    fireEvent.change(field, { target: { value: 'にほんご' } })
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    expect(screen.queryByRole('listitem')).toBeNull()
  })
})

describe('an avatar beside the author', () => {
  it('is drawn once per run, not once per message', () => {
    render(
      <Thread
        me="me"
        messages={[
          { id: '1', from: 'moon', authorName: 'Moon', avatar: <i data-testid="mark" />, body: 'First.' },
          { id: '2', from: 'moon', authorName: 'Moon', avatar: <i data-testid="mark" />, body: 'Still me.' },
        ]}
      />,
    )
    // The same rule the author name already follows: repeating it down every message of one turn
    // is decoration where the eye is trying to follow a sentence.
    expect(screen.getAllByTestId('mark')).toHaveLength(1)
  })

  it('is never drawn on your own messages', () => {
    render(
      <Thread
        me="me"
        messages={[{ id: '1', from: 'me', authorName: 'You', avatar: <i data-testid="mark" />, body: 'Mine.' }]}
      />,
    )
    // Your own side needs no telling apart, which is why it carries no author line either.
    expect(screen.queryByTestId('mark')).toBeNull()
  })

  it('leaves a thread without avatars exactly as it was', () => {
    render(<Thread me="me" messages={[{ id: '1', from: 'moon', authorName: 'Moon', body: 'Hello.' }]} />)

    expect(screen.getByText('Moon')).toBeTruthy()
    expect(document.querySelector('.desk-message-avatar')).toBeNull()
  })
})
