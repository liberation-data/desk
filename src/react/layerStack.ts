import { WINDOW_ATTRIBUTE } from '../core/commands.js'

/*
 * The shared stack of open overlays, so Escape dismisses the topmost one rather than all of them. No React here, so the
 * `references` entry puts its list on the same stack in a page that has none; the hooks are in layers.ts.
 * A base layer under all of these (HostOverview) is no layer here: it hears Escape as it bubbles, and only if not
 * defaultPrevented, so every layer above it, opened before it or after, takes the key first.
 */

const layers: string[] = []
const isTopLayer = (id: string) => layers.at(-1) === id

/** Whether another layer was opened above this one and is open still: a click there is that layer's, not outside this. */
export const hasLayerAbove = (id: string) => layers.includes(id) && !isTopLayer(id)

/*
 * Something carried is above every layer: Escape calls the drag off, and only the next one folds a layer. The
 * drag listens on the document, after this capture-phase listener, so while one is under way (its preview is
 * drawn) the key is left to it.
 */
const dragging = () => document.querySelector('.desk-drag-preview') !== null

/**
 * Puts an overlay on the stack until what this returns is called, so Escape reaches only the topmost one. Given
 * `within`, the window it blocks (a window's sheet), Escape pressed in another window is left to that window.
 */
export function openLayer(id: string, onEscape: () => void, within: () => Element | null | undefined = () => null): () => void {
  layers.push(id)
  const onKeyDown = (event: KeyboardEvent) => {
    // An input method's Escape drops what is being composed. Safari says so by its keyCode alone.
    if (event.isComposing || event.keyCode === 229) return
    const at = within() && (event.target as Element).closest?.(`[${WINDOW_ATTRIBUTE}]`)
    if (event.key !== 'Escape' || !isTopLayer(id) || dragging() || (at && at !== within())) return
    event.preventDefault()
    event.stopPropagation()
    onEscape()
  }
  document.addEventListener('keydown', onKeyDown, true)
  return () => {
    const at = layers.lastIndexOf(id)
    if (at >= 0) layers.splice(at, 1)
    document.removeEventListener('keydown', onKeyDown, true)
  }
}
