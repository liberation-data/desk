import type {
  CascadeOptions,
  DeskOptions,
  DeskState,
  DeskWindow,
  Frame,
  OpenOptions,
  RestoreOptions,
  Size,
  Stage,
  WindowId,
  WindowLimits,
} from './types.js'
import { fitFrame, held, openFrame, preferredSize, prefers, stepFrom, validLayout, whole } from './layouts.js'
import type { LayoutStore, SavedLayout } from './layouts.js'
import { tellEach } from './events.js'

/** Which windows are open and how: what `createDesk` makes, and what every Desk component reads and changes. */
export interface Desk {
  /** The `storageScope` it was made with: what it remembers in the browser goes under it. Empty for none. */
  readonly storageScope: string
  getState(): DeskState
  /** Called with each new state, after the change. Returns a function that stops it. */
  subscribe(listener: (state: DeskState) => void): () => void
  /**
   * Opens a window filling the desk, over the ones already open, or brings it to the front if it is open.
   * One that declares a preferred size (`WindowLimits`) opens free, in unused space when there is some.
   */
  open(id: WindowId, options?: OpenOptions): void
  /** Opens another window of the same kind — `query#2` beside `query` — and returns its id. */
  openInstance(type: string, options?: OpenOptions): WindowId
  /** Closes a window, forgetting its route, so one opened again under its id starts afresh. */
  close(id: WindowId): void
  closeAll(): void
  /**
   * Off the desk without being closed: still open, still mounted, and keeping the mode and frame it
   * had. Focusing or opening it again brings it back.
   */
  minimize(id: WindowId): void
  /**
   * Where a window is inside itself, without bringing it forward: the window saying where it has got
   * to. An empty route clears it. Nothing happens for a window that is not open.
   */
  setRoute(id: WindowId, route: string): void
  /** Brings a window forward, and back onto the desk when it was minimized. */
  focus(id: WindowId): void
  /**
   * Frees a window: where it last was, or at its preferred size in unused space, or at the next step of the cascade.
   * Given a frame, puts it there.
   */
  float(id: WindowId, frame?: Frame): void
  /** Makes a window fill the desk, remembering where it was so freeing it again puts it back. */
  fill(id: WindowId): void
  /** Zooms: fills a free window, or frees a filled one. */
  toggleMode(id: WindowId): void
  /** Places windows exactly where they are given, as free windows. Arrange uses it. */
  placeAll(frames: Readonly<Record<WindowId, Frame>>): void
  /** Replaces the whole state, e.g. from a URL. Unknown shapes are normalised, not trusted. */
  restore(state: DeskState, options?: RestoreOptions): void
  /** Where new free windows open and `fitToStage` fits to: the desk asks it each time, so it can follow the element. */
  setStage(stage: () => Stage): void
  /**
   * How big each window may be, and likes to be. Nothing given puts back what the desk was made with.
   * Given `defaults` as well, sets both in one step, as `setDefaultLimits` would, so no window waiting to be placed
   * is placed by one before the other is known: `<Desktop>` does this.
   */
  setLimits(limits?: (id: WindowId) => WindowLimits | null, options?: { readonly defaults?: ((id: WindowId) => WindowLimits | null) | undefined }): void
  /**
   * The limits a window gets when `limits` gives it none, such as a comfortable size for every window on a large
   * desk: `() => WINDOW_SIZES.document`. A window with limits of its own keeps them. Returning null leaves a window
   * out, as `<Desktop defaultLimits>` leaves About and Settings to theirs. Nothing given: none, as at first.
   */
  setDefaultLimits(defaults?: (id: WindowId) => WindowLimits | null): void
  /** What this window has said about its size, else the default limits, or null. */
  limits(id: WindowId): WindowLimits | null
  /**
   * The desk changed size — an external display unplugged, a window resized. Brings every free
   * window back onto it, and puts each one back where it was when the room returns. Says which
   * windows had to be made smaller to fit, because more than one of those means a layout that no
   * longer exists and is worth laying out again.
   */
  fitToStage(): FitResult
}

/** What a resize did: nothing, moved a window in, shrank one, or gave one its old frame back. */
export interface FitResult {
  readonly moved: readonly WindowId[]
  readonly squeezed: readonly WindowId[]
  readonly restored: readonly WindowId[]
}

/** A desk with nothing open, as `closeAll` leaves it: an `initial` or a `restore` that opens nothing. */
export const EMPTY: DeskState = { windows: [], stack: [] }

const DEFAULT_CASCADE: CascadeOptions = {
  maxWidth: 720,
  maxHeight: 520,
  margin: 16,
  step: { x: 32, y: 28 },
  wrap: 6,
}

const DEFAULT_STAGE: Stage = { width: 1024, height: 768, guess: true }

/** A window's entry in a record keyed by id. Own keys only: a window called `constructor` is not `Object`'s. */
const entryFor = <T>(record: Readonly<Record<WindowId, T>> | undefined, id: WindowId): T | undefined =>
  record && Object.hasOwn(record, id) ? record[id] : undefined

/** Where a window is inside itself, or `''` when nobody has said. */
export const routeOf = (state: DeskState, id: WindowId): string => entryFor(state.routes, id) ?? ''

/** Open, and off the desk: still mounted, and not somewhere anyone can point at. */
export const isMinimized = (state: DeskState, id: WindowId): boolean => state.minimized?.includes(id) ?? false

/** The windows on the desk, in the order they were opened: what Arrange lays out. */
export const onDesk = (state: DeskState): readonly DeskWindow[] =>
  state.minimized?.length ? state.windows.filter(w => !isMinimized(state, w.id)) : state.windows

/**
 * The key window: the frontmost one on the desk. A minimized window keeps its place in the stack,
 * so it comes back where it was, but is never key — there is nothing on screen to type into.
 */
export const focusedId = (state: DeskState): WindowId | null => {
  for (let i = state.stack.length - 1; i >= 0; i--) {
    const id = state.stack[i] as WindowId
    if (!isMinimized(state, id)) return id
  }
  return null
}

/**
 * Two windows onto the same thing — a second query beside the first — are the
 * same kind with different ids: `query`, then `query#2`. The part before the
 * `#` says what to render; the whole id says which one this is.
 */
export const windowType = (id: WindowId): string => id.split('#')[0] ?? id

/** Every open window of a kind, in the order they were opened: `query`, `query#2`… */
export const instancesOf = (state: DeskState, type: string): readonly DeskWindow[] =>
  state.windows.filter(w => windowType(w.id) === type)

/** Whether a window is open, minimized or not: `open` on one brings it forward rather than opening another. */
export const isOpen = (state: DeskState, id: WindowId): boolean => state.windows.some(w => w.id === id)

/** The frame of a cascade step: down and right of the last by `step`, wrapping after `wrap`, fitted to the stage. */
export function cascadeFrame(floatingCount: number, stage: Stage, options: CascadeOptions = DEFAULT_CASCADE): Frame {
  const { top = 0 } = stage
  const width = Math.max(0, Math.min(options.maxWidth, stage.width - options.margin * 2))
  const height = Math.max(0, Math.min(options.maxHeight, stage.height - top - options.margin * 2))
  const n = floatingCount % options.wrap
  return {
    x: Math.min(options.margin + n * options.step.x, Math.max(0, stage.width - width - options.margin)),
    y: top + Math.min(options.margin + n * options.step.y, Math.max(0, stage.height - top - height - options.margin)),
    width,
    height,
  }
}

/** Which cascade step a frame sits on, or -1 once it has been dragged off one. */
export function cascadeSlot(frame: Frame, stage: Stage, options: CascadeOptions = DEFAULT_CASCADE): number {
  for (let slot = 0; slot < options.wrap; slot++) {
    const candidate = cascadeFrame(slot, stage, options)
    if (candidate.x === frame.x && candidate.y === frame.y) return slot
  }
  return -1
}

/**
 * The next free step of the cascade. Counting floating windows is not enough: a
 * window closed from the middle frees its step, and the count wraps — either way
 * a new window would open exactly on top of one already there, hiding it.
 */
export function nextCascadeFrame(windows: readonly DeskWindow[], stage: Stage, options: CascadeOptions = DEFAULT_CASCADE): Frame {
  const taken = new Set(
    windows.flatMap(w => (w.mode === 'floating' ? [cascadeSlot(w.frame, stage, options)] : [])),
  )
  for (let slot = 0; slot < options.wrap; slot++) if (!taken.has(slot)) return cascadeFrame(slot, stage, options)
  return cascadeFrame(taken.size % options.wrap, stage, options)
}

/** A frame of this size in the middle of the stage, made smaller where the stage is, keeping a margin. */
export function centredFrame(size: Size, stage: Stage, margin: number): Frame {
  const { top = 0 } = stage
  // A stage not measured yet has no size to fit to: the size as asked, at the margin.
  if (stage.width <= 0 || stage.height <= 0) return { x: margin, y: top + margin, ...size }
  const width = Math.max(0, Math.min(size.width, stage.width - margin * 2))
  const height = Math.max(0, Math.min(size.height, stage.height - top - margin * 2))
  return { x: Math.round((stage.width - width) / 2), y: Math.round((stage.height + top - height) / 2), width, height }
}

/** Is this frame wholly on a desk of this size? */
const withinStage = (frame: Frame, stage: Stage) =>
  frame.x >= 0 && frame.y >= (stage.top ?? 0) && frame.x + frame.width <= stage.width && frame.y + frame.height <= stage.height

const sameFrame = (a: Frame, b: Frame) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** Drops duplicate ids and makes the stack agree with the windows. */
export function normalise(state: DeskState): DeskState {
  const windows = state.windows.filter((w, i, all) => all.findIndex(o => o.id === w.id) === i)
  const ids = new Set(windows.map(w => w.id))
  const stacked = state.stack.filter((id, i, all) => ids.has(id) && all.indexOf(id) === i)
  const unstacked = windows.map(w => w.id).filter(id => !stacked.includes(id))
  const minimized = state.minimized?.filter((id, i, all) => ids.has(id) && all.indexOf(id) === i) ?? []
  const stack = [...unstacked, ...stacked]
  // A list or a string has entries too, keyed `0`, `1`…: restored from storage, it would route a window called `0`.
  const given = typeof state.routes === 'object' && !Array.isArray(state.routes) ? (state.routes ?? {}) : {}
  const routes = Object.entries(given).filter(([id, route]) => ids.has(id) && typeof route === 'string' && route)
  // Left out while nothing is minimized or routed: the everyday state is the two lists it always was.
  return {
    windows,
    stack,
    ...(minimized.length ? { minimized } : {}),
    ...(routes.length ? { routes: Object.fromEntries(routes) } : {}),
  }
}

/** Keeps the field out of the state while nothing is minimized, so the everyday state is two lists. */
function withMinimized(state: DeskState, ids: readonly WindowId[]): DeskState {
  if (ids.length) return { ...state, minimized: ids }
  if (!state.minimized) return state
  const { minimized: _none, ...rest } = state
  return rest
}

/** One window's route set, or cleared by `''`, keeping the field out of the state while no window has one. */
function withRoute(state: DeskState, id: WindowId, route: string): DeskState {
  if (routeOf(state, id) === route) return state
  const { [id]: _old, ...others } = state.routes ?? {}
  const routes = route ? { ...others, [id]: route } : others
  if (Object.keys(routes).length) return { ...state, routes }
  const { routes: _none, ...rest } = state
  return rest
}

/**
 * A window's kept layout, or none: a store is the app's, and what it gives back (damaged storage, a store of its own) is
 * checked as storage is. One that throws is no layout too, since a window that can't open is a poor way to find out.
 */
function loadLayout(store: LayoutStore | undefined, type: string): SavedLayout | undefined {
  try {
    return validLayout(store?.load(type))
  } catch {
    return undefined
  }
}

/** Keeps a window's layout if the store can: one that throws mustn't stop the window floating or filling. */
function saveLayout(store: LayoutStore | undefined, type: string, layout: SavedLayout): void {
  try {
    store?.save(type, layout)
  } catch {
    // Not kept, so it opens next time as if nothing were.
  }
}

/**
 * A desk with no DOM and no React: which windows are open, how, in what order, and where each is inside itself.
 * Every change is a new immutable state, told to subscribers only when something actually changed.
 */
export function createDesk(options: DeskOptions = {}): Desk {
  const cascade: CascadeOptions = { ...DEFAULT_CASCADE, ...options.cascade }
  let stage: () => Stage = options.stage ?? (() => DEFAULT_STAGE)
  let state = normalise(options.initial ?? EMPTY)
  // Until somebody says, who likes to be what size is not known.
  let limits = options.limits
  let defaults: ((id: WindowId) => WindowLimits | null) | undefined
  const listeners = new Set<(state: DeskState) => void>()
  const layouts = options.layouts

  const commit = (next: DeskState) => {
    if (next === state) return
    state = next
    tellEach(listeners, listener => listener(state))
  }

  /*
   * Forward, and back onto the desk: there is no focused-but-minimized window, so every way of
   * choosing one comes back through here.
   */
  const toFront = (s: DeskState, id: WindowId): DeskState => {
    // Only when it was off the desk: another minimized window's list rebuilt would tell everyone of no change.
    const shown = isMinimized(s, id) ? withMinimized(s, s.minimized!.filter(x => x !== id)) : s
    return shown.stack.at(-1) === id ? shown : { ...shown, stack: [...shown.stack.filter(x => x !== id), id] }
  }

  const nextFrame = (s: DeskState) => nextCascadeFrame(s.windows, stage(), cascade)

  const replace = (s: DeskState, window: DeskWindow): DeskState => ({
    ...s,
    windows: s.windows.map(w => (w.id === window.id ? window : w)),
  })

  const find = (id: WindowId) => state.windows.find(w => w.id === id)

  /** Where each window was last free, so filling it and freeing it again is not a surprise. */
  const remembered = new Map<WindowId, Frame>()

  /*
   * Where a window was before the desk got smaller.
   *
   * Undocking a laptop is not a decision about your layout: the windows you spread across a big
   * screen are suddenly past its edge, where they cannot be dragged back from. They are brought in
   * — and kept, so plugging the display back in puts them out again exactly as they were. Move a
   * window yourself while small and that is a decision, so the old frame is forgotten.
   */
  const beforeShrink = new Map<WindowId, Frame>()

  /** A remembered frame is only worth restoring while it still lands on this screen. */
  const fits = (frame: Frame | undefined) => {
    if (!frame) return undefined
    const { width, height, top = 0 } = stage()
    return frame.x + 40 <= width && frame.y + 20 <= height && frame.x >= 0 && frame.y >= top ? frame : undefined
  }

  /* Already in the mode being asked for, so nothing to change — except that it may be off the desk. */
  const restoreIfMinimized = (id: WindowId) => {
    if (isMinimized(state, id)) commit(toFront(state, id))
  }

  const limitsOf = (id: WindowId) => limits?.(id) ?? defaults?.(id) ?? null

  /** Is there a measured desk to place a window on, and does it know what the window likes? */
  const ready = () => {
    const { width, height, guess } = stage()
    return (limits || defaults) && !guess && width > 0 && height > 0
  }

  /** Where a kind of window was left, on today's desk: a step on from any of its kind already free on it. */
  const leftAt = (s: DeskState, id: WindowId, saved = loadLayout(layouts, windowType(id))): Frame | null => {
    const kept = saved?.mode === 'floating' ? fitFrame(saved.frame, stage()) : null
    if (!kept) return null
    const siblings = s.stack.flatMap(other => {
      const w = s.windows.find(w => w.id === other)
      return w?.mode === 'floating' && windowType(w.id) === windowType(id) ? [w.frame] : []
    })
    return stepFrom(kept, siblings, stage(), cascade.step, cascade.margin)
  }

  /** Where a window that declares a preferred size opens among these, or null: it does not, or there is no room. */
  const spot = (s: DeskState, id: WindowId): Frame | null => {
    const wants = limitsOf(id)
    if (!prefers(wants) || !ready()) return null
    const { width, height, top = 0, area = { x: 0, y: 0, width, height } } = stage()
    const { margin, step } = cascade
    const x = Math.max(margin, area.x)
    const y = Math.max(top + margin, area.y)
    const room = whole({
      x,
      y,
      width: Math.min(width - margin, area.x + area.width) - x,
      height: Math.min(height - margin, area.y + area.height) - y,
    })
    const size = preferredSize(wants, room)
    if (!size) return null
    // As drawn: one held to a maximum covers less than its frame, and one that fills the desk covers all of it.
    const drawn = (w: DeskWindow): Frame => {
      if (w.mode === 'filled') return room
      const l = limitsOf(w.id)
      return {
        ...w.frame,
        width: held(w.frame.width, l?.minWidth, l?.maxWidth),
        height: held(w.frame.height, l?.minHeight, l?.maxHeight),
      }
    }
    const visible = onDesk(s)
    const front = focusedId({ ...s, stack: s.stack.filter(other => visible.some(w => w.id === other)) })
    const focused = visible.find(w => w.id === front)
    return openFrame({ room, size, windows: visible.map(drawn), focused: focused ? drawn(focused) : null, gap: margin, step })
  }

  /*
   * Opened, or named by a URL, before the desk was measured or had been told who likes to be what size:
   * placed once it knows. Kept as the window it was, so one that has since been moved is left alone.
   */
  const waiting = new Map<WindowId, DeskWindow>()
  /** Of those, the ones asked to open free: on a measured desk they would have taken no kept layout, so they take none. */
  const free = new WeakSet<DeskWindow>()

  /** These windows, each where opening it would have put it: past the ones opened before, and any free one. */
  const place = (s: DeskState, ids: ReadonlySet<WindowId>): DeskState => {
    const unplaced = new Set(s.windows.filter(w => ids.has(w.id) && prefers(limitsOf(w.id))).map(w => w.id))
    return [...unplaced].reduce((placed, id) => {
      unplaced.delete(id)
      const at = placed.windows.findIndex(w => w.id === id)
      const around = {
        ...placed,
        windows: placed.windows.filter((w, i) => w.id !== id && !unplaced.has(w.id) && (i < at || w.mode === 'floating')),
      }
      const frame = (free.has(placed.windows[at] as DeskWindow) ? null : leftAt(around, id)) ?? spot(around, id)
      if (!frame) return placed
      beforeShrink.delete(id)
      return replace(placed, { id, mode: 'floating', frame })
    }, s)
  }

  const placeWaiting = () => {
    if (!waiting.size || !ready()) return
    const ids = new Set([...waiting].flatMap(([id, window]) => (find(id) === window ? [id] : [])))
    waiting.clear()
    commit(place(state, ids))
  }

  // Plain functions rather than methods, so `const { open } = desk` works.
  const float = (id: WindowId, frame?: Frame) => {
    const window = find(id)
    if (!window) return
    if (window.mode === 'floating' && !frame) return restoreIfMinimized(id)
    // One that likes a size and never was free here, having opened filling, frees to that size in unused space.
    const next = frame ?? fits(remembered.get(id)) ?? spot({ ...state, windows: state.windows.filter(w => w.id !== id) }, id) ?? nextFrame(state)
    if (frame) {
      remembered.set(id, frame)
      // Put here on purpose, so this is where it belongs now.
      beforeShrink.delete(id)
    }
    saveLayout(layouts, windowType(id), { mode: 'floating', frame: next })
    commit(toFront(replace(state, { id, mode: 'floating', frame: next }), id))
  }

  const fill = (id: WindowId) => {
    const window = find(id)
    if (!window) return
    waiting.delete(id)
    if (window.mode === 'filled') return restoreIfMinimized(id)
    remembered.set(id, window.frame)
    // Filled on purpose: a frame from before the desk shrank no longer belongs to it.
    beforeShrink.delete(id)
    saveLayout(layouts, windowType(id), { mode: 'filled' })
    commit(toFront(replace(state, { id, mode: 'filled' }), id))
  }

  const desk: Desk = {
    storageScope: options.storageScope ?? '',
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    open(id, opts = {}) {
      if (find(id)) {
        const forward = toFront(state, id)
        commit(opts.route === undefined ? forward : withRoute(forward, id, opts.route))
        return
      }
      const asked = opts.mode || opts.frame
      const saved = asked ? undefined : loadLayout(layouts, windowType(id))
      // What was asked for, then where it was left, then a size asked for, centred, then where a window of its
      // preferred size has space.
      const given =
        opts.frame ??
        (saved ? leftAt(state, id, saved) : opts.mode === 'filled' ? null : opts.size ? centredFrame(opts.size, stage(), cascade.margin) : spot(state, id))
      const mode = opts.mode ?? (given ? 'floating' : 'filled')
      const window: DeskWindow = mode === 'filled' ? { id, mode } : { id, mode, frame: given ?? nextFrame(state) }
      // Where it would open on a measured desk is not known yet: placed once it is. One asked to open free waits too.
      if (!opts.frame && !opts.size && (opts.mode ?? saved?.mode) !== 'filled' && !ready()) {
        waiting.set(id, window)
        if (opts.mode) free.add(window)
      }
      // Spread, not a fresh pair: a state literal here drops `minimized`, and every window off the desk comes back.
      const opened = { ...state, windows: [...state.windows, window], stack: [...state.stack, id] }
      commit(opts.route ? withRoute(opened, id, opts.route) : opened)
    },

    openInstance(type, opts = {}) {
      const taken = new Set(state.windows.map(w => w.id))
      let id = type
      for (let n = 2; taken.has(id); n++) id = `${type}#${n}`
      desk.open(id, opts)
      return id
    },

    close(id) {
      if (!find(id)) return
      waiting.delete(id)
      // A window opened again under this id is a new one, with no older frame to go back to.
      beforeShrink.delete(id)
      const closed: DeskState = { ...state, windows: state.windows.filter(w => w.id !== id), stack: state.stack.filter(x => x !== id) }
      // A window opened again starts where it is opened, not where it was left.
      commit(withRoute(withMinimized(closed, state.minimized?.filter(x => x !== id) ?? []), id, ''))
    },

    minimize(id) {
      if (!find(id) || isMinimized(state, id)) return
      // The stack is left alone: a window comes back to where it was, not to the front of everything.
      commit(withMinimized(state, [...(state.minimized ?? []), id]))
    },

    closeAll() {
      // As closing each one does.
      waiting.clear()
      beforeShrink.clear()
      if (state.windows.length) commit(EMPTY)
    },

    setRoute(id, route) {
      if (find(id)) commit(withRoute(state, id, route))
    },

    focus(id) {
      if (find(id)) commit(toFront(state, id))
    },

    float,
    fill,

    toggleMode(id) {
      const window = find(id)
      if (!window) return
      if (window.mode === 'filled') float(id)
      else fill(id)
    },

    placeAll(frames) {
      const ids = Object.keys(frames)
      if (!ids.length) return
      ids.forEach(id => {
        const frame = frames[id]
        if (frame) remembered.set(id, frame)
        // Arranged on purpose, as a window put somewhere by hand is.
        beforeShrink.delete(id)
      })
      let changed = false
      const windows = state.windows.map((w): DeskWindow => {
        const frame = entryFor(frames, w.id)
        // Where it already is, or not open: an arrangement that moves nothing tells nobody.
        if (!frame || (w.mode === 'floating' && sameFrame(w.frame, frame))) return w
        changed = true
        return { id: w.id, mode: 'floating', frame }
      })
      if (changed) commit({ ...state, windows })
    },

    restore(next, opts = {}) {
      beforeShrink.clear()
      const restored = normalise(next)
      const fresh = new Set<WindowId>()
      const { top = 0 } = stage()
      const windows = [...restored.windows]
      restored.windows.forEach((w, i) => {
        if (w.mode !== 'floating') return
        const open = find(w.id)
        // Open and placed already, so where it is, or was before it filled the desk, is where it belongs.
        const placed = open && waiting.get(w.id) !== open && prefers(limitsOf(w.id))
        const was = placed ? (open.mode === 'floating' ? open.frame : fits(remembered.get(w.id))) : undefined
        if (!was) fresh.add(w.id)
        // A link's cascade knows nothing of the host window's controls: a step below them. One free already, as Back
        // gives it, stays where it was put.
        const frame = was ?? (top && w.frame.y < top && w !== open && nextCascadeFrame(windows, stage(), cascade))
        // Not a step with no height, as on a desk not measured yet. Left alone it is the same window, so `free` still knows it.
        if (frame && frame.height) windows[i] = { ...w, frame }
      })
      waiting.clear()
      if (!opts.place) return commit(restored)
      const kept = { ...restored, windows }
      if (ready()) return commit(place(kept, fresh))
      windows.forEach(w => fresh.has(w.id) && waiting.set(w.id, w))
      commit(kept)
    },

    setStage(next) {
      stage = next
      placeWaiting()
    },

    setLimits(next, opts) {
      limits = next ?? options.limits ?? (() => null)
      if (opts) defaults = opts.defaults
      placeWaiting()
    },

    setDefaultLimits(next) {
      defaults = next
      placeWaiting()
    },

    limits: limitsOf,

    fitToStage() {
      const nothing: FitResult = { moved: [], squeezed: [], restored: [] }
      const size = stage()
      if (size.width <= 0 || size.height <= 0) return nothing
      placeWaiting()
      const moved: WindowId[] = []
      const squeezed: WindowId[] = []
      const restored: WindowId[] = []
      const windows = state.windows.map((window): DeskWindow => {
        // The desk is big enough again for where this window used to be: put it back, free again if it had to fill.
        const before = beforeShrink.get(window.id)
        if (before && withinStage(before, size)) {
          beforeShrink.delete(window.id)
          restored.push(window.id)
          return { id: window.id, mode: 'floating', frame: before }
        }
        if (window.mode !== 'floating') return window
        if (withinStage(window.frame, size)) return window
        const fitted = fitFrame(window.frame, size)
        if (!beforeShrink.has(window.id)) beforeShrink.set(window.id, before ?? window.frame)
        if (!fitted) {
          // Too small to be a window here at all: it fills the desk until there is room again.
          squeezed.push(window.id)
          return { id: window.id, mode: 'filled' as const }
        }
        // Only nudged back in, or actually made smaller? The second means its place is gone.
        if (fitted.width < window.frame.width || fitted.height < window.frame.height) squeezed.push(window.id)
        else moved.push(window.id)
        return { ...window, frame: fitted }
      })
      if (!moved.length && !squeezed.length && !restored.length) return nothing
      commit({ ...state, windows })
      return { moved, squeezed, restored }
    },
  }
  return desk
}
