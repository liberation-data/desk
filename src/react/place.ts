import { useContext, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { OwnerContext } from './context.js'
import { followAnchor, placePopover } from './follow.js'

export * from './follow.js'

/** The dark scopes of GNOME's shell (looks.css): a list opened from one is marked, so it is drawn dark as its menus are. */
const SHELL = '.desk-menubar, .desk-dock, .desk-widget[data-front]'

/**
 * A control's list drawn as a popover is: placed beside `control` (below it, or above when it fits there and not below), at
 * least as wide, its start at the control's start in either direction, kept inside the window and held to its room
 * there, and no taller than 40% of the viewport, as before. Placed again as `shown` changes (new suggestions), and as
 * its window moves; closed (`close`) as its window is hidden or stops being the key window, or a sheet, the desk's or its
 * window's, opens over it or is up as it opens (followAnchor).
 */
export function useControlList(open: boolean, control: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, close: () => void, shown?: unknown) {
  const hide = useRef(close)
  hide.current = close
  const owner = useContext(OwnerContext)
  useLayoutEffect(() => {
    const at = control.current
    const element = list.current
    if (!open || !at || !element) return
    // Drawn in the body, so what it took from where it was is given it here: the direction it reads in, and a shell's dark set.
    const dir = getComputedStyle(at).direction
    element.dir = dir
    element.toggleAttribute('data-desk-shell', !!at.closest(SHELL))
    const place = () => {
      element.style.minWidth = `${at.getBoundingClientRect().width}px`
      placePopover(at, element, 'below', dir === 'rtl' ? 'end' : 'start', 4, innerHeight * 0.4)
    }
    return followAnchor(list, place, { anchor: at, owner, onHidden: () => hide.current() })
  }, [open, control, list, shown, owner])
}
