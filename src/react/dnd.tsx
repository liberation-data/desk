import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { WINDOW_ATTRIBUTE } from '../core/commands.js'
import { useOptionalDesk, useWindowId } from './context.js'
import { accepted, DragContext, dragged, TARGET_ATTRIBUTE } from './dragContext.js'
import type { Accepts, Drag } from './dragContext.js'

export { DragProvider } from './dragContext.js'
export type { Accepts, Drag } from './dragContext.js'

/*
 * Dragging something from one window to another — a ride onto the map, a
 * document into a conversation. Built on Pointer Events rather than HTML5
 * drag-and-drop: the same code then works for touch and pen, the preview is
 * ours to draw, and a drag can be cancelled with Escape.
 *
 * What is dragged is a `type` and a `payload`. A target says which types it
 * takes; nothing else about the two windows is shared.
 */

const useDrag = () => {
  const context = useContext(DragContext)
  if (!context) throw new Error('Dragging needs a <DeskProvider> (or a <DragProvider>) above it')
  return context
}

/** What is being dragged right now, for a window that wants to show it is ready. */
export const useDragging = (): Drag | null => useDrag().state?.drag ?? null

/** One thing to pick up: what kind it is, which targets match against, and the thing itself. */
export interface DraggableOptions<T> {
  readonly type: string
  readonly payload: T
  /** What follows the pointer. Defaults to the type. */
  readonly preview?: ReactNode
  readonly disabled?: boolean
}

/** Props to spread on what is picked up, and whether it is being carried now. */
export interface DraggableResult {
  /** `data-desk-draggable` is left off while turned off, so the element scrolls by touch and selects as any other. */
  readonly dragProps: { readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void; readonly 'data-desk-draggable': true | undefined }
  readonly dragging: boolean
}

/** A list's source: the kind of thing each row carries. */
export interface DragSourceOptions {
  readonly type: string
  readonly disabled?: boolean
}

/** Props for each row, made with that row's payload, and whether one of them is being carried now. */
export interface DragSource<T> {
  /** Props for one item in a list: `rowProps={row => source.dragProps(row, row.name)}`. */
  readonly dragProps: (payload: T, preview?: ReactNode) => DraggableResult['dragProps']
  readonly dragging: boolean
}

/**
 * One source for a list of things: a hook cannot be called per row, so the row
 * says what it is as it is picked up.
 */
export function useDragSource<T>({ type, disabled }: DragSourceOptions): DragSource<T> {
  const { targets, setState } = useDrag()
  const from = useWindowId()
  // None under a DragProvider alone, which still drags; only bringing the window forward needs a desk.
  const desk = useOptionalDesk()
  const [dragging, setDragging] = useState(false)

  const start = useCallback(
    (payload: T, preview: ReactNode) => (event: ReactPointerEvent<HTMLElement>) => {
      if (disabled || event.button !== 0) return
      const startX = event.clientX
      const startY = event.clientY
      const handle = event.currentTarget
      let started = false

      // The nearest target around the pointer that takes it: one inside another that does not is passed through.
      const findTarget = (x: number, y: number) => {
        for (let element = document.elementFromPoint(x, y); (element = element?.closest(`[${TARGET_ATTRIBUTE}]`) ?? null); element = element.parentElement) {
          const key = element.getAttribute(TARGET_ATTRIBUTE) as string
          const target = targets.get(key)
          if (target && accepted(target.accepts, type)) return key
        }
        return null
      }

      const onMove = (move: PointerEvent) => {
        if (!started && !dragged(move.clientX - startX, move.clientY - startY)) return
        if (!started) {
          started = true
          setDragging(true)
          handle.setPointerCapture?.(move.pointerId)
        }
        move.preventDefault()
        setState({
          drag: { type, payload, from },
          x: move.clientX,
          y: move.clientY,
          over: findTarget(move.clientX, move.clientY),
          preview: preview ?? type,
        })
      }

      const finish = (drop: boolean, released?: PointerEvent) => {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.removeEventListener('pointercancel', onCancel)
        document.removeEventListener('keydown', onKey)
        if (!started) return
        setDragging(false)
        // Pointer capture sends the release back to where the drag began, and the browser then
        // counts the whole gesture as a click on it. A drag is never also a click.
        const swallow = (click: MouseEvent) => {
          click.stopPropagation()
          click.preventDefault()
        }
        globalThis.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => globalThis.removeEventListener('click', swallow, { capture: true }), 0)
        const key = drop && released ? findTarget(released.clientX, released.clientY) : null
        const target = key ? targets.get(key) : undefined
        setState(null)
        if (!target) return
        target.onDrop({ type, payload, from })
        // The window that took it comes forward: that is where the work moved to.
        const receiving = document.querySelector(`[${TARGET_ATTRIBUTE}="${key}"]`)?.closest(`[${WINDOW_ATTRIBUTE}]`)
        const windowId = receiving?.getAttribute(WINDOW_ATTRIBUTE)
        if (windowId) desk?.focus(windowId)
      }

      const onUp = (up: PointerEvent) => finish(true, up)
      // The browser took the pointer (a touch became a scroll): called off, as Escape does.
      const onCancel = () => finish(false)
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== 'Escape') return
        // The key is the drag's alone while one is carried: nothing after it, an overview behind it say, takes it too.
        if (started) key.preventDefault()
        finish(false)
      }

      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.addEventListener('pointercancel', onCancel)
      document.addEventListener('keydown', onKey)
    },
    [disabled, type, from, setState, targets, desk],
  )

  return {
    dragProps: useCallback((payload: T, preview?: ReactNode) => ({ onPointerDown: start(payload, preview), 'data-desk-draggable': disabled ? undefined : (true as const) }), [start, disabled]),
    dragging,
  }
}

/** Makes one thing picked up and carried. Spread `dragProps` on the element. */
export function useDraggable<T>({ type, payload, preview, disabled }: DraggableOptions<T>): DraggableResult {
  const source = useDragSource<T>({ type, ...(disabled === undefined ? {} : { disabled }) })
  return { dragProps: source.dragProps(payload, preview), dragging: source.dragging }
}

/** Which kinds this target takes, and what it does with one dropped on it. */
export interface DropTargetOptions<T> {
  readonly accepts: Accepts
  readonly onDrop: (drag: Drag<T>) => void
  readonly disabled?: boolean
}

/** Props to spread on the target, and whether something it takes is carried now, and over it. */
export interface DropTargetResult {
  readonly dropProps: Record<string, string | undefined>
  /** Something acceptable is being carried over this target right now. */
  readonly over: boolean
  /** Something acceptable is being carried somewhere: show where it could go. */
  readonly ready: boolean
}

/** Makes something a place to drop. Spread `dropProps` on the element. */
export function useDropTarget<T>({ accepts, onDrop, disabled }: DropTargetOptions<T>): DropTargetResult {
  const { state, targets } = useDrag()
  const id = useId()
  const latest = useRef({ accepts, onDrop })
  latest.current = { accepts, onDrop }

  useEffect(() => {
    if (disabled) return
    targets.set(id, {
      accepts: type => accepted(latest.current.accepts, type),
      onDrop: drag => latest.current.onDrop(drag as Drag<T>),
    })
    return () => {
      targets.delete(id)
    }
  }, [id, targets, disabled])

  const ready = Boolean(state && !disabled && accepted(accepts, state.drag.type))
  const over = ready && state?.over === id
  return {
    // The marks the stylesheet looks for, so a target lights up without the app wiring it.
    dropProps: {
      [TARGET_ATTRIBUTE]: disabled ? undefined : id,
      ...(ready ? { 'data-ready': 'true' } : {}),
      ...(over ? { 'data-over': 'true' } : {}),
    },
    over,
    ready,
  }
}
