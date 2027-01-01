import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { TEXT_SCALE_TOKEN } from '../core/scheme.js'
import { THEME_CHANGE } from '../core/themeChange.js'
import { recalled, remember as keep, useStorageScope } from './context.js'
import { readsRightToLeft } from './direction.js'
import { followPlace, observeSize } from './place.js'

/*
 * Two panels in one window, with the edge between them to drag: a list beside its detail, a picker
 * beside the canvas it fills.
 *
 * They are one app, so they are one window: they open, close, minimize and move together, and
 * nothing can pull them apart. Only the edge between them moves, and it is remembered, so the side
 * panel opens at the size it was left at. Dragging things from one panel to the other is the
 * ordinary drag and drop (`useDragSource`, `useDropTarget`), which does not care where its ends are.
 *
 * An edge can also stay put (`fixed`), with an empty strip in place of its line (`gap`), or stand at an open folding
 * phone's hinge (`fold`), read from tokens the host sets (desk#613).
 */

/**
 * A size along the split: the side panel's width, or its height one above the other.
 * - A number is px, as it always was.
 * - `"50%"` is that much of the split, and follows it as the window resizes: a pane at half the window.
 * - `"200sp"` is px at 100% text that grow with the text size the person chose in Appearance (`--desk-text-scale`),
 *   as Desk's text and the rows holding it do, so a `min` chosen to hold a side panel's rows at 100% holds them at
 *   150% too. Named for Android's sp, the px that follow the person's font size. Not rem: Desk sizes its text in px
 *   times that scale, and never changes the root's font size, so a rem doesn't grow with it.
 *
 * A size dragged or stepped is remembered as drawn, within `min` and `max`, in the unit of `size`, so a fraction goes on following the window
 * and an sp size the text size; reset, `size` itself is. Under a `max` in other CSS an arrow key at the most stores a step past it, which
 * CSS still caps as drawn. An older version's remembered size, a number, still opens as px.
 */
export type SplitSize = number | `${number}%` | `${number}sp`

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
  /** The side panel's width, or height when vertical, until it is dragged: px, a fraction or sp (`SplitSize`). Default 280. */
  readonly size?: SplitSize
  /**
   * The narrowest it can be dragged to (`SplitSize`). Default 200. With `sideScrolls`, a scroll bar's room is added to
   * it. A remembered size below it opens at it, so raising `min` keeps people who sat at the old narrowest there.
   */
  readonly min?: SplitSize
  /**
   * The side panel scrolls, as a long `Sidebar` does: a classic scroll bar's room, measured on the side's own
   * scroller (its `.desk-sidebar`, else the panel's first element), is added to `min`, and to `size` where that is
   * below it, so what `min` was chosen to hold still fits once a bar shows. It is measured again as that element
   * changes size (a bar showing, the zoom changing its width), and once seen it is kept, so a panel widened until it
   * no longer scrolls stays wide enough. Where bars are drawn over the content (a Mac's, GNOME's with overlay
   * scrolling) it adds nothing, nor does it one above the other, where the bar takes width, not the height that is
   * sized. Default false.
   */
  readonly sideScrolls?: boolean
  /**
   * The most of the split it may take: a `SplitSize`, `50%` (the default), `420` px or `"320sp"` beside a `min` in sp,
   * or any other CSS length (`"30rem"`). A size remembered from a big screen never leaves a small one without room
   * for the rest. The edge announces the size as drawn, in px (`aria-valuenow`, read from the panel under other CSS),
   * and `aria-valuemin`; `aria-valuemax` once laid out, the cap for a `SplitSize` or px one (or the split's length where that is less), else the
   * split's own length.
   */
  readonly max?: SplitSize | string
  /** Remembers the size in this browser under this key, so the panel opens at the size it was left at. Not while `fixed` or `fold`. */
  readonly remember?: string
  /**
   * The edge doesn't move: there is nothing to grab, no separator to focus, no keys and no resize cursor, and `size`
   * (within `min` and `max`) places it, never a size remembered. For panes a layout places itself. Default false.
   */
  readonly fixed?: boolean
  /**
   * With `fixed`, an empty strip this many px between the panes, where the 1px line would be: no line is drawn, and
   * what is behind the split (the window's ground) shows. Ignored on an edge that moves, which needs its line to grab,
   * and with `fold`, which takes its gap from the hinge.
   */
  readonly gap?: number
  /**
   * The panes meet an open folding phone's hinge, and leave its width empty (desk#613). Fixed, as `fixed`. Where the
   * host sets the fold tokens (`--desk-fold-left` and `--desk-fold-width` for a hinge from top to bottom, or
   * `--desk-fold-top` and `--desk-fold-height` for one across with `orientation="vertical"`, in px from the
   * viewport), the panel before the hinge ends at it and the one after starts past it, whichever side the side panel
   * is at and whichever way the layout reads: a hinge is where it is. `min` and `max` don't apply there. Without
   * them (no fold, or a phone folded shut), or with a hinge outside the split or across one of its ends, it is drawn at
   * `size`, with its line, as `fixed`. The split measures its own place in the viewport, as it resizes, as the window
   * does, as anything around it scrolls, as an animation or transition ends and as a window frame around it moves,
   * so it may start after a sidebar or inside a frame.
   * Default false.
   */
  readonly fold?: boolean
  /** What the edge is called to assistive technology. Default "Resize". */
  readonly label?: string
  readonly className?: string
}

/** How far an arrow key moves the edge, in px whatever the unit: what is drawn moves the same at every size. */
const STEP = 16

/** `text` as a `SplitSize`, a bare number as px, or null where it is none. */
const sizeOf = (text: string): SplitSize | null =>
  /^(\d*\.)?\d+(%|sp)?$/.test(text) ? (/\d$/.test(text) ? Number(text) : (text as SplitSize)) : null

function recall(name: string | undefined, scope: string, fallback: SplitSize): SplitSize {
  const stored = sizeOf(recalled(scope, 'split', name) ?? '')
  // Anything that is not a positive size is none; a bare number is px, as earlier versions kept it. One below `min`,
  // left before `min` was raised, is drawn at the narrowest, where it was left, not back at the default.
  return stored !== null && parseFloat(String(stored)) > 0 ? stored : fallback
}

/** A size in px, given the split's own length along the way it is sized and the text size. */
const pxOf = (size: SplitSize, whole: number, scale: number) => {
  const text = String(size)
  return parseFloat(text) * (text.endsWith('%') ? whole / 100 : text.endsWith('sp') ? scale : 1)
}

/** `px` within `b`, as the CSS `min(max(MIN, KEPT), MAX)` draws it: the most wins where the narrowest outgrows it. */
const clampOf = (b: { readonly min: number; readonly max: number }, px: number) => Math.min(b.max, Math.max(b.min, px))

/** A size as CSS, with `add` px more: a fraction stays one, so it follows the split without a render. */
const cssOf = (size: SplitSize, add: number) => {
  if (typeof size === 'number') return `${size + add}px`
  const own = size.endsWith('%') ? size : `${parseFloat(size)}px * var(--desk-text-scale)`
  return own === size && !add ? own : `calc(${own}${add ? ` + ${add}px` : ''})`
}

/** The element in the side panel that scrolls: its `Sidebar`, else whatever the panel holds. */
function scrollerOf(panel: HTMLElement | null): HTMLElement | null {
  const found = panel?.querySelector('.desk-sidebar') ?? panel?.firstElementChild
  return found instanceof HTMLElement ? found : null
}

/** The room a border takes: none drawn with no style, whatever width it is given. */
const borderOf = (width?: string, kind?: string) => (!kind || kind === 'none' || kind === 'hidden' ? 0 : parseFloat(width ?? '') || 0)

/**
 * The room a classic scroll bar takes in `element`, in px: its border box less its padding box. 0 for a bar drawn
 * over the content, and while it doesn't scroll.
 */
function barOf(element: HTMLElement): number {
  // In the element's own window: a Split can be drawn in another document (a window popped out).
  const style = element.ownerDocument.defaultView?.getComputedStyle(element)
  const borders = borderOf(style?.borderLeftWidth, style?.borderLeftStyle) + borderOf(style?.borderRightWidth, style?.borderRightStyle)
  return Math.max(0, Math.round(element.offsetWidth - element.clientWidth - borders))
}

export function Split({ side, children, at = 'start', orientation = 'horizontal', size = 280, min: least = 200, max = '50%', remember, sideScrolls = false, label = 'Resize', fixed = false, gap, fold = false, className }: SplitProps) {
  const vertical = orientation === 'vertical'
  // An edge that doesn't move: at a fold too. A gap only there, and not at a fold, whose gap is the hinge's.
  const still = fixed || fold
  const strip = still && !fold && gap !== undefined && gap > 0 ? gap : null
  // Where the split's content starts in the viewport and its size, for CSS to take the fold tokens from: only at a fold.
  const [origin, setOrigin] = useState<{ readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null>(null)
  // Only side by side: one above the other, the bar takes width, not the height that is sized.
  const scrolls = sideScrolls && !vertical
  const [bar, setBar] = useState(0)
  const added = scrolls ? bar : 0
  // The split's own length the way it is sized (0 until it is laid out), and the text size: what a fraction and sp
  // are in px, for what the edge announces. The drag and the keys read them as they are then (`bounds`); the drawing
  // itself is CSS and needs neither.
  const [whole, setWhole] = useState(0)
  const [scale, setScale] = useState(1)
  // The panel as drawn, read only under a `max` left to CSS, which nothing here can work out.
  const [seen, setSeen] = useState(0)
  const measure = (box: DOMRect | undefined) => (vertical ? box?.height : box?.width)
  const scaleOf = (box: HTMLElement) =>
    parseFloat(box.ownerDocument.defaultView?.getComputedStyle(box).getPropertyValue(TEXT_SCALE_TOKEN) ?? '') || 1
  // The side panel's width, or its height when vertical.
  // Under the desk's scope, where there is a desk: a Split works outside one too.
  const scope = useStorageScope()
  const [remembered, setKept] = useState(() => recall(remember, scope, size))
  // A fixed edge is where `size` puts it, never where it was left when it moved.
  const kept = still ? size : remembered
  // `max` as a SplitSize where it is one, `420px` taken as px; any other CSS is left to CSS, and caps nothing read here.
  const cap = typeof max === 'number' ? max : sizeOf(max.replace(/(\d)px$/, '$1'))
  // The narrowest and the most in px, for a split `whole` long (0 until laid out) at text size `scale`; the most is
  // Infinity where the cap can't be read in px.
  const boundsFrom = (whole: number, scale: number) => ({
    min: pxOf(least, whole, scale) + added,
    max: Math.min(whole || Infinity, cap === null ? Infinity : pxOf(cap, whole || Infinity, scale)),
  })
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const measured = () => measure(panel.current?.getBoundingClientRect()) ?? 0
  // The bounds read from the layout at the moment of use, not the last render: the split may have resized since it
  // drew, as during a drag. `now` is the panel as drawn.
  const bounds = () => {
    const box = root.current!
    const whole = measure(box.getBoundingClientRect()) ?? 0
    const scale = scaleOf(box)
    const b = boundsFrom(whole, scale)
    return { ...b, whole, scale, now: measured() || clampOf(b, pxOf(kept, whole, scale)) }
  }
  // Never narrower than `min` as it is now: a bar that showed, or a `min` raised, widens a panel drawn narrower.
  // Px with px is worked out here, as it always was; any other mix is left to CSS. The same while dragging.
  const extentOf = (value: SplitSize) =>
    typeof value === 'number' && typeof least === 'number' ? `${Math.max(least + added, value)}px` : `max(${cssOf(least, added)}, ${cssOf(value, 0)})`
  const length = (value: SplitSize) => `min(${extentOf(value)}, ${cap === null ? max : cssOf(cap, 0)})`
  // As announced: from the last render's layout, and the panel as drawn under a `max` left to CSS.
  const shown = boundsFrom(whole, scale)
  const drawn = cap === null && seen ? seen : clampOf(shown, pxOf(kept, whole, scale))
  useLayoutEffect(() => {
    if (cap === null) setSeen(measured())
  })

  // Measured as the split resizes, and the text size read again as it changes (`desk-themechange`), in the split's
  // own document: it can be drawn in another (a window popped out).
  useLayoutEffect(() => {
    const box = root.current!
    const doc = box.ownerDocument
    const read = () => {
      setWhole(measure(box.getBoundingClientRect()) ?? 0)
      setScale(scaleOf(box))
    }
    read()
    const stop = observeSize(box, read)
    doc.addEventListener(THEME_CHANGE, read)
    return () => {
      stop?.()
      doc.removeEventListener(THEME_CHANGE, read)
    }
  }, [vertical])

  /*
   * At a fold, where the split's content box starts in the viewport and how big it is, in px, as the fold tokens are
   * given: CSS takes it from the hinge's place, so the panes meet it wherever the split starts (after a sidebar, inside a
   * frame, inset by the safe area), and tells a hinge outside the split. Measured again as the split resizes, as the
   * viewport does (a fold opening or turning does both), as anything around it scrolls, as an animation or transition
   * ends (a sheet it opened in has slid into place) and as a window frame around it
   * moves (followPlace, as a popover follows its control, though nothing here floats or closes). The tokens themselves are read by CSS, so a host that sets or
   * changes them needs to tell the split nothing.
   */
  useLayoutEffect(() => {
    if (!fold) {
      setOrigin(null)
      return undefined
    }
    const box = root.current!
    const read = () => {
      const r = box.getBoundingClientRect()
      const style = box.ownerDocument.defaultView?.getComputedStyle(box)
      const px = (name: string) => parseFloat(style?.getPropertyValue(name) ?? '') || 0
      const border = (side: string) => borderOf(style?.getPropertyValue(`border-${side}-width`), style?.getPropertyValue(`border-${side}-style`))
      const [left, top] = [border('left') + px('padding-left'), border('top') + px('padding-top')]
      const next = {
        x: r.left + left,
        y: r.top + top,
        w: r.width - left - border('right') - px('padding-right'),
        h: r.height - top - border('bottom') - px('padding-bottom'),
      }
      // Scrolling anywhere calls this: nothing to draw again while the split hasn't moved.
      setOrigin(was => (was && was.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h ? was : next))
    }
    const stop = followPlace(root, read, box)
    const sizes = observeSize(box, read)
    // Measured mid-way through an entrance (a sheet sliding in, a wizard's step), it would stay out by what was left of
    // the slide: nothing resizes or scrolls as that ends. Neither event leaves a shadow root, so the split's is heard too.
    const roots = new Set<Node>([box.ownerDocument, box.getRootNode()])
    const ends = ['animationend', 'transitionend']
    for (const end of ends) for (const root of roots) root.addEventListener(end, read, true)
    return () => {
      stop()
      sizes?.()
      for (const end of ends) for (const root of roots) root.removeEventListener(end, read, true)
    }
  }, [fold])

  /*
   * The bar is measured on the side's own scroller, in its own document and styles, before paint and again whenever
   * that element's size changes: its content box shrinks as a bar appears, and the zoom changes the bar's CSS width.
   * A bar once seen is kept: a 0 reading doesn't drop it, or widening the panel until it stops scrolling would
   * narrow it again. The observer is armed again only when the scroller is another element: as the split draws, or
   * as the side swaps it itself (a Sidebar drawn once its rows load), which the split doesn't see.
   */
  const watching = useRef<{ readonly target: HTMLElement; readonly stop?: (() => void) | undefined } | null>(null)
  const follow = () => {
    const target = scrolls ? scrollerOf(panel.current) : null
    if (watching.current?.target === target) return
    watching.current?.stop?.()
    watching.current = null
    if (!target) return
    const read = () => {
      const seen = barOf(target)
      if (seen > 0) setBar(seen)
    }
    read()
    watching.current = { target, stop: observeSize(target, read) }
  }
  useLayoutEffect(follow)
  useLayoutEffect(() => {
    const box = panel.current
    const swaps = scrolls && box && typeof MutationObserver !== 'undefined' ? new MutationObserver(follow) : null
    swaps?.observe(box!, { childList: true, subtree: true })
    return () => {
      swaps?.disconnect()
      watching.current?.stop?.()
      watching.current = null
    }
  }, [scrolls])

  const set = (value: SplitSize) => {
    setKept(value)
    keep(scope, 'split', remember, String(value))
  }
  // A size reached in px, kept as drawn (`max` caps it) in the unit of `size`: a fraction of the split as it is now, or
  // sp at this text size.
  const commit = (next: number) => {
    const b = bounds()
    const clamped = Math.round(clampOf(b, next))
    const unit = typeof size === 'string' && (b.whole || size.endsWith('sp')) ? size.slice(-1) : ''
    set(unit === '%' ? `${Math.round((clamped / b.whole) * 1000) / 10}%` : unit ? `${Math.round(clamped / b.scale)}sp` : clamped)
  }
  // Back to the size it started at, as itself: CSS caps it as drawn, so a wider window opens it at `size` again.
  const reset = () => set(size)
  /*
   * Whether the edge grows the panel moving right, or down: at the start, as left to right draws it. Side by side under
   * right-to-left the panels are mirrored, so it is the other way. Read as each drag or key begins, from the split's
   * own layout, so it follows a `dir` changed since it drew; one above the other is never mirrored.
   */
  const forward = () =>
    (at === 'start') !== (!vertical && readsRightToLeft(root.current))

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
    const origin = bounds().now
    const start = vertical ? event.clientY : event.clientX
    const grows = forward()
    let next = origin
    handle.setPointerCapture?.(event.pointerId)
    if (element) element.dataset.dragging = ''
    const onMove = (move: PointerEvent) => {
      // Towards the middle is bigger, whichever edge the panel is at and whichever way the layout reads.
      const now = vertical ? move.clientY : move.clientX
      const pulled = grows ? now - start : start - now
      next = origin + pulled
      // As at rest, floor and all, so CSS keeps it within the bounds as the split is now.
      element?.style.setProperty('--desk-split-size', length(next))
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      if (element) delete element.dataset.dragging
      // Under a `max` left to CSS, the panel as drawn is the only reading of where CSS capped it.
      const reached = cap === null ? measured() || next : next
      // Back to what React drew, so the commit is what draws the new size, and a click draws nothing.
      element?.style.setProperty('--desk-split-size', length(kept))
      if (Math.round(next) !== Math.round(origin)) commit(reached)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  // The edge is a separator that can be focused, so the size can be set without a pointer.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The arrow pointing away from the side panel widens it, mirrored with the panels in right-to-left.
    const [ahead, back] = vertical ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    const grows = forward()
    const wider = grows ? ahead : back
    const narrower = grows ? back : ahead
    const b = bounds()
    if (event.key === wider) commit(b.now + STEP)
    else if (event.key === narrower) commit(b.now - STEP)
    else if (event.key === 'Home') commit(b.min)
    else if (event.key === 'Enter') reset()
    else return
    event.preventDefault()
  }

  const sidePanel = (
    <div key="side" ref={panel} className="desk-split-panel" data-side="">
      {side}
    </div>
  )
  // A fixed edge is only the line, or the strip: nothing to grab, focus or announce.
  const edge = still ? (
    <div key="edge" className="desk-split-edge" />
  ) : (
    <div
      key="edge"
      role="separator"
      // The edge runs across the way the panels are laid out: a vertical edge between panels side by side.
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-label={label}
      // As drawn, in px: `max` or the split may cap what was asked for.
      aria-valuenow={Math.round(drawn)}
      // Never above what is drawn: a `min` in sp can outgrow a `max` in px as the text grows.
      aria-valuemin={Math.round(Math.min(shown.min, shown.max))}
      // Left out until laid out; the split's own length under a cap it can't read in px.
      aria-valuemax={shown.max < Infinity ? Math.round(shown.max) : undefined}
      tabIndex={0}
      className="desk-split-edge"
      onPointerDown={startDrag}
      onKeyDown={onKeyDown}
      // Back to the size it started at, as a double-click on a divider does on a Mac.
      onDoubleClick={reset}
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
      data-fixed={still ? '' : undefined}
      data-fold={fold ? '' : undefined}
      data-gap={strip === null ? undefined : ''}
      style={
        {
          '--desk-split-size': length(kept),
          ...(strip === null ? {} : { '--desk-split-gap': `${strip}px` }),
          ...(origin ? { '--desk-split-x': `${origin.x}px`, '--desk-split-y': `${origin.y}px`, '--desk-split-w': `${origin.w}px`, '--desk-split-h': `${origin.h}px` } : {}),
        } as CSSProperties
      }
    >
      {/* In reading order, so Tab walks the panels the way they are drawn. */}
      {at === 'start' ? [sidePanel, edge, main] : [main, edge, sidePanel]}
    </div>
  )
}
