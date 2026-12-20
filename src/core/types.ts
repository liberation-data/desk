import type { LayoutStore } from './layouts.js'

export type WindowId = string

export interface Frame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

/** The desk's size, and the part of it windows are laid out in: inside its padding, clear of a dock over it. */
export interface Stage extends Size {
  /** Default: all of it. */
  readonly area?: Frame
  /** How much of its top the host window's own controls take: a window is placed below it. Default: none. */
  readonly top?: number
  /** Nothing has been measured: a window that declares a preferred size waits to be placed. */
  readonly guess?: boolean
}

export type DeskWindow =
  /** Fills the desk, at whatever size the desk is. */
  | { readonly id: WindowId; readonly mode: 'filled' }
  | { readonly id: WindowId; readonly mode: 'floating'; readonly frame: Frame }

export type WindowMode = DeskWindow['mode']

export interface DeskState {
  /** Open windows in the order they were opened. Arrange lays them out in this order, so focusing never reshuffles them. */
  readonly windows: readonly DeskWindow[]
  /** Window ids back to front. The last one that is not minimized has focus. */
  readonly stack: readonly WindowId[]
  /**
   * Open, still mounted, and off the desk. Minimizing is not a way for a window to sit on the desk,
   * so it is not a mode: the window keeps the mode and the frame it had, and comes back to them.
   * Absent while nothing is minimized, which is most of the time.
   */
  readonly minimized?: readonly WindowId[]
  /**
   * Where each window is inside itself: Settings at a section, a list at one item. The desk only
   * holds it — what a route means is the window's — so a link, a command or another window can open
   * one somewhere, and the window can say where it has got to. Absent while no window has one.
   */
  readonly routes?: Readonly<Record<WindowId, string>>
}

export interface CascadeOptions {
  readonly maxWidth: number
  readonly maxHeight: number
  readonly margin: number
  readonly step: { readonly x: number; readonly y: number }
  /** After this many floating windows the cascade wraps back to the top-left. */
  readonly wrap: number
}

export interface DeskOptions {
  readonly cascade?: Partial<CascadeOptions>
  /** Reports the stage's size, so floating windows open inside it. */
  readonly stage?: () => Stage
  /**
   * How big each window may be, and likes to be. `<Desktop limits>` replaces it while it is given; said
   * here, the desk knows it without React, and before `<Desktop>` mounts.
   */
  readonly limits?: (id: WindowId) => WindowLimits | null
  readonly initial?: DeskState
  /** Remembers how each kind of window was left, and opens it that way again. */
  readonly layouts?: LayoutStore
  /**
   * Keeps what this app remembers in the browser apart from other Desk apps on the same origin: split sizes,
   * widgets kept in front and setup progress go under `desk.<scope>.…`. Empty, the default, keeps the keys as they were.
   */
  readonly storageScope?: string
}

export interface OpenOptions {
  /** Open as a free window rather than filling the desk. Given a frame, it floats there. */
  readonly mode?: WindowMode
  readonly frame?: Frame
  /**
   * A window that is best free at a size of its own, such as a big Settings: unless the person left it filled
   * or at a frame last time, it opens free at this size, centred and fitted to the desk.
   */
  readonly size?: Size
  /** Where inside the window: given to a window already open, it moves there as it comes forward. */
  readonly route?: string
}

export interface RestoreOptions {
  /**
   * The free windows' frames are a guess, as a URL's are. A window that declares a preferred size stays where
   * it is if it is open, and is otherwise placed as opening it would; the rest take the frames given.
   */
  readonly place?: boolean
}

/** How big a window may be, and likes to be. Everything is optional; a window with no limits takes what it is given. */
export interface WindowLimits {
  readonly minWidth?: number
  readonly minHeight?: number
  readonly maxWidth?: number
  readonly maxHeight?: number
  /**
   * As tall as its content, up to `maxHeight`, while it sits centred: a short form is not a tall window with
   * room to spare under it. Taller content scrolls inside it as usual. A window dragged or resized free takes
   * the height it is given.
   */
  readonly fitContent?: boolean
  /**
   * How wide the window likes to open. No limit: it can be dragged bigger, zoomed, filled and arranged as
   * any other. A window that says either of these opens free, where it covers no visible window if there
   * is such a place, and filling the desk when the desk is too small for it. Held between the minimum and the
   * maximum. Said in one dimension only, it opens as big as the desk allows in the other.
   */
  readonly preferredWidth?: number
  /** How tall the window likes to open. See `preferredWidth`. */
  readonly preferredHeight?: number
}
