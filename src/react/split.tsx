import { useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { scrollBarWidth, watchZoom } from '../core/scrollBar.js'
import { deskStorageKey } from '../core/storageKey.js'
import { useStorageScope } from './context.js'

/*
 * Two panels in one window, with the edge between them to drag: a list beside its detail, a picker
 * beside the canvas it fills.
 *
 * They are one app, so they are one window: they open, close, minimize and move together, and
 * nothing can pull them apart. Only the edge between them moves, and it is remembered, so the side
 * panel opens at the size it was left at. Dragging things from one panel to the other is the
 * ordinary drag and drop (`useDragSource`, `useDropTarget`), which does not care where its ends are.
 */

export interface SplitProps {
  /** The panel at the edge: a list, a picker, an outline. */
  readonly side: ReactNode
  /** The rest of the window: what the side panel chooses for. */
  readonly children: ReactNode
  /** Which edge the side panel stands at: the left or right, or with `orientation="vertical"` the top or bottom. Default `start`. */
  readonly at?: 'start' | 'end'
  /**
   * `horizontal` (the default) puts the panels side by side; `vertical` puts one above the other, as an editor
   * over what it runs. The sizes are then heights, and the edge between them moves up and down.
   */
  readonly orientation?: 'horizontal' | 'vertical'
  /** The side panel's width, or height when vertical, in px, until it is dragged. Default 280. */
  readonly size?: number
  /**
   * The narrowest it can be dragged to. Default 200. With `sideScrolls`, a scroll bar's room is added to it. A
   * remembered size below it opens at it, so raising `min` keeps people who sat at the old narrowest there.
   */
  readonly min?: number
  /**
   * The side panel scrolls, as a long `Sidebar` does: where scroll bars take room of their own (Windows', GNOME's
   * with overlay scrolling off), their width (`scrollBarWidth`, measured again as the zoom changes) is added to
   * `min`, and to `size` where that is below it, so what `min` was chosen to hold still fits once a bar shows.
   * Where bars are drawn over the content (a Mac's) it adds nothing, and so it does one above the other, where the
   * bar takes width, not the height that is sized. Default false.
   */
  readonly sideScrolls?: boolean
  /**
   * The most of the window it may take, as CSS: `50%` (the default), `420px`. A size remembered from
   * a big screen never leaves a small one without room for the rest.
   */
  readonly max?: string
  /** Remembers the size in this browser under this key, so the panel opens at the size it was left at. */
  readonly remember?: string
  /** What the edge is called to assistive technology. Default "Resize". */
  readonly label?: string
  readonly className?: string
}

/** How far an arrow key moves the edge. */
const STEP = 16

function recall(name: string | undefined, scope: string, fallback: number, min: number): number {
  if (!name) return fallback
  try {
    const stored = Number(globalThis.localStorage?.getItem(deskStorageKey(scope, 'split', name)))
    // Storage is outside the program: anything that is not a usable size is none. One below `min`, left before
    // `min` was raised, opens at the narrowest, where it was left, not back at the default.
    return Number.isFinite(stored) && stored > 0 ? Math.max(min, stored) : fallback
  } catch {
    return fallback
  }
}

function keep(name: string | undefined, scope: string, extent: number) {
  if (!name) return
  try {
    globalThis.localStorage?.setItem(deskStorageKey(scope, 'split', name), String(extent))
  } catch {
    // Private windows and full storage: the panel still resizes, it just opens at its default.
  }
}

/** No scroll bar before there is a page: measured once one is there. */
const noBar = () => 0
const noWatch = () => () => {}

export function Split({ side, children, at = 'start', orientation = 'horizontal', size = 280, min: least = 200, max = '50%', remember, sideScrolls = false, label = 'Resize', className }: SplitProps) {
  const vertical = orientation === 'vertical'
  // A Sidebar's bar: its own scroll-bar styles, if the app gave it any, count. Only side by side: one above the
  // other, the bar takes width, not the height that is sized.
  const scrolls = sideScrolls && !vertical
  const bar = useSyncExternalStore(scrolls ? watchZoom : noWatch, scrolls ? () => scrollBarWidth('desk-sidebar') : noBar, noBar)
  const min = least + bar
  const measure = (box: DOMRect | undefined) => (vertical ? box?.height : box?.width)
  const initial = Math.max(min, size)
  // The side panel's width, or its height when vertical.
  // Under the desk's scope, where there is a desk: a Split works outside one too.
  const scope = useStorageScope()
  const [kept, setExtent] = useState(() => recall(remember, scope, initial, min))
  // Never narrower than `min` as it is now: a bar that showed, or a `min` raised, widens a panel drawn narrower.
  const extent = Math.max(min, kept)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const length = (px: number) => `min(${px}px, ${max})`

  const commit = (next: number) => {
    const clamped = Math.max(min, Math.round(next))
    setExtent(clamped)
    keep(remember, scope, clamped)
  }

  /*
   * While dragging, only the variable on this element changes, so the panels follow the pointer
   * without re-rendering what is in them; the size is committed once, on release. It starts from
   * the size as drawn, which `max` may have capped, so the edge never lags behind the pointer.
   */
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    const element = root.current
    const origin = measure(panel.current?.getBoundingClientRect()) ?? extent
    const start = vertical ? event.clientY : event.clientX
    let next = origin
    handle.setPointerCapture?.(event.pointerId)
    if (element) element.dataset.dragging = ''
    const onMove = (move: PointerEvent) => {
      // Towards the middle is bigger, whichever edge the panel is at.
      const now = vertical ? move.clientY : move.clientX
      const pulled = at === 'start' ? now - start : start - now
      next = Math.max(min, origin + pulled)
      element?.style.setProperty('--desk-split-size', length(next))
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      if (element) delete element.dataset.dragging
      // Back to what React drew, so the commit is what draws the new size, and a click draws nothing.
      element?.style.setProperty('--desk-split-size', length(extent))
      if (Math.round(next) !== Math.round(origin)) commit(next)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  // The edge is a separator that can be focused, so the size can be set without a pointer.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const [forward, back] = vertical ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    const wider = at === 'start' ? forward : back
    const narrower = at === 'start' ? back : forward
    const drawn = measure(panel.current?.getBoundingClientRect()) || extent
    if (event.key === wider) commit(drawn + STEP)
    else if (event.key === narrower) commit(drawn - STEP)
    else if (event.key === 'Home') commit(min)
    else if (event.key === 'Enter') commit(initial)
    else return
    event.preventDefault()
  }

  const sidePanel = (
    <div key="side" ref={panel} className="desk-split-panel" data-side="">
      {side}
    </div>
  )
  const edge = (
    <div
      key="edge"
      role="separator"
      // The edge runs across the way the panels are laid out: a vertical edge between panels side by side.
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={extent}
      aria-valuemin={min}
      tabIndex={0}
      className="desk-split-edge"
      onPointerDown={startDrag}
      onKeyDown={onKeyDown}
      // Back to the size it started at, as a double-click on a divider does on a Mac.
      onDoubleClick={() => commit(initial)}
    />
  )
  const main = (
    <div key="main" className="desk-split-panel">
      {children}
    </div>
  )

  return (
    <div
      ref={root}
      className={['desk-split', className].filter(Boolean).join(' ')}
      data-at={at}
      data-orientation={orientation}
      style={{ '--desk-split-size': length(extent) } as CSSProperties}
    >
      {/* In reading order, so Tab walks the panels the way they are drawn. */}
      {at === 'start' ? [sidePanel, edge, main] : [main, edge, sidePanel]}
    </div>
  )
}
