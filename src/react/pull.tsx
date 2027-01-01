import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { PULL_HELD, watchPulls } from '../core/pull.js'
import { Spinner } from './progress.js'

export interface Pull {
  /** What is being waited for, as a Spinner's: "Checking for new mail". Sentence case, no ellipsis. Read aloud as a pull counts. */
  readonly label: string
  /** Refresh. Called once a pull; make `busy` true in it, not after waiting for something. */
  readonly onPull: () => void
  /**
   * Whether the app is refreshing, whatever began it. The content stays down until it is false again. No pull counts
   * while it is true, and one begun elsewhere (a menu command) draws nothing here.
   */
  readonly busy: boolean
}

/** How long the content takes to go back up, in ms: the transition in windows.css, a number there, not a token (desk#611). Change them together. */
const CLOSE_MS = 200

/**
 * Pull to refresh for a list that scrolls itself: `Pane`'s `pull`, for one that can't be in a Pane. Draw what it returns
 * right before the scroller, in the same parent, which must have no `gap`. While the list is drawn down the parent is
 * `overflow: clip`, unless it sets its own. A list keeps the browser's bounce at its ends only by setting its own
 * `overscroll-behavior-y`, and is `box-sizing: border-box`: a height it sets has its padding in it. A pull is a
 * shortcut: keep a command that does the same (HIG.md §2).
 */
export function usePull(scroller: RefObject<HTMLElement | null>, pull: Pull | undefined): ReactNode {
  const mark = useRef<HTMLSpanElement>(null)
  const latest = useRef(pull)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [held, setHeld] = useState(false)
  const on = pull !== undefined
  const busy = pull?.busy ?? false

  // Straight to the page, not through a render: a pull moves with every step of the fingers.
  const draw = useCallback((to: HTMLElement, state: 'rest' | 'pulling' | 'held' | 'closing' | null, down = 0) => {
    clearTimeout(closing.current)
    for (const part of [to, mark.current]) {
      if (!part) continue
      if (state) part.setAttribute('data-desk-pull', state)
      else part.removeAttribute('data-desk-pull')
      if (down) part.style.setProperty('--desk-pull', `${down}px`)
      else part.style.removeProperty('--desk-pull')
    }
    mark.current?.style.setProperty('--desk-pull-near', String(Math.min(1, down / PULL_HELD)))
    if (state === 'closing') closing.current = setTimeout(() => draw(to, 'rest'), CLOSE_MS)
  }, [])

  // The scroller may be another element after any render: a list drawn again once it has rows.
  useLayoutEffect(() => {
    latest.current = pull
    setElement(on ? scroller.current : null)
  })

  useLayoutEffect(() => {
    if (!element) return
    draw(element, 'rest')
    const stop = watchPulls(
      element,
      {
        onMove: down => draw(element, 'pulling', down),
        onCancel: () => draw(element, 'closing'),
        onPull: () => {
          draw(element, 'held', PULL_HELD)
          setHeld(true)
          latest.current?.onPull()
        },
      },
      { ready: () => latest.current?.busy === false },
    )
    return () => {
      stop()
      draw(element, null)
      setHeld(false)
    }
  }, [element, draw])

  useLayoutEffect(() => {
    if (!held || busy) return
    setHeld(false)
    if (element) draw(element, 'closing')
  }, [held, busy, element, draw])

  if (!pull) return null
  return (
    <div className="desk-pull">
      <span ref={mark} className="desk-pull-mark">
        <Spinner label={held ? pull.label : ''} />
      </span>
    </div>
  )
}
