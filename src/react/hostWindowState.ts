import { useEffect, useLayoutEffect, useState } from 'react'
import type { HostWindow, HostWindowState } from '../core/hostWindow.js'

/** How the host window stands, followed as it changes; null without one. */
export function useHostWindowState(frame: HostWindow | undefined): HostWindowState | null {
  const [state, setState] = useState<HostWindowState | null>(() => frame?.state() ?? null)
  useEffect(() => {
    // A new frame, none, or a change between the first render and now: read again before listening.
    setState(frame?.state() ?? null)
    return frame?.onState(setState)
  }, [frame])
  return frame ? state : null
}

/** Stages the host window's controls are over now. */
let framed = 0

/**
 * Marks the document while the host window's controls are over a stage, as popovers and dialogs are drawn in the body,
 * outside it, and keep their clicks too (tokens.css). An attribute, not `:has()`, which is checked on every change.
 */
export function useHostFrameMark(on: boolean): void {
  useLayoutEffect(() => {
    if (!on) return
    framed += 1
    document.documentElement.toggleAttribute('data-desk-host-frame', true)
    return () => {
      framed -= 1
      document.documentElement.toggleAttribute('data-desk-host-frame', framed > 0)
    }
  }, [on])
}
