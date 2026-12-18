import { afterEach, beforeEach, vi } from 'vitest'

/**
 * jsdom lays nothing out, so every element has no size and would count as hidden. While a test runs, every element
 * is 100 × 20 instead, but one marked `data-zero`, which has no size.
 */
export function laidOut(): void {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const size = this.hasAttribute('data-zero') ? 0 : 1
      return { x: 0, y: 0, top: 0, left: 0, right: 100 * size, bottom: 20 * size, width: 100 * size, height: 20 * size, toJSON: () => ({}) } as DOMRect
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
}
