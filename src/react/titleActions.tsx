import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { THEME_CHANGE } from '../core/themeChange.js'
import { Button } from './controls.js'
import { Popover } from './overlays.js'
import { tabbable } from './layers.js'

/*
 * A narrow title bar gives up its room in order: the note first (it shrinks), then the count's track (CSS
 * drops it below a width), then the actions, which fold behind a More button, and last the bar is crowded:
 * the count's words go, though they are still read out, and so does what is left of the note. The controls
 * never leave the bar, and the title keeps at least TITLE_LEAST of itself before anything folds: a window
 * that cannot say what it is has lost more than a Refresh button that is one click further away.
 */

/** What in a title bar is a control: pressed, it acts, rather than moving or zooming the window or staying in More. */
export const BAR_CONTROL = 'button, a[href]'

/** How much of the title is kept before anything folds: enough to tell one window from another. */
const TITLE_LEAST = 64

/** The room the bar lacks: what runs past its end, and how far the title is cut below its least. */
function lacking(bar: HTMLElement): number {
  const over = bar.scrollWidth - bar.clientWidth
  const title = bar.querySelector<HTMLElement>('.desk-title')
  const cut = title ? Math.min(title.scrollWidth, TITLE_LEAST) - title.clientWidth : 0
  return Math.max(0, over) + Math.max(0, cut)
}

/**
 * How many of a bar's `steps` are folded. One more folds while the bar lacks room, and the last unfolds
 * once the bar is as wide as it needed before that fold: measured, not guessed, so nothing flickers at the
 * edge or stays folded in a bar with room for it. Both happen before the browser paints, as the bar renders
 * and as a new text size or theme is put on it, or, when the bar is resized, by the next frame.
 */
export function useTitleFold(bar: RefObject<HTMLElement | null>, steps: number, content: string): number {
  const [folded, setFolded] = useState(0)
  // needed[n]: how wide the bar had to be with n steps folded, measured when the next one folded.
  const needed = useRef<number[]>([])
  // What it was folded for. A step that comes or goes changes what each fold means, and a shorter title or
  // note, or smaller text, needs less than was measured, so any of them starts it again from nothing folded.
  // The title and note are read as drawn: either may be markup, not a string, and still change; and the text
  // size is the title's own, however it was set (the person's choice, or a host's theme).
  const at = useRef('')
  const shown = Math.min(folded, steps)

  const check = useCallback(() => {
    const element = bar.current
    if (!element) return
    const title = element.querySelector('.desk-title')
    const key = [steps, content, title && getComputedStyle(title).fontSize, ...[title, element.querySelector('.desk-window-note')].map(part => part?.textContent)].join('\n')
    if (at.current !== key) {
      at.current = key
      needed.current = []
      // Folded, it unfolds and is checked again as it renders; with nothing folded, the bar is checked now.
      if (folded > 0) return setFolded(0)
    }
    const width = element.clientWidth
    if (shown > 0 && width >= (needed.current[shown - 1] ?? Infinity)) return setFolded(shown - 1)
    if (shown < steps) {
      const lack = lacking(element)
      if (lack > 0) {
        needed.current[shown] = width + lack
        setFolded(shown + 1)
      }
    }
  }, [bar, folded, shown, steps, content])

  const latest = useRef(check)
  latest.current = check
  const observer = useRef<ResizeObserver | null>(null)
  // The actions the observer watches besides the bar (see below).
  const watched = useRef<Element | null>(null)

  /*
   * A resize is checked at the next frame, not in the observer's report: folding changes the bar, and a
   * change to what is watched, made while the observer is telling of one, is an error in the browser. One
   * observer for the bar's life, calling whichever check is current. A new text size or theme is checked and
   * drawn in a microtask: it changes what the bar needs with no render here, and often no change to its
   * width, and Desk fires desk-themechange once the root has the new styles, so the bar measures as drawn. A
   * frame later, the new text would show for that frame in the old room, cut (desk#496), and longer still in
   * a hidden window, whose frames wait. Left to React, a fold from such an event is drawn in a later task,
   * maybe after a paint; the event may come from an effect, where flushSync can't run, hence the microtask.
   */
  useLayoutEffect(() => {
    const element = bar.current
    if (!element || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => latest.current())
    }
    const now = () => {
      cancelAnimationFrame(frame)
      queueMicrotask(() => flushSync(() => latest.current()))
    }
    const watcher = (observer.current = new ResizeObserver(later))
    watcher.observe(element)
    document.addEventListener(THEME_CHANGE, now)
    return () => {
      document.removeEventListener(THEME_CHANGE, now)
      watcher.disconnect()
      // A new observer (StrictMode sets this up twice) watches nothing yet, so the actions are watched again.
      observer.current = watched.current = null
      cancelAnimationFrame(frame)
    }
  }, [bar])

  // After every render: a longer title, a count that appears or new actions can each take the room. An
  // action can also grow by itself ("Refresh" becoming "Refreshing…") with no render here and the bar no
  // wider, so the actions standing in the bar are watched too.
  useLayoutEffect(() => {
    check()
    const actions = bar.current?.querySelector('.desk-window-actions') ?? null
    if (actions === watched.current) return
    if (watched.current) observer.current?.unobserve(watched.current)
    if (actions) observer.current?.observe(actions)
    watched.current = actions
  })

  return shown
}

/** A window's title-bar actions, or, folded, a More button holding them in a popover. */
export function TitleActions({ actions, folded }: { readonly actions: ReactNode; readonly folded: boolean }) {
  const [open, setOpen] = useState(false)
  // Whether the keyboard was on an action, on More or in its popover. Taking away what has focus says no blur,
  // so this still says so after a fold or unfold, and focus is put on what stands in its place.
  const focused = useRef(false)
  const actionsRef = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement | null>(null)
  const track = { onFocus: () => void (focused.current = true), onBlur: () => void (focused.current = false) }
  useLayoutEffect(() => {
    // Unfolded while open, it starts closed when it next folds.
    if (!folded) setOpen(false)
    const active = document.activeElement
    if (focused.current && (!active || active === document.body)) {
      const target = folded ? more.current : actionsRef.current && tabbable(actionsRef.current)[0]
      target?.focus()
    }
  }, [folded])
  if (!folded)
    return (
      <div className="desk-window-actions" ref={actionsRef} {...track}>
        {actions}
      </div>
    )
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="More actions"
      align="end"
      trigger={props => (
        <Button
          {...props}
          {...track}
          ref={button => {
            props.ref.current = more.current = button
          }}
          intent="quiet"
          size="small"
          className="desk-window-more"
          aria-label="More actions"
          icon="⋯"
        />
      )}
    >
      {/* A choice made here is done with, as from a menu: the popover closes behind it. */}
      <div className="desk-window-actions" data-folded="" {...track} onClick={event => (event.target as HTMLElement).closest(BAR_CONTROL) && setOpen(false)}>
        {actions}
      </div>
    </Popover>
  )
}
