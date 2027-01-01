/**
 * Whether `element` reads right to left, as laid out now: from its computed `direction`, so a `dir` on it or any
 * ancestor counts, a subtree's as well as the page's, and one changed since it drew. Read as a key or drag begins, so
 * arrows that follow the line (a split's edge, a folding heading) turn with it.
 */
export function readsRightToLeft(element: Element | null | undefined): boolean {
  const view = element?.ownerDocument.defaultView
  return !!element && !!view && view.getComputedStyle(element).direction === 'rtl'
}
