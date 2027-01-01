// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { StrictMode } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Banner, Button } from '../../src/react/index.js'
import { inMedia, parse, PARTS, winner } from '../stylesheet.js'

/*
 * A banner stays in the content beside what it qualifies (desk#615): "Last read at 9:12. Trying again" above a list
 * whose data may be old. Its words are a live region that stays in the page, so a change of them is read out; its
 * mark, spinner and action are outside that region, so a change reads the news and not "Try again" each time.
 */

afterEach(cleanup)

const region = (container: HTMLElement) => container.querySelector<HTMLElement>('.desk-banner-message')

describe('Banner', () => {
  it('says its words in a banner of the tone asked for, info unless asked', () => {
    const { container, rerender } = render(<Banner>Readings are from the garage sensor</Banner>)
    const banner = container.querySelector('.desk-banner')
    expect(banner?.getAttribute('data-tone')).toBe('info')
    expect(region(container)?.textContent).toBe('Readings are from the garage sensor')
    rerender(<Banner tone="warn">Last read at 9:12</Banner>)
    expect(container.querySelector('.desk-banner')?.getAttribute('data-tone')).toBe('warn')
  })

  it('is one status for every tone, polite for info and warn and assertive for bad, so a change of tone never changes its role', () => {
    // A role changed in place is a new element to a screen reader (ARIA asks authors not to do it), and the words that
    // come with the change may go unread. aria-live is a property, made to change: the region stays a status.
    const { container, rerender } = render(<Banner tone="info">Shown in kilometres</Banner>)
    const live = () => [region(container)?.getAttribute('role'), region(container)?.getAttribute('aria-live')]
    expect(live()).toEqual(['status', 'polite'])
    rerender(<Banner tone="warn">Last read at 9:12. Trying again</Banner>)
    expect(live()).toEqual(['status', 'polite'])
    rerender(<Banner tone="bad">Couldn’t read the sensor</Banner>)
    expect(live()).toEqual(['status', 'assertive'])
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('keeps its live region in place as its words change, so the change is read out', () => {
    const { container, rerender } = render(<Banner tone="warn">Last read at 9:12</Banner>)
    const before = region(container)
    rerender(<Banner tone="warn" busy>Last read at 9:12. Trying again</Banner>)
    expect(region(container)).toBe(before)
    expect(screen.getByRole('status').textContent).toBe('Last read at 9:12. Trying again')
    // And as its tone changes, and an action comes: the same element, the same status, now assertive.
    rerender(<Banner tone="bad" action={<Button size="small">Try again</Button>}>Couldn’t read the sensor since 9:12</Banner>)
    expect(region(container)).toBe(before)
    expect(screen.getByRole('status').textContent).toBe('Couldn’t read the sensor since 9:12')
  })

  it('reads the words it arrives holding: a moment after it is in the page, it puts them in its live region again', () => {
    // A live region reads its changes, not what it held when it arrived, and a banner usually arrives as its news
    // becomes true ({stale && <Banner …>}): words only there from the start would go unread.
    vi.useFakeTimers()
    try {
      const { container } = render(<Banner tone="bad">Couldn’t read the sensor</Banner>)
      const live = region(container)!
      const arrived = live.firstChild
      act(() => void vi.advanceTimersByTime(1000))
      expect(region(container)).toBe(live)
      expect(live.firstChild).not.toBe(arrived)
      expect(live.textContent).toBe('Couldn’t read the sensor')
    } finally {
      vi.useRealTimers()
    }
  })

  it('puts in the words it holds by then, once, not at once but a moment later, under StrictMode’s doubled effects too', () => {
    vi.useFakeTimers()
    try {
      const { container, rerender } = render(<StrictMode><Banner tone="warn">Last read at 9:12</Banner></StrictMode>)
      rerender(<StrictMode><Banner tone="bad">Couldn’t read the sensor</Banner></StrictMode>)
      const live = region(container)!
      const first = live.firstChild
      // Not before a screen reader has had time to know the region.
      act(() => void vi.advanceTimersByTime(100))
      expect(live.firstChild).toBe(first)
      act(() => void vi.advanceTimersByTime(50))
      const again = live.firstChild
      expect(again).not.toBe(first)
      expect(live.textContent).toBe('Couldn’t read the sensor')
      expect(vi.getTimerCount()).toBe(0)
      rerender(<StrictMode><Banner tone="warn">Last read at 9:20</Banner></StrictMode>)
      act(() => void vi.advanceTimersByTime(1000))
      expect(live.firstChild).toBe(again)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves no timer behind when it goes before its words are put in again', () => {
    vi.useFakeTimers()
    try {
      const { unmount } = render(<Banner>Shown in kilometres</Banner>)
      expect(vi.getTimerCount()).toBe(1)
      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws the same on the server as on its first render, words and all, so it hydrates without a mismatch', async () => {
    const banner = <Banner tone="warn" busy action={<Button size="small">Try again</Button>}>Last read at 9:12. Trying again</Banner>
    const page = document.createElement('div')
    page.innerHTML = renderToString(banner)
    expect(page.querySelector('[role="status"]')?.textContent).toBe('Last read at 9:12. Trying again')
    document.body.append(page)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const errors: unknown[] = []
    const root = hydrateRoot(page, banner, { onRecoverableError: error => void errors.push(error) })
    try {
      await act(async () => {})
      expect(errors).toEqual([])
      expect(logged).not.toHaveBeenCalled()
      expect(page.querySelector('[role="status"]')?.textContent).toBe('Last read at 9:12. Trying again')
    } finally {
      logged.mockRestore()
      act(() => root.unmount())
      page.remove()
    }
  })

  it('holds its mark beside its words, outside the live region, so the mark can sit on the words’ first line', () => {
    const { container } = render(<Banner tone="warn">Last read at 9:12</Banner>)
    const body = container.querySelector('.desk-banner-body')
    expect(body?.contains(container.querySelector('.desk-banner-mark'))).toBe(true)
    expect(body?.contains(region(container))).toBe(true)
    expect(region(container)?.contains(container.querySelector('.desk-banner-mark'))).toBe(false)
  })

  it('marks its tone with a shape as well as a colour: the info icon, or the “!” of a failed task', () => {
    const { container, rerender } = render(<Banner tone="info">Shown in kilometres</Banner>)
    const mark = () => container.querySelector('.desk-banner-mark')
    expect(mark()?.querySelector('svg')).not.toBeNull()
    expect(mark()?.getAttribute('aria-hidden')).toBe('true')
    rerender(<Banner tone="warn">Last read at 9:12</Banner>)
    expect(mark()?.textContent).toBe('!')
    expect(mark()?.getAttribute('aria-hidden')).toBe('true')
    rerender(<Banner tone="bad">Couldn’t read the sensor</Banner>)
    expect(mark()?.textContent).toBe('!')
  })

  it('shows the spinner’s ring while busy, out of the reading, since its words already say what is happening', () => {
    const { container, rerender } = render(<Banner tone="warn">Last read at 9:12</Banner>)
    expect(container.querySelector('.desk-spinner-ring')).toBeNull()
    rerender(<Banner tone="warn" busy>Last read at 9:12. Trying again</Banner>)
    const ring = container.querySelector('.desk-spinner-ring')
    expect(ring?.getAttribute('aria-hidden')).toBe('true')
    expect(region(container)?.contains(ring!)).toBe(false)
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })

  it('holds one action, outside its live region, so a change of words doesn’t read the button again', () => {
    const { container } = render(
      <Banner tone="bad" action={<Button size="small">Try again</Button>}>
        Couldn’t read the sensor
      </Banner>,
    )
    const button = screen.getByRole('button', { name: 'Try again' })
    expect(region(container)?.contains(button)).toBe(false)
    expect(container.querySelector('.desk-banner-action')?.contains(button)).toBe(true)
  })

  it('keeps the class an app gives it', () => {
    const { container } = render(<Banner className="garage-stale">Last read at 9:12</Banner>)
    expect(container.querySelector('.desk-banner')?.classList.contains('garage-stale')).toBe(true)
  })
})

describe('Banner’s stylesheet', () => {
  const RULES = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
  const mine = RULES.filter(rule => rule.selectors.some(selector => selector.includes('.desk-banner')))
  const FORCED = 'forced-colors: active'

  it('has rules', () => {
    expect(mine.length).toBeGreaterThan(0)
  })

  it('is laid out in logical properties, so it mirrors in right to left', () => {
    const PHYSICAL = /^(margin|padding|border|inset)-(left|right)|^(left|right)$|^text-align$|^float$|^(width|height|min-width|max-width|min-height|max-height)$/
    for (const rule of mine) for (const name of rule.decls.keys()) expect(name, `${rule.selectors.join(', ')} { ${name} }`).not.toMatch(PHYSICAL)
  })

  it('keeps its text to the measure', () => {
    render(<Banner>Last read at 9:12</Banner>)
    const message = document.querySelector('.desk-banner-message')!
    expect(winner(RULES, message, 'max-inline-size')?.decls.get('max-inline-size')).toBe('var(--desk-measure)')
  })

  it('breaks a word too long for its line, such as an address, rather than letting it run out of the banner', () => {
    render(<Banner tone="bad">Couldn’t reach https://sensors.example.com/cellar/readings?since=0912</Banner>)
    const message = document.querySelector('.desk-banner-message')!
    // `anywhere`, not `break-word`: it also lets the banner narrow below the word's length as a flex item.
    expect(winner(RULES, message, 'overflow-wrap')?.decls.get('overflow-wrap')).toBe('anywhere')
  })

  it('takes its radius from the window’s, so a look changes it and nothing else', () => {
    render(<Banner>Last read at 9:12</Banner>)
    const banner = document.querySelector('.desk-banner')!
    expect(winner(RULES, banner, 'border-radius')?.decls.get('border-radius')).toContain('var(--desk-radius)')
    const looks = RULES.filter(rule => rule.part === 'looks' && rule.selectors.some(selector => selector.includes('.desk-banner')))
    expect(looks).toEqual([])
  })

  it('keeps its edge and its mark’s shape in a forced palette, where fills are dropped', () => {
    const forced = mine.filter(rule => inMedia(rule, FORCED))
    const edge = (selector: string) => forced.find(rule => rule.selectors.includes(selector))?.decls
    expect(edge('.desk-banner')?.get('border-color')).toBe('CanvasText')
    expect(edge('.desk-banner-mark')?.get('border-color')).toBe('CanvasText')
    // Bad keeps its filled disc, so its mark still differs from warn's ring in shape.
    expect(edge('.desk-banner[data-tone="bad"] .desk-banner-mark')?.get('background')).toBe('CanvasText')
  })

  it('sets its mark on the first line of its words, not in the middle of a long message', () => {
    render(<Banner tone="warn">Last read at 9:12</Banner>)
    const body = document.querySelector('.desk-banner-body')!
    const mark = document.querySelector('.desk-banner-mark')!
    expect(winner(RULES, body, 'align-items')?.decls.get('align-items')).toBe('flex-start')
    // The mark is 1.3 of the words' size and their line 1.4 of it: half the difference down centres it on that line.
    expect(winner(RULES, mark, 'margin-block-start')?.decls.get('margin-block-start')).toBe('calc(var(--desk-text-body) * 0.05)')
    expect(winner(RULES, document.querySelector('.desk-banner')!, 'line-height')?.decls.get('line-height')).toBe('1.4')
  })

  it('puts its action under the words before it squeezes them to a few words a line', () => {
    render(<Banner tone="bad">Couldn’t reach the cellar sensor. Check that it is switched on.</Banner>)
    const body = document.querySelector('.desk-banner-body')!
    // 8em left a phone at 150% on the touch ramp with two words a line beside Try again (HIG.md §2): the words and
    // their mark keep 12em, about twenty characters a line, or the action wraps under them.
    expect(winner(RULES, body, 'flex')?.decls.get('flex')).toMatch(/^1 1 min\(12em, /)
  })

  it('leaves room beside its words for the ring, which never goes to a line of its own', () => {
    render(<Banner tone="warn" busy>Last read at 9:12. Trying again</Banner>)
    const body = document.querySelector('.desk-banner-body')!
    const ring = document.querySelector('.desk-spinner-ring')!
    // Where 12em and the ring don't both fit (a 240px popover, a phone at 150%), the words give up the ring's width.
    const width = winner(RULES, ring, 'width')?.decls.get('width')
    expect(winner(RULES, document.querySelector('.desk-banner')!, 'gap')?.decls.get('gap')).toBe('var(--desk-space-2) var(--desk-space-3)')
    expect(winner(RULES, body, 'flex')?.decls.get('flex')).toBe(`1 1 min(12em, 100% - var(--desk-space-3) - ${width})`)
  })

  it('gives its action a finger’s height under a coarse pointer, so the button’s 44px area neither leaves the banner nor lies over its words', () => {
    const coarse = mine.filter(rule => inMedia(rule, 'pointer: coarse') && rule.selectors.includes('.desk-banner-action'))
    const decls = new Map(coarse.flatMap(rule => [...rule.decls]))
    expect(decls.get('min-block-size')).toBe('44px')
    // Into the banner's padding, not past it: the area ends at the banner's edge and at the gap under the words.
    expect(decls.get('margin-block')).toBe('calc(-1 * var(--desk-space-2))')
    expect(decls.get('align-items')).toBe('center')
  })

  it('colours each tone from the status tokens, not colours of its own', () => {
    const colours = mine.flatMap(rule => [...rule.decls].filter(([name]) => /color|background|border/.test(name)).map(([, value]) => value))
    for (const value of colours) expect(value, value).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i)
    const uses = colours.join(' ')
    for (const token of ['--desk-warn', '--desk-bad']) expect(uses).toContain(token)
  })
})
