import { useLayoutEffect, useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react'
import { windowElement } from '../core/commands.js'
import { focusedId } from '../core/desk.js'
import { useDesk } from './context.js'

/** A small live piece on the desk itself, under the windows: what is loaded, a job's progress, a connection. */
export interface Applet {
  readonly id: string
  /** What it is, in a word or two: read before the content and not drawn, so the content need not repeat it. */
  readonly label: string
  /** What it shows. With `onSelect` the whole applet is a button, so no controls in here. */
  readonly content: ReactNode
  /** What a click does, such as opening a window. Without it the applet only shows. */
  readonly onSelect?: () => void
  /** Said politely when it changes. Nothing is said without it, however often the content changes. */
  readonly announce?: string
}

export type AppletCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface AppletsProps {
  readonly applets: readonly Applet[]
  readonly corner: AppletCorner
}

/** Drawn by `Desktop`, inside the stage: that is what keeps them clear of the dock on every side. */
export function Applets({ applets, corner }: AppletsProps) {
  const desk = useDesk()
  const list = useRef<HTMLDivElement>(null)
  // One tab stop: the applet last focused while it is there to press, else the first that can be.
  const [current, setCurrent] = useState<string | null>(null)
  // Pressed, it goes back under the window it asked for, which may be the key window already and take no focus.
  const [pressed, setPressed] = useState<string | null>(null)
  const stops = applets.filter(a => a.onSelect).map(a => a.id)
  const stop = current !== null && stops.includes(current) ? current : stops[0]

  const focusWindow = () => {
    const key = focusedId(desk.getState())
    const window = key === null ? null : windowElement(document, key)
    if (window instanceof HTMLElement) window.focus({ preventScroll: true })
  }
  const buttons = () => [...(list.current?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? [])]

  // Taken away while it had the keyboard, an applet hands it to the one after it, the one before, or the key window.
  const held = useRef<string | null>(null)
  const order = applets.map(a => a.id)
  const before = useRef(order)
  useLayoutEffect(() => {
    const was = before.current
    before.current = order
    const id = held.current
    if (id === null || list.current?.contains(document.activeElement)) return
    held.current = null
    // Something else has taken focus already: a dialog the applet opened.
    if (document.activeElement && document.activeElement !== document.body) return
    const at = was.indexOf(id)
    const next = [...was.slice(at + 1), ...was.slice(0, at).reverse()].find(other => stops.includes(other))
    if (next === undefined) focusWindow()
    else buttons()[stops.indexOf(next)]?.focus({ preventScroll: true })
  })

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    // They may stand in front of the key window for as long as they have the keyboard: the way back to it.
    // From a control in the content too, though not from something that control opened elsewhere.
    if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node)) return focusWindow()
    const all = buttons()
    const at = all.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    const next =
      event.key === 'ArrowDown' ? all[(at + 1) % all.length]
      : event.key === 'ArrowUp' ? all[(at - 1 + all.length) % all.length]
      : event.key === 'Home' ? all[0]
      : event.key === 'End' ? all.at(-1)
      : undefined
    if (!next) return
    event.preventDefault()
    setPressed(null)
    next.focus()
  }

  const onBlur = ({ target }: FocusEvent) => {
    // Another tab or application came forward: this still has the keyboard when the browser comes back.
    if (document.activeElement === target) return
    held.current = null
    // The desk was made too small to show them.
    if (target.checkVisibility?.() === false) focusWindow()
  }

  if (!applets.length) return null
  return (
    <div className="desk-applets" data-corner={corner}>
      <div
        ref={list}
        className="desk-applet-list"
        role={stops.length ? 'toolbar' : 'group'}
        aria-label="Applets"
        aria-orientation={stops.length ? 'vertical' : undefined}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {applets.map(({ id, label, content, onSelect }) =>
          onSelect ? (
            <button
              key={id}
              type="button"
              className="desk-applet"
              tabIndex={id === stop ? 0 : -1}
              data-pressed={id === pressed || undefined}
              onFocus={() => {
                // Not when the browser comes back: focus never moved.
                if (held.current !== id) setPressed(null)
                held.current = id
                setCurrent(id)
              }}
              onClick={() => {
                setPressed(id)
                onSelect()
              }}
            >
              {/* Before the content rather than an aria-label, which would hide what the applet is showing. */}
              <span className="desk-applet-unseen">{label}</span>{' '}
              {content}
            </button>
          ) : (
            <div key={id} className="desk-applet" role="group" aria-label={label} onFocus={() => (held.current = id)}>
              {content}
            </div>
          ),
        )}
      </div>
      {/* Apart from what is drawn, which changes too often to be read out. Always there, as a region that arrives with its words is not heard. */}
      <div className="desk-applet-unseen" aria-live="polite">
        {applets.map(({ id, announce }) => announce && <p key={id}>{announce}</p>)}
      </div>
    </div>
  )
}
