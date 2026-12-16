/*
 * The real window a host puts the page in, when the host draws no frame of its own: an Electron window with
 * `titleBarStyle: 'hidden'`, say. Its title bar is then the page's to draw, and on Linux and Windows Desk draws it
 * as the menu bar (`<MenuBar frame>`): the bar drags the window and carries its controls. The host hands the page
 * one of these (from a preload, say) and Desk calls it; nothing here knows Electron or Tauri.
 */

/** How the host window stands: what its controls show. */
export interface HostWindowState {
  /** It has the keyboard; its controls are drawn as an unfocused window's when it hasn't. */
  readonly focused: boolean
  /** Maximized: the zoom control offers Restore. */
  readonly zoomed: boolean
  /** Full screen, where the system draws no controls, and the bar draws none either. */
  readonly fullScreen: boolean
}

/** The real window a host (Electron, Tauri) puts the page in, when it draws no frame of its own. */
export interface HostWindow {
  minimize(): void
  /** Maximize, or restore, as the system's own control does. */
  zoom(): void
  close(): void
  state(): HostWindowState
  /** Called with the new state each time it changes. Returns a function that stops it. */
  onState(listener: (state: HostWindowState) => void): () => void
}

/** Whether `value` has the shape of a `HostWindow`: what a page checks before passing on what its preload gave it. */
export function isHostWindow(value: unknown): value is HostWindow {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (['minimize', 'zoom', 'close', 'state', 'onState'] as const).every(name => typeof candidate[name] === 'function')
}
