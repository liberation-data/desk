import type { HostToApp } from '../core/hosted.js'
import type { SlideView } from './slide.js'
import type { HostCapabilities, WorkspaceViews } from './workspaces.js'

/*
 * THE BROWSER HOST'S VIEWS: ONE IFRAME PER WORKSPACE.
 *
 * The browser host's adapter for the workspaces core (workspaces.ts): each workspace's page in an iframe of its own,
 * all of them filling one container (the desktop area), moved by a transform as the slide moves the desktop app's
 * views by their bounds. A frame is opened on its workspace's first visit, as a view is.
 *
 * Messages are the security surface, both ways. The host knows which app sent a message by the frame it came from:
 * one is heard only when `event.source` is that frame's window AND `event.origin` is the workspace's own origin, so
 * neither another frame nor a page the frame navigated to on another origin speaks as the app. A message to an app is
 * posted to its origin, never to '*', so a frame that has navigated elsewhere hears nothing. The app's end makes the
 * same checks the other way (Desk's `framedHost`).
 *
 * A frame of another origin than the host page's is sandboxed: its own scripts, forms and dialogs at its own origin,
 * and nothing more (no popups, no downloads, no navigating the host page). One on the host page's own origin is not:
 * a sandbox with `allow-same-origin` and `allow-scripts` gives it nothing it could not take, being the same origin,
 * so the host page trusts it as itself (the Worlds console, served by the page's own server).
 */

/** What the browser host can and cannot do, against the desktop's: Desk's docs list each difference and why. */
export const FRAME_CAPABILITIES: HostCapabilities = {
  capture: false,
  keysBeforePage: false,
  nativeMenus: false,
  openInTab: true,
  gestures: false,
  backends: false,
  attestation: false,
}

/** The sandbox a frame of another origin gets: its own scripts, forms and dialogs, at its own origin. */
export const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals'

/** One workspace as the browser host frames it. */
export interface FrameWorkspace {
  readonly id: string
  /** Its name, the frame's accessible name. */
  readonly title: string
  /** The page the frame loads. Its origin is the only one whose messages are heard as this app's. */
  readonly url: string
  /** What the frame may use beyond the page (the `allow` attribute), for one on the host page's origin: `microphone`. */
  readonly allow?: string
}

export interface FrameViewsOptions {
  /** The desktop area: the frames fill it. */
  readonly container: HTMLElement
  readonly workspaces: readonly FrameWorkspace[]
  /** A message from [id]'s frame, from its own origin: unchecked beyond that, as the router checks it. */
  readonly onMessage: (id: string, message: unknown) => void
  /** The host page's window; a test may give its own. */
  readonly window?: Window
}

/** The browser host's views, and what only it does: post to a frame, give a frame the keys. */
export interface FrameViews extends WorkspaceViews {
  /** Sends [id]'s app a message, at its own origin; nothing if its frame is not open. */
  post(id: string, message: HostToApp): void
  /** Gives [id]'s frame the keys. */
  focus(id: string): void
  /** [id]'s frame, once open. */
  frame(id: string): HTMLIFrameElement | undefined
  /** Where [id]'s view stands, for the shared specs: its offset, or null when hidden. */
  placement(id: string): number | null
  /** Takes every frame away and stops listening. */
  close(): void
}

export function createFrameViews(options: FrameViewsOptions): FrameViews {
  const win = options.window ?? window
  const doc = options.container.ownerDocument
  const byId = new Map(options.workspaces.map((w) => [w.id, w]))
  // Resolved as the frame's src is, against the document's base, so the origin heard is the one the frame loads.
  const hrefs = new Map(options.workspaces.map((w) => [w.id, new URL(w.url, doc.baseURI)]))
  for (const [id, url] of hrefs) {
    // An opaque origin ('null') would be heard from any page the frame went on to that has one too.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`Workspace '${id}' must be at an http(s) address, not ${url.protocol}`)
  }
  const origins = new Map([...hrefs].map(([id, url]) => [id, url.origin]))
  const frames = new Map<string, { readonly box: HTMLElement; readonly frame: HTMLIFrameElement }>()
  /** Each open frame's offset in the area and whether it shows, as the slide last set them. */
  const placed = new Map<string, { x: number; shown: boolean }>()

  const draw = (id: string): void => {
    const box = frames.get(id)?.box
    const at = placed.get(id)
    if (!box || !at) return
    box.hidden = !at.shown
    box.style.transform = at.x === 0 ? '' : `translateX(${Math.round(at.x)}px)`
  }

  const onMessage = (event: MessageEvent): void => {
    for (const [id, { frame }] of frames) {
      if (event.source !== null && event.source === frame.contentWindow && event.origin === origins.get(id)) {
        options.onMessage(id, event.data)
        return
      }
    }
  }
  win.addEventListener('message', onMessage)

  const open = (id: string): SlideView => {
    if (!frames.has(id)) {
      const w = byId.get(id)
      const href = hrefs.get(id)
      if (!w || !href) throw new Error(`No workspace '${id}'`)
      const box = doc.createElement('div')
      box.className = 'desk-frame-workspace'
      box.hidden = true
      const frame = doc.createElement('iframe')
      frame.className = 'desk-frame-workspace-page'
      frame.title = w.title
      if (origins.get(id) !== win.location.origin) {
        frame.setAttribute('sandbox', FRAME_SANDBOX)
        frame.referrerPolicy = 'no-referrer'
      } else if (w.allow) {
        frame.allow = w.allow
      }
      frame.src = href.href
      box.append(frame)
      options.container.append(box)
      frames.set(id, { box, frame })
      placed.set(id, { x: 0, shown: false })
    }
    const at = (): { x: number; shown: boolean } => placed.get(id) ?? { x: 0, shown: false }
    return {
      // Every view fills the area: the slide moves it across, and only its x changes.
      setBounds: ({ x }) => {
        placed.set(id, { ...at(), x })
        draw(id)
      },
      setVisible: (shown) => {
        placed.set(id, { ...at(), shown })
        draw(id)
      },
      // No picture of a frame can be taken from its host page: the slide goes on without one.
      capture: () => Promise.resolve(undefined),
    }
  }

  return {
    capabilities: FRAME_CAPABILITIES,
    open,
    opened: (id) => frames.has(id),
    size: () => ({ width: options.container.clientWidth, height: options.container.clientHeight }),
    visible: () => doc.visibilityState !== 'hidden',
    post(id, message) {
      const target = frames.get(id)?.frame.contentWindow
      const origin = origins.get(id)
      if (!target || origin === undefined) return
      try {
        target.postMessage(message, origin)
      } catch {
        // Not data a frame can be sent: the router sends only data, so nothing is lost.
      }
    },
    focus(id) {
      frames.get(id)?.frame.focus()
    },
    frame: (id) => frames.get(id)?.frame,
    placement: (id) => {
      const at = placed.get(id)
      return at?.shown ? at.x : null
    },
    close() {
      win.removeEventListener('message', onMessage)
      for (const { box } of frames.values()) box.remove()
      frames.clear()
      placed.clear()
    },
  }
}
