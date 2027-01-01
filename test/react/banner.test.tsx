// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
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

  it('is a polite status for info and warn, and an alert for bad, as Desk’s toasts and task errors are', () => {
    const { container, rerender } = render(<Banner tone="info">Shown in kilometres</Banner>)
    expect(region(container)?.getAttribute('role')).toBe('status')
    rerender(<Banner tone="warn">Last read at 9:12. Trying again</Banner>)
    expect(region(container)?.getAttribute('role')).toBe('status')
    rerender(<Banner tone="bad">Couldn’t read the sensor</Banner>)
    expect(region(container)?.getAttribute('role')).toBe('alert')
  })

  it('keeps its live region in place as its words change, so the change is read out', () => {
    const { container, rerender } = render(<Banner tone="warn">Last read at 9:12</Banner>)
    const before = region(container)
    rerender(<Banner tone="warn" busy>Last read at 9:12. Trying again</Banner>)
    expect(region(container)).toBe(before)
    expect(screen.getByRole('status').textContent).toBe('Last read at 9:12. Trying again')
    // And as its tone changes: the region is the same element, now an alert.
    rerender(<Banner tone="bad">Couldn’t read the sensor since 9:12</Banner>)
    expect(region(container)).toBe(before)
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t read the sensor since 9:12')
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
  })

  it('colours each tone from the status tokens, not colours of its own', () => {
    const colours = mine.flatMap(rule => [...rule.decls].filter(([name]) => /color|background|border/.test(name)).map(([, value]) => value))
    for (const value of colours) expect(value, value).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i)
    const uses = colours.join(' ')
    for (const token of ['--desk-warn', '--desk-bad']) expect(uses).toContain(token)
  })
})
