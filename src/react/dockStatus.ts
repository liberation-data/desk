import { focusedId, instancesOf, isMinimized, windowType } from '../core/desk.js'
import type { DeskState, WindowId } from '../core/types.js'

/** What a dock item needs to say whether its windows are open: the item's window kind, and its id. */
export interface DockTarget {
  readonly id: string
  readonly window?: WindowId
}

/** The window a dock item opens and reports as running: its `window`, or its id. */
export const windowOf = (item: DockTarget): WindowId => item.window ?? item.id

/** Whether any of these items' windows are open, have focus, or are all minimized. */
export const statusOf = (state: DeskState, items: readonly DockTarget[]) => {
  const key = focusedId(state)
  const windows = items.flatMap(i => instancesOf(state, windowOf(i)))
  return {
    // Any window of this kind counts: a second query window is still Query, running.
    running: windows.length > 0,
    focused: items.some(i => key !== null && windowType(key) === windowOf(i)),
    // Open, and none of it on the desk. One window of a kind still showing means the item is not.
    minimized: windows.length > 0 && windows.every(w => isMinimized(state, w.id)),
  }
}
