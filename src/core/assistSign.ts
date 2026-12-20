import { WINDOW_ATTRIBUTE } from './commands.js'
import { tellEach } from './events.js'

/*
 * THE ASSISTANT'S SIGN: WHILE THE HOST'S ASSISTANT IS DRIVING THIS APP, THE WINDOW IT WORKS IN SAYS SO (desk#372).
 *
 * The host keeps the run (host/assist.ts): from the assistant's first set, or the window opened for it, until a quiet
 * spell after its last call, or a stop. It tells this app whether it is driving and what the sign says, and the app
 * draws it: a border in the assisted colour round the window holding the control it last touched, with a label in
 * that window's title bar naming the assistant and a Stop button. A window with no title bar (a bare one), or a page
 * with no Desk windows at all, gets the frame round the whole page instead, its label at the top.
 *
 * The sign is there so the person sees what the assistant does, not to hold off an app: apps are trusted, so the app
 * drawing it is enough. What the person reads never rests on colour alone: the label says it, and a polite live
 * region says it once a run. Stop here is a shortcut to the host's own: the host ends the run, and its own stop does
 * as well.
 *
 * This is the light half every hosted app loads, with no React: the state, the windows that can draw it, and the page
 * frame. `Desktop`'s windows draw their own (react/Desktop.tsx).
 */

/** What the sign says now. */
export interface AssistSign {
  /** The assistant's name, as the host gave it. */
  readonly name: string
  /** The host opened the window for the assistant this run. */
  readonly opened: boolean
  /** The Desk window that draws it, round the control the assistant last touched; null when the page frame does. */
  readonly window: Element | null
}

/** The label's words: who is using the window, and whether they opened it. */
export const assistSignText = (sign: Pick<AssistSign, 'name' | 'opened'>): string =>
  sign.opened ? `${sign.name} opened this window and is using it` : `${sign.name} is using this window`

let sign: AssistSign | null = null
let driving: { readonly name: string; readonly opened: boolean } | null = null
let touched: WeakRef<Element> | null = null
let stopper: (() => void) | null = null
const listeners = new Set<() => void>()
/** The windows on this page that draw the sign in their own title bar. */
const drawers = new Set<Element>()

/** The sign now: null while the assistant isn't driving this app. */
export const assistSign = (): AssistSign | null => sign

/** Calls `listener` whenever the sign changes. Returns a stop. */
export function watchAssistSign(listener: () => void): () => void {
  const own = () => listener()
  listeners.add(own)
  return () => void listeners.delete(own)
}

/** Presses the sign's Stop: the host ends the run, and the sign goes now rather than when the host's answer comes. */
export function stopAssistSign(): void {
  const stop = stopper
  if (!sign || !stop) return
  stop()
  showAssistDriving(null, null)
}

/**
 * A window that draws the sign in its own title bar while it holds what the assistant touched. `Desktop`'s windows
 * register themselves; any other window is framed with the page. Returns an unregister.
 */
export function drawAssistSignIn(window: Element): () => void {
  drawers.add(window)
  update()
  return () => {
    if (drawers.delete(window)) update()
  }
}

/** The bridge's half: the host says whether its assistant is driving, and how to tell it the person pressed Stop. */
export function showAssistDriving(next: { readonly name: string; readonly opened: boolean } | null, stop: (() => void) | null): void {
  const starting = next !== null && driving === null
  driving = next
  stopper = next ? stop : null
  if (!next) touched = null
  update()
  if (starting && sign) say(assistSignText(sign))
  if (!next) say('')
}

/**
 * The bridge's half, as it closes: the sign goes, if it is this bridge's (`stop` the one it gave), so one connection
 * closing leaves another's run drawn.
 */
export function dropAssistDriving(stop: () => void): void {
  if (stopper === stop) showAssistDriving(null, null)
}

/** The bridge's half: the assistant set (or undid) this control, so the sign moves to the window round it. */
export function assistTouched(el: Element | null): void {
  touched = el ? new WeakRef(el) : null
  update()
}

/** The window round what the assistant last touched, if it draws the sign itself. */
function drawingWindow(): Element | null {
  const el = touched?.deref()
  if (!el?.isConnected) return null
  const window = el.closest(`[${WINDOW_ATTRIBUTE}]`)
  return window && drawers.has(window) ? window : null
}

function update(): void {
  const next: AssistSign | null = driving ? { name: driving.name, opened: driving.opened, window: drawingWindow() } : null
  const same = next === sign || (next && sign && next.name === sign.name && next.opened === sign.opened && next.window === sign.window)
  // Drawn again even when the sign is the same: an app that rewrote the page's body took the frame with it.
  frame(next && !next.window ? next : null)
  if (same) return
  sign = next
  tellEach(listeners, listener => {
    try {
      listener()
    } catch {
      // One listener's failure is its own: the rest still hear.
    }
  })
}

/** The page frame, drawn while the sign is the page's: null takes it away. */
let pageFrame: { readonly root: HTMLElement; readonly text: HTMLElement } | null = null
function frame(shown: AssistSign | null): void {
  if (typeof document === 'undefined' || !document.body) return
  if (!shown) {
    pageFrame?.root.remove()
    pageFrame = null
    return
  }
  if (!pageFrame || !pageFrame.root.isConnected) {
    const root = document.createElement('div')
    root.className = 'desk-assist-frame'
    root.setAttribute('data-desk-assist-frame', '')
    const label = document.createElement('div')
    label.className = 'desk-assist-sign'
    const text = document.createElement('span')
    text.className = 'desk-assist-sign-text'
    const stop = document.createElement('button')
    stop.type = 'button'
    stop.className = 'desk-assist-sign-stop'
    stop.textContent = 'Stop'
    stop.addEventListener('click', stopAssistSign)
    label.append(text, stop)
    root.append(label)
    document.body.append(root)
    pageFrame = { root, text }
  }
  pageFrame.text.textContent = assistSignText(shown)
  pageFrame.root.querySelector('button')?.setAttribute('aria-label', `Stop ${shown.name}`)
}

/**
 * How long a live region that was just added waits before it is given its words: a screen reader may skip a region
 * that arrives already holding text, so it is added empty and filled after.
 */
const SAY_DELAY_MS = 150

/** The live region that says the sign once a run, politely. */
let region: HTMLElement | null = null
let pending: ReturnType<typeof setTimeout> | undefined
function say(text: string): void {
  if (typeof document === 'undefined' || !document.body) return
  clearTimeout(pending)
  pending = undefined
  if (!region || !region.isConnected) {
    if (!text) return
    region = document.createElement('div')
    region.className = 'desk-assist-said'
    region.setAttribute('role', 'status')
    region.setAttribute('aria-live', 'polite')
    document.body.append(region)
    const added = region
    // A stop meanwhile clears this, and says nothing.
    pending = setTimeout(() => {
      pending = undefined
      if (added.isConnected) added.textContent = text
    }, SAY_DELAY_MS)
    return
  }
  region.textContent = text
}
