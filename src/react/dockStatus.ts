import { focusedId, isMinimized, windowType } from '../core/desk.js'
import type { DeskState, WindowId } from '../core/types.js'

/** What a dock item needs to say whether its windows are open: the item's window kind, and its id. */
export interface DockTarget {
  readonly id: string
  readonly window?: WindowId
  /** Whether its windows are open, said by someone else: an app a host runs reports its own. */
  readonly status?: DockStatus
}

/** Whether a dock item's windows are open, have focus, or are all minimized. */
export interface DockStatus {
  readonly running: boolean
  readonly focused: boolean
  readonly minimized: boolean
}

/** The window a dock item opens and reports as running: its `window`, or its id. */
export const windowOf = (item: DockTarget): WindowId => item.window ?? item.id

// A window is an item's when it is the very window (`app#rides`) or one of its kind (`query`, `query#2`).
const isItems = (id: WindowId, item: DockTarget) => id === windowOf(item) || windowType(id) === windowOf(item)

/** Whether any of these items' windows are open, have focus, or are all minimized. */
export const statusOf = (state: DeskState, items: readonly DockTarget[]): DockStatus => {
  const told = items.flatMap(i => (i.status ? [i.status] : []))
  // Items whose status is reported (a hosted app's, drawn by its host) say it themselves.
  if (told.length) {
    return {
      running: told.some(s => s.running),
      focused: told.some(s => s.focused),
      minimized: told.some(s => s.running) && told.every(s => !s.running || s.minimized),
    }
  }
  const key = focusedId(state)
  const windows = state.windows.filter(w => items.some(i => isItems(w.id, i)))
  return {
    // Any window of this kind counts: a second query window is still Query, running.
    running: windows.length > 0,
    focused: key !== null && items.some(i => isItems(key, i)),
    // Open, and none of it on the desk. One window of a kind still showing means the item is not.
    minimized: windows.length > 0 && windows.every(w => isMinimized(state, w.id)),
  }
}
