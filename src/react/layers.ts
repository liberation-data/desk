import { useEffect, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { attachedSheet, sheetCovering, WINDOW_ATTRIBUTE } from '../core/commands.js'

/*
 * What every overlay needs: a shared stack so Escape dismisses the topmost one
 * rather than all of them, and a focus trap that gives focus back on the way out.
 * A base layer under all of these (HostOverview) is no layer here: it hears Escape as it bubbles, and only if not
 * defaultPrevented, so every layer above it, opened before it or after, takes the key first.
 */

const layers: string[] = []
const isTopLayer = (id: string) => layers.at(-1) === id

/** Whether another layer was opened above this one and is open still: a click there is that layer's, not outside this. */
export const hasLayerAbove = (id: string) => layers.includes(id) && !isTopLayer(id)

/*
 * Something carried is above every layer: Escape calls the drag off, and only the next one folds a layer. The
 * drag listens on the document, after this capture-phase listener, so while one is under way (its preview is
 * drawn) the key is left to it.
 */
const dragging = () => document.querySelector('.desk-drag-preview') !== null

/**
 * Puts an overlay on the shared stack while `open`, so Escape reaches only the topmost one. Its place is kept for
 * as long as it stays open: an overlay that renders again is not brought back above one opened after it. Given
 * `within`, the window it blocks (a window's sheet), Escape pressed in another window is left to that window.
 */
export function useLayer(id: string, open: boolean, onEscape: () => void, within?: Element | null) {
  const escape = useRef(onEscape)
  escape.current = onEscape
  const own = useRef(within)
  own.current = within
  useEffect(() => {
    if (!open) return
    layers.push(id)
    const onKeyDown = (event: KeyboardEvent) => {
      const at = own.current && (event.target as Element).closest?.(`[${WINDOW_ATTRIBUTE}]`)
      if (event.key !== 'Escape' || !isTopLayer(id) || dragging() || (at && at !== own.current)) return
      event.preventDefault()
      event.stopPropagation()
      escape.current()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      const at = layers.lastIndexOf(id)
      if (at >= 0) layers.splice(at, 1)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [id, open])
}

const TABBABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

/** A radio left out of Tab: its group has a choice, and it isn't it (Tab stops on the chosen one alone). */
const passedRadio = (el: HTMLElement, root: HTMLElement) =>
  el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && el.name !== '' &&
  root.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`) !== null

/** Not inert, nor hidden (a folded disclosure's fields): where focus can be at all. */
const shown = (el: HTMLElement) => !el.closest('[inert], [hidden]')

/**
 * What Tab stops at inside `root`, in order: shown, and not a control kept out of Tab (a segmented control's other
 * options, the unchosen radios of a group).
 */
export const tabbable = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(el => el.tabIndex >= 0 && shown(el) && !passedRadio(el, root))

/** Where focus starts in `root`: its first stop, but never a destructive button (HIG.md §6), Return would press it. */
export const startStop = (root: HTMLElement) => tabbable(root).find(stop => stop.dataset.intent !== 'destructive') ?? root

/** The element with focus, or null when none has it (the body holds it then). */
const focused = () =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null

/** The panels of the open focus traps, latest last: focus around them all (see useFocusTrap) is the top one's to take. */
const traps: RefObject<HTMLElement | null>[] = []

/** Holds keyboard focus inside `panel` while open, and gives it back on close. Returns where it gives it back to. */
export function useFocusTrap(panel: RefObject<HTMLElement | null>, open: boolean): RefObject<HTMLElement | null> {
  const returnTo = useRef<HTMLElement | null>(null)
  // What had focus is read as the layout settles, before an overlay's own layout effects can take it away
  // (a desk sheet makes the rest of the page inert, and a browser may then drop focus from the opener).
  useLayoutEffect(() => {
    if (open) returnTo.current = focused()
  }, [open])
  useEffect(() => {
    if (!open) return
    // Nothing had focus then: it was in an overlay closing in the same commit, which gives it back to its own
    // opener only now, in its passive cleanup. That opener is where this one's focus goes back to.
    returnTo.current ??= focused()
    const first = panel.current && (tabbable(panel.current)[0] ?? panel.current)
    first?.focus({ preventScroll: true })
    traps.push(panel)

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !panel.current) return
      const stops = tabbable(panel.current)
      // Nothing to tab to: focus that is in it (a popover holding only text has it on itself) stays there.
      if (!stops.length) {
        if (panel.current.contains(document.activeElement)) event.preventDefault()
        return
      }
      const [first, last] = [stops[0] as HTMLElement, stops.at(-1) as HTMLElement]
      const active = document.activeElement
      // Focus around the panel comes in, either way: on the panel itself (a popover is focusable so its keys scroll
      // it), on the page after a press on nothing, or on the window a sheet covers, which holds it once brought
      // forward. Focus elsewhere is left alone (another window, beside a window's sheet; a layer above this one).
      const around = (!active || active.contains(panel.current)) && traps.at(-1) === panel
      if (event.shiftKey && (active === first || around)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || around)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      traps.splice(traps.lastIndexOf(panel), 1)
      // Never into a window that is no longer in front (one brought forward closed it, see followAnchor), nor under a
      // sheet that opened over it (desk#536): the keys stay with the window in front, or the sheet.
      const to = returnTo.current
      if (to?.isConnected && !to.closest(`[${WINDOW_ATTRIBUTE}]:not([data-focused])`) && !attachedSheet(to)) to.focus({ preventScroll: true })
    }
  }, [open, panel])
  return returnTo
}

/**
 * A sheet's (Sheet, Alert): an embedded app's frame it covers is a document of its own, whose keys never pass the
 * sheet, and which its own script can focus, inert or not. Focus it takes, seen here only as the page's own blur, comes
 * back to where it was in `panel` (desk#527): a turn later, as Chrome keeps the frame focused if it is moved during
 * that blur. Where that is gone or off by then, it goes where `start` says the sheet opens. A field of the host's in a
 * window the sheet covers, focused by script (an autofocus after a fetch), gives it back once its focusin is heard
 * (desk#555); a desk-level sheet's and an Alert's page is inert, which never lets it in.
 */
export function useFocusFromCovered(panel: RefObject<HTMLElement | null>, open: boolean, start: (root: HTMLElement) => HTMLElement) {
  const startAt = useRef(start)
  startAt.current = start
  useEffect(() => {
    if (!open) return
    let was: HTMLElement | null = null
    const back = (sheet: HTMLElement, from: Element) => {
      if (document.activeElement !== from) return
      if (was && sheet.contains(was) && shown(was)) was.focus({ preventScroll: true })
      // Gone, or off since (a button disabled as it saves, a field folded away): where the sheet opens.
      if (document.activeElement === from) startAt.current(sheet).focus({ preventScroll: true })
    }
    const onFocusIn = (event: FocusEvent) => {
      const to = event.target as HTMLElement
      const sheet = panel.current
      if (sheet?.contains(to)) was = to
      // Not the window itself, which holds the focus once brought forward till Tab brings it in (useFocusTrap), nor a
      // frame, which is the blur's to see. Once this focusin is heard (React's onFocus), so the field's blur follows it.
      else if (sheet && !to.contains(sheet) && !(to instanceof HTMLIFrameElement) && attachedSheet(to) === sheet) queueMicrotask(() => back(sheet, to))
    }
    const onBlur = () =>
      setTimeout(() => {
        const at = document.activeElement
        const sheet = panel.current
        if (at instanceof HTMLIFrameElement && sheet && sheetCovering(at) === sheet) back(sheet, at)
      })
    document.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [open, panel])
}
