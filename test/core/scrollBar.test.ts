// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appliedTheme, SCROLL_BAR_TOKEN, scrollBarWidth, showScrollBar } from '../../src/core/index.js'

/*
 * How much room a scroll bar takes (desk#497). jsdom lays nothing out, so the probe's widths are given: a box 100 px
 * across whose content is `100 - bar` across. Each test measures its own class, as the width is kept per class.
 */

const bar = (width: number) => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100 - width)
}

const ratio = (value: number) => Object.defineProperty(window, 'devicePixelRatio', { value, configurable: true })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ratio(1)
  document.documentElement.style.removeProperty(SCROLL_BAR_TOKEN)
})

describe('scrollBarWidth', () => {
  it('is a bar’s room where it takes some, as Windows’ and GNOME’s with overlay scrolling off do', () => {
    bar(15)
    expect(scrollBarWidth('classic')).toBe(15)
  })

  it('is 0 where bars are drawn over the content, as a Mac’s are', () => {
    bar(0)
    expect(scrollBarWidth('overlay')).toBe(0)
  })

  it('measures in a box with the class asked for, scrolling, out of sight, and leaves nothing behind', () => {
    let seen: HTMLElement | null = null
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      seen = this
      return 100
    })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    scrollBarWidth('desk-sidebar')
    expect(seen!.className).toBe('desk-sidebar')
    expect(seen!.style.overflow).toBe('scroll')
    expect(seen!.style.visibility).toBe('hidden')
    expect(seen!.getAttribute('aria-hidden')).toBe('true')
    expect(document.body.children).toHaveLength(0)
  })

  it('measures once per class, and again at another zoom', () => {
    bar(15)
    const probes = vi.spyOn(document, 'createElement')
    expect(scrollBarWidth('cached')).toBe(15)
    bar(9)
    expect(scrollBarWidth('cached')).toBe(15)
    expect(probes).toHaveBeenCalledTimes(1)
    expect(scrollBarWidth('cached also')).toBe(9)
    ratio(2)
    expect(scrollBarWidth('cached')).toBe(9)
    expect(probes).toHaveBeenCalledTimes(3)
  })

  it('keeps no 0 measured while the page is hidden, and measures again once it shows', () => {
    // A box in a page that is `display: none` is not laid out: no width at all, its bar's included.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(0)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0)
    expect(scrollBarWidth('hidden first')).toBe(0)
    bar(15)
    expect(scrollBarWidth('hidden first')).toBe(15)
  })

  it('is 0 with no page to measure in', () => {
    vi.stubGlobal('document', undefined)
    expect(scrollBarWidth('no page')).toBe(0)
  })
})

describe('showScrollBar', () => {
  it('holds the width on the root as --desk-scroll-bar, and takes it off when stopped', () => {
    bar(15)
    ratio(1.25)
    const stop = showScrollBar()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('15px')
    stop()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('')
  })

  it('measures again when the zoom changes', () => {
    const queries: { media: string; changed?: () => void }[] = []
    vi.stubGlobal('matchMedia', (media: string) => {
      const query: { media: string; changed?: () => void } = { media }
      queries.push(query)
      return { addEventListener: (_: string, listener: () => void) => (query.changed = listener), removeEventListener: () => {} }
    })
    bar(15)
    ratio(1.5)
    const stop = showScrollBar()
    expect(queries.at(-1)!.media).toBe('(resolution: 1.5dppx)')
    bar(26)
    ratio(0.5)
    queries.at(-1)!.changed!()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('26px')
    expect(queries.at(-1)!.media).toBe('(resolution: 0.5dppx)')
    stop()
  })

  it('asks nothing again for a change said at the same zoom', () => {
    const listeners = new Set<() => void>()
    let asked = 0
    vi.stubGlobal('matchMedia', () => {
      asked++
      return { addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener) }
    })
    const stop = showScrollBar()
    // As a page's media query mock says every change to every listener: re-arming here would never end.
    for (const listener of listeners) listener()
    expect(asked).toBe(1)
    stop()
    expect(listeners.size).toBe(0)
  })

  it('stays while another still keeps it', () => {
    bar(15)
    ratio(1.3)
    const first = showScrollBar()
    const second = showScrollBar()
    first()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('15px')
    second()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('')
  })

  it('stopped twice, counts once: it stays while another still keeps it', () => {
    bar(15)
    ratio(1.4)
    const first = showScrollBar()
    const second = showScrollBar()
    first()
    first()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('15px')
    second()
    expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('')
  })

  it('measures once for all who keep it when the zoom changes', () => {
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', () => ({ addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener) }))
    bar(15)
    ratio(1.6)
    const first = showScrollBar()
    const second = showScrollBar()
    const probes = vi.spyOn(document, 'createElement')
    ratio(0.6)
    for (const listener of [...listeners]) listener()
    expect(probes).toHaveBeenCalledTimes(1)
    first()
    second()
  })

  it('before the body, waits for it, and once stopped first, sets nothing when it comes', () => {
    bar(15)
    ratio(1.9)
    const body = document.body
    body.remove()
    try {
      const stop = showScrollBar()
      expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('')
      stop()
      document.documentElement.append(body)
      document.dispatchEvent(new Event('DOMContentLoaded'))
      expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('')
      body.remove()
      const kept = showScrollBar()
      document.documentElement.append(body)
      document.dispatchEvent(new Event('DOMContentLoaded'))
      expect(document.documentElement.style.getPropertyValue(SCROLL_BAR_TOKEN)).toBe('15px')
      kept()
    } finally {
      if (!body.isConnected) document.documentElement.append(body)
    }
  })

  it('is this page’s own: a theme passed on leaves it out', () => {
    bar(15)
    ratio(1.75)
    const stop = showScrollBar()
    expect(appliedTheme().tokens).not.toHaveProperty(SCROLL_BAR_TOKEN)
    stop()
  })
})
