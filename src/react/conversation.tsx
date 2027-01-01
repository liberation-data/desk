import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode, RefCallback } from 'react'
import { Button } from './controls.js'

/*
 * A conversation: the thread, and the box you type into. Presentational only —
 * it holds no transport and knows nothing about who is answering. Messages come
 * in as props; sending, streaming and retrying are the app's to do.
 */

export interface Message {
  readonly id: string
  /** Matches `me` on the thread for your own messages. Anything else is somebody else. */
  readonly from: string
  /** Shown above the first message of a run. Falls back to `from`. */
  readonly authorName?: string
  /**
   * Shown beside the first message of a run, for messages that are not yours.
   *
   * A NODE, not a URL: who is speaking is drawn differently by different applications — a photo,
   * a monogram, a mark that animates while the thing is thinking — and a component that took an
   * image source would serve the first of those and block the rest.
   *
   * Only on a run start, and never on your own messages, for the same reason the author name is:
   * the person reading a conversation knows which side is theirs, and repeating an avatar down
   * every message of one turn is decoration where the eye is trying to follow a sentence.
   */
  readonly avatar?: ReactNode
  readonly body: ReactNode
  readonly at?: Date | string
  /** `sending` dims it, `failed` offers Retry. */
  readonly state?: 'sending' | 'sent' | 'failed'
}

export interface ThreadProps {
  readonly messages: readonly Message[]
  /** Which `from` is you. Default `me`. */
  readonly me?: string
  /** Shown while the other side is composing: `true` for dots, or your own node. */
  readonly typing?: boolean | ReactNode
  readonly onRetry?: (id: string) => void
  readonly empty?: ReactNode
  readonly label?: string
  readonly className?: string
}

const time = (at: Date | string | undefined) =>
  at === undefined ? null
  : typeof at === 'string' ? at
  : at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function Thread({ messages, me = 'me', typing, onRetry, empty, label = 'Conversation', className }: ThreadProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  // Where the last scroll left the reader: only a scroll UP leaves the end. Growth can land between a
  // follow and its scroll event, so that event finds the end further off than the reader moved; and a
  // smooth jump to the end passes through scrolls that are short of it, all of them downward.
  const lastTop = useRef(0)
  const [missed, setMissed] = useState(0)

  const toBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const element = scroller.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior })
    // At the end already for `auto`; for `smooth`, where the jump starts — it only goes down from there.
    lastTop.current = element.scrollTop
    atBottom.current = true
    setMissed(0)
  }, [])

  // Follow the conversation only while the reader is at the end of it: scrolling
  // back to read something must not be yanked away by the next message.
  useLayoutEffect(() => {
    if (atBottom.current) toBottom()
    else setMissed(n => n + 1)
  }, [messages.length, toBottom])

  useEffect(() => {
    toBottom()
  }, [toBottom])

  // A shown message can grow without a new one arriving — words streaming in, a picture loading, a
  // status line added — and push its end below the fold. The thread's own window can get shorter too —
  // a composer under it growing as someone types, a bar appearing, the window resized — which hides the
  // end just the same, and fires no scroll event, since scrollTop doesn't change. While the reader is at
  // the end, the end stays in view; scrolled back, nothing moves, and the missed count still counts
  // messages only. A taller window needs nothing: the browser clamps the scroll, and it lands at the end.
  // Always `auto`: following must not animate. No ResizeObserver: new messages are still followed.
  useEffect(() => {
    const content = column.current
    const view = scroller.current
    if (!content || !view || typeof ResizeObserver === 'undefined') return
    let height = content.getBoundingClientRect().height
    let shown = view.clientHeight
    const observer = new ResizeObserver(() => {
      const now = content.getBoundingClientRect().height
      const nowShown = view.clientHeight
      const hidden = now > height || nowShown < shown
      height = now
      shown = nowShown
      if (hidden && atBottom.current) toBottom()
    })
    observer.observe(content)
    observer.observe(view)
    return () => observer.disconnect()
  }, [toBottom])

  const onScroll = () => {
    const element = scroller.current
    if (!element) return
    const top = element.scrollTop
    const there = element.scrollHeight - top - element.clientHeight < 32
    atBottom.current = there || (atBottom.current && top >= lastTop.current)
    lastTop.current = top
    if (atBottom.current) setMissed(0)
  }

  let previous: string | null = null
  return (
    <div className={['desk-thread', className].filter(Boolean).join(' ')}>
      <div ref={scroller} className="desk-thread-scroll" role="log" aria-label={label} aria-live="polite" onScroll={onScroll}>
        {/* One column, centred in a wide window: the scroll bar stays at the window's edge. */}
        <div ref={column} className="desk-thread-column desk-content">
          {messages.length === 0 && !typing && empty}
          {messages.map(message => {
            const mine = message.from === me
            const runStart = message.from !== previous
            previous = message.from
            const stamp = time(message.at)
            return (
              <article
                key={message.id}
                className="desk-message"
                data-mine={mine || undefined}
                data-state={message.state ?? 'sent'}
                data-run-start={runStart || undefined}
              >
                {runStart && !mine && (
                  <span className="desk-message-author">
                    {message.avatar && <span className="desk-message-avatar">{message.avatar}</span>}
                    {message.authorName ?? message.from}
                  </span>
                )}
                <div className="desk-bubble">{message.body}</div>
                <span className="desk-message-foot">
                  {stamp && <time>{stamp}</time>}
                  {message.state === 'sending' && <span>Sending…</span>}
                  {message.state === 'failed' && (
                    <>
                      <span className="desk-message-failed">Not sent</span>
                      {onRetry && (
                        <Button size="small" intent="quiet" onClick={() => onRetry(message.id)}>
                          Retry
                        </Button>
                      )}
                    </>
                  )}
                </span>
              </article>
            )
          })}
          {typing && (
            <div className="desk-typing" aria-label="Typing">
              {typing === true ? (
                <span className="desk-typing-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                typing
              )}
            </div>
          )}
        </div>
      </div>
      {missed > 0 && (
        <Button className="desk-thread-jump" size="small" onClick={() => toBottom('smooth')}>
          {missed === 1 ? '1 new message' : `${missed} new messages`} ↓
        </Button>
      )}
    </div>
  )
}

export interface ComposerProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** Called on Enter or Send, with the trimmed text. Clearing the box is yours to do. */
  readonly onSubmit: (value: string) => void
  readonly placeholder?: string
  readonly label?: string
  readonly disabled?: boolean
  /** An answer is arriving: Send becomes Stop when `onStop` is given. */
  readonly busy?: boolean
  readonly onStop?: () => void
  /** Beside the send button — attachments, a model picker. */
  readonly accessory?: ReactNode
  readonly maxRows?: number
  /** Given the box itself, as a `ref` is: to put the caret in it, or references (`@liberation-data/desk/references`). */
  readonly fieldRef?: RefCallback<HTMLTextAreaElement>
}

export function Composer({
  value,
  onChange,
  onSubmit,
  placeholder = 'Say something…',
  label = 'Message',
  disabled,
  busy,
  onStop,
  accessory,
  maxRows = 8,
  fieldRef,
}: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const attach = useCallback((element: HTMLTextAreaElement | null) => {
    field.current = element
    return fieldRef?.(element)
  }, [fieldRef])

  // Grow with the text, up to maxRows, then scroll.
  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = 'auto'
    const style = getComputedStyle(element)
    const line = parseFloat(style.lineHeight || '20') || 20
    if (style.boxSizing !== 'border-box') {
      element.style.height = `${Math.min(element.scrollHeight, line * maxRows)}px`
      return
    }
    // Border-box under the touch ramp (desk#629): scrollHeight has the padding in it and not the border.
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
    const border = element.offsetHeight - element.clientHeight
    element.style.height = `${Math.min(element.scrollHeight, line * maxRows + padding) + border}px`
  }, [value, maxRows])

  const submit = () => {
    const text = value.trim()
    if (!text || disabled) return
    onSubmit(text)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter is a new line. IME composition must never send: Safari ends it before the Return that
    // confirms it, whose keyCode 229 still says so.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    submit()
  }

  return (
    <div className="desk-composer" data-disabled={disabled || undefined}>
      {/* A box of the field's own, for what is laid over its text (references.css). */}
      <div className="desk-composer-text">
        <textarea
          ref={attach}
          className="desk-composer-field"
          aria-label={label}
          rows={1}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={event => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {accessory}
      {busy && onStop ? (
        <Button aria-label="Stop" onClick={onStop}>
          Stop
        </Button>
      ) : (
        <Button intent="default" aria-label="Send" disabled={disabled || !value.trim()} onClick={submit}>
          Send
        </Button>
      )}
    </div>
  )
}
