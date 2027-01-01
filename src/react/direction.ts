/**
 * Whether `element` reads right to left, as laid out now: from its computed `direction`, so a `dir` on it or any
 * ancestor counts, a subtree's as well as the page's, and one changed since it drew. Read as a key or drag begins, so
 * arrows that follow the line (a split's edge, a folding heading) turn with it.
 */
export const readsRightToLeft = (element: Element | null | undefined): boolean =>
  element?.ownerDocument.defaultView?.getComputedStyle(element).direction === 'rtl'

/**
 * Which way along the line an arrow key points, read where the key lands (`currentTarget`): Left is the line's start
 * and Right its end, swapped where that element reads right to left. Undefined for any other key. For controls whose
 * items lie along the line, so previous, next, out and in follow the text.
 */
export const lineKey = (event: { readonly key: string; readonly currentTarget: Element }): 'start' | 'end' | undefined =>
  event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    ? (event.key === 'ArrowLeft') !== readsRightToLeft(event.currentTarget) ? 'start' : 'end'
    : undefined
