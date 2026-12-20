import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react'
import { hostRow, stageOrigin } from './hostRow.js'
import { STAGE_ATTRIBUTE, WINDOW_ATTRIBUTE, windowElement } from '../core/commands.js'
import { focusedId } from '../core/desk.js'
import type { Frame } from '../core/types.js'
import { deskStorageKey } from '../core/storageKey.js'
import { useDesk, useStorageScope } from './context.js'

/** A glance on the desk itself, under the windows: what is loaded, a job's progress, a connection. */
export interface Widget {
  readonly id: string
  /** What it is, in a word or two: read before the content and not drawn, so the content need not repeat it. Also its name in the Window menu. */
  readonly label: string
  /** What it shows. With `onSelect` the whole widget is a button, so no controls in here. */
  readonly content: ReactNode
  /** What a click does: open the window it is about. Without it the widget only shows. */
  readonly onSelect?: () => void
  /** Said politely when it changes. Nothing is said without it, however often the content changes. */
  readonly announce?: string
}

/** The corner of the stage the widgets stack in (`<Desktop widgetCorner>`); those kept in front stand nearest it. */
export type WidgetCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/*
 * Which widgets the person keeps in front of the windows: their choice, remembered in this browser under
 * `desk.widgets.<id>` (`desk.<scope>.widgets.<id>` with the desk's `storageScope`), as a split remembers its
 * size. Behind is the default, so only "front" is written.
 */
const listeners = new Set<() => void>()
let version = 0

const changed = () => {
  version++
  listeners.forEach(listener => listener())
}

/** Whether the person has asked for this widget to stay in front of the windows (`scope`: the desk's `storageScope`). */
export function isWidgetInFront(id: string, scope = ''): boolean {
  try {
    return globalThis.localStorage?.getItem(deskStorageKey(scope, 'widgets', id)) === 'front'
  } catch {
    return false
  }
}

/** Keeps a widget in front of the windows, or sends it back behind them, and remembers which (`scope`: the desk's `storageScope`). */
export function setWidgetInFront(id: string, front: boolean, scope = ''): void {
  const key = deskStorageKey(scope, 'widgets', id)
  try {
    if (front) globalThis.localStorage?.setItem(key, 'front')
    else globalThis.localStorage?.removeItem(key)
  } catch {
    // Private windows and full storage: it still comes forward, just not after a reload.
  }
  changed()
}

// Another tab of the same app ticking one, under whatever scope: a hook reads its own scope's answer.
const fromAnotherTab = (event: StorageEvent) => {
  if (event.key === null || /^desk\.(?:.+\.)?widgets\./.test(event.key)) changed()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', fromAnotherTab)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', fromAnotherTab)
  }
}

/** Re-renders when a widget is brought in front or sent back, here or in another tab; returns `isWidgetInFront`. */
export function useWidgetsInFront(): (id: string) => boolean {
  const now = useSyncExternalStore(subscribe, () => version, () => -1)
  const scope = useStorageScope()
  // A new function each time the answer may have changed, so it can be a dependency.
  return useCallback((id: string) => now >= 0 && isWidgetInFront(id, scope), [now, scope])
}

export interface WidgetsProps {
  readonly widgets: readonly Widget[]
  readonly corner: WidgetCorner
}

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every(id => b.has(id))

/** Drawn by `Desktop`, inside the stage: that is what keeps them clear of the dock on every side. */
export function Widgets({ widgets, corner }: WidgetsProps) {
  const desk = useDesk()
  const inFront = useWidgetsInFront()
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /*
   * Behind the windows, a widget a window covers is out of reach: inert, so Tab and a screen reader pass
   * it by as the eye does. One the desk shows, with no window over it, can still be clicked and tabbed to.
   */
  const [covered, setCovered] = useState<ReadonlySet<string>>(() => new Set())
  const reachable = (id: string) => inFront(id) || !covered.has(id)
  // One tab stop: the widget last focused while it is there to press, else the first that can be.
  const [current, setCurrent] = useState<string | null>(null)
  /*
   * Those kept in front stand nearest the corner, the rest beyond them, in the order given otherwise: so
   * the room Arrange leaves the ones in front holds none behind, and a widget behind is never half out
   * from under a window. The document follows the order drawn, so Tab and the arrows do too.
   */
  const top = !corner.startsWith('bottom')
  const ordered = [...widgets.filter(w => inFront(w.id) === top), ...widgets.filter(w => inFront(w.id) !== top)]
  const stops = ordered.filter(w => w.onSelect && reachable(w.id)).map(w => w.id)
  const stop = current !== null && stops.includes(current) ? current : stops[0]

  const focusWindow = () => {
    const key = focusedId(desk.getState())
    const window = key === null ? null : windowElement(document, key)
    if (window instanceof HTMLElement) window.focus({ preventScroll: true })
  }
  const buttons = () => [...(list.current?.querySelectorAll<HTMLButtonElement>(':scope > button:not([inert])') ?? [])]

  // Which widgets are under a window: measured after every render, and whenever the desk changes size.
  const measure = () => {
    const element = list.current
    const stage = element?.closest(`[${STAGE_ATTRIBUTE}]`)
    if (!element || !stage) return
    const windows = [...stage.querySelectorAll(`[${WINDOW_ATTRIBUTE}]:not([data-hidden])`)].map(w => w.getBoundingClientRect())
    const next = new Set<string>()
    for (const child of element.querySelectorAll<HTMLElement>(':scope > [data-widget]')) {
      const box = child.getBoundingClientRect()
      if (windows.some(w => overlaps(box, w))) next.add(child.dataset.widget as string)
    }
    // A window came over the widget that had the keyboard: it goes to the key window, not to nowhere.
    const holder = document.activeElement?.closest<HTMLElement>('[data-widget]')?.dataset.widget
    if (holder !== undefined && next.has(holder) && !inFront(holder) && element.contains(document.activeElement)) focusWindow()
    setCovered(was => (sameSet(was, next) ? was : next))
  }
  const latest = useRef(measure)
  latest.current = measure
  useLayoutEffect(() => latest.current())
  const shown = widgets.length > 0
  useLayoutEffect(() => {
    if (!shown || !box.current || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [shown])

  // Taken away while it had the keyboard, a widget hands it to the one after it, the one before, or the key window.
  const held = useRef<string | null>(null)
  const order = ordered.map(w => w.id)
  const before = useRef(order)
  useLayoutEffect(() => {
    const was = before.current
    before.current = order
    const id = held.current
    if (id === null || list.current?.contains(document.activeElement)) return
    held.current = null
    // Something else has taken focus already: a dialog the widget opened.
    if (document.activeElement && document.activeElement !== document.body) return
    const at = was.indexOf(id)
    const next = [...was.slice(at + 1), ...was.slice(0, at).reverse()].find(other => stops.includes(other))
    if (next === undefined) focusWindow()
    else buttons()[stops.indexOf(next)]?.focus({ preventScroll: true })
  })

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    // Escape goes back to the key window, from a control in the content too, though not from something that control opened elsewhere.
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
    next.focus()
  }

  const onBlur = ({ target }: FocusEvent) => {
    // Another tab or application came forward: this still has the keyboard when the browser comes back.
    if (document.activeElement === target) return
    held.current = null
    // The desk was made too small to show them.
    if (target.checkVisibility?.() === false) focusWindow()
  }

  if (!widgets.length) return null
  return (
    <div ref={box} className="desk-widgets" data-corner={corner}>
      <div
        ref={list}
        className="desk-widget-list"
        role={stops.length ? 'toolbar' : 'group'}
        aria-label="Widgets"
        aria-orientation={stops.length ? 'vertical' : undefined}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {ordered.map(({ id, label, content, onSelect }) => {
          const shared = {
            'data-widget': id,
            'data-front': inFront(id) || undefined,
            inert: !reachable(id) || undefined,
          }
          return onSelect ? (
            <button
              key={id}
              type="button"
              className="desk-widget"
              {...shared}
              tabIndex={id === stop ? 0 : -1}
              onFocus={() => {
                held.current = id
                setCurrent(id)
              }}
              onClick={() => onSelect()}
            >
              {/* Before the content rather than an aria-label, which would hide what the widget is showing. */}
              <span className="desk-widget-unseen">{label}</span>{' '}
              <span className="desk-widget-surface">{content}</span>
            </button>
          ) : (
            <div key={id} className="desk-widget" {...shared} role="group" aria-label={label} onFocus={() => (held.current = id)}>
              <div className="desk-widget-surface">{content}</div>
            </div>
          )
        })}
      </div>
      {/* Apart from what is drawn, which changes too often to be read out. Always there, as a region that arrives with its words is not heard. */}
      <div className="desk-widget-unseen" aria-live="polite">
        {widgets.map(({ id, announce }) => announce && <p key={id}>{announce}</p>)}
      </div>
    </div>
  )
}

/**
 * The corner of the stage that Arrange leaves to the widgets kept in front, as a frame is (hostRow.ts): from the
 * stage's corner, below any controls' row, to the far side of the last one, and a gap beyond. `null` when none is in front, or shown.
 */
export function widgetsKeptClear(stage: HTMLElement, gap: number): Frame | null {
  const box = stage.querySelector<HTMLElement>(':scope > .desk-widgets')
  const drawn = (selector: string) =>
    [...(box?.querySelectorAll<HTMLElement>(selector) ?? [])].map(w => w.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0)
  const front = drawn('.desk-widget[data-front]')
  const behind = drawn('.desk-widget:not([data-front])')
  if (!box || !front.length) return null
  const origin = stageOrigin(stage)
  const corner = box.dataset.corner ?? 'top-right'
  const left = Math.min(...front.map(r => r.left)) - origin.left - gap
  const right = Math.max(...front.map(r => r.right)) - origin.left + gap
  const [first, last] = [Math.min(...front.map(r => r.top)), Math.max(...front.map(r => r.bottom))]
  // No further than the widgets behind, which stand beyond them: the windows then cover those whole.
  const top = Math.max(first - gap, ...behind.map(r => r.bottom).filter(edge => edge <= first)) - origin.top
  const bottom = Math.min(last + gap, ...behind.map(r => r.top).filter(edge => edge >= last)) - origin.top
  const [vertical, horizontal] = corner.split('-')
  const x = horizontal === 'left' ? 0 : Math.max(0, left)
  const y = vertical === 'top' ? 0 : Math.max(0, top)
  const width = horizontal === 'left' ? right : stage.clientWidth - x
  const height = vertical === 'top' ? bottom : stage.clientHeight - hostRow(stage) - y
  return { x, y, width, height }
}
