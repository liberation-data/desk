import { useEffect, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

/*
 * What every overlay needs: a shared stack so Escape dismisses the topmost one
 * rather than all of them, and a focus trap that gives focus back on the way out.
 */

const layers: string[] = []
const isTopLayer = (id: string) => layers.at(-1) === id

export function useLayer(id: string, open: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!open) return
    layers.push(id)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isTopLayer(id)) return
      event.preventDefault()
      event.stopPropagation()
      onEscape()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      const at = layers.lastIndexOf(id)
      if (at >= 0) layers.splice(at, 1)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  })
}

const TABBABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

export const tabbable = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(el => !el.closest('[inert]'))

/** The element with focus, or null when none has it (the body holds it then). */
const focused = () =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null

/** Holds keyboard focus inside `panel` while open, and gives it back on close. */
export function useFocusTrap(panel: RefObject<HTMLElement | null>, open: boolean) {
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
      // The panel itself can hold focus (a popover is focusable so its keys scroll it): back from it is out of it.
      if (event.shiftKey && (active === first || active === panel.current || !panel.current.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      if (returnTo.current?.isConnected) returnTo.current.focus({ preventScroll: true })
    }
  }, [open, panel])
}

