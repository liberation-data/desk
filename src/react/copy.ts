import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { formatShortcut } from '../core/shortcuts.js'

/** How long "Copied" stays before the button says Copy again. */
const COPIED_MS = 2000

/** Where a copy has got to: nothing yet, done, or the text selected for the person to copy. */
export type Copying = 'idle' | 'copied' | 'select'

/** What `useCopy` gives a view: where the copy has got to, the action, and what to say about it. */
export interface CopyState {
  readonly copying: Copying
  readonly copy: () => Promise<void>
  /** What the button says: Copy, Copied, or which keys copy the selection. */
  readonly button: string
  /** What a polite status region says, so the result is heard as well as seen. */
  readonly status: string
}

/**
 * Copying a block of text with a button, as `CodeBlock` and the About panel do.
 *
 * THE CLIPBOARD IS NOT ALWAYS THERE: a page over plain http has none, and a browser may refuse it.
 * Then `select`'s element is selected and the older copy command tried; where that fails too, the
 * selection stays and the button says which keys copy it, so the person is one keystroke away.
 * New text has been neither copied nor selected, so the state goes back to idle when `text` changes.
 */
export function useCopy(text: string, select: RefObject<HTMLElement | null>): CopyState {
  const [copying, setCopying] = useState<Copying>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const alive = useRef(true)
  const copied = useRef(text)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])
  // Put back while rendering, so not one frame says Copied over text nobody copied.
  if (copied.current !== text) {
    copied.current = text
    clearTimeout(timer.current)
    if (copying !== 'idle') setCopying('idle')
  }

  const settle = (next: Copying) => {
    // A copy that finishes after the view has gone has nothing left to say it in.
    if (!alive.current) return
    clearTimeout(timer.current)
    setCopying(next)
    if (next === 'copied') timer.current = setTimeout(() => setCopying('idle'), COPIED_MS)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      settle('copied')
    } catch {
      const selection = window.getSelection()
      if (select.current && selection) selection.selectAllChildren(select.current)
      let done = false
      try {
        done = document.execCommand('copy')
      } catch {
        // Unsupported: the selection is the way.
      }
      settle(done ? 'copied' : 'select')
    }
  }

  const keys = formatShortcut('mod+c')
  return {
    copying,
    copy,
    button: copying === 'copied' ? 'Copied' : copying === 'select' ? `Press ${keys}` : 'Copy',
    status: copying === 'copied' ? 'Copied' : copying === 'select' ? `Selected. Press ${keys} to copy.` : '',
  }
}
