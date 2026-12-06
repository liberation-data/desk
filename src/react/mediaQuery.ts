import { useCallback, useSyncExternalStore } from 'react'

/**
 * Touch-first: a coarse pointer that cannot hover. A tablet with a trackpad reports otherwise. The desk
 * takes its full-screen layout there, and a host's shell hides its Workspaces button.
 */
export const TOUCH = '(pointer: coarse) and (hover: none)'

/** Whether a CSS media query matches now, re-read when it changes. False where there is no `matchMedia`. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = globalThis.matchMedia?.(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia?.(query).matches ?? false,
    () => false,
  )
}
