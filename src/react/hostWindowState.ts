import { useEffect, useState } from 'react'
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
