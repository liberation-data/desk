// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { appliedTheme, applyTheme } from '../../src/core/index.js'
import { Button, Pane, PaneHeader } from '../../src/react/index.js'
import { PARTS, inMedia, parse, winner } from '../stylesheet.js'

/*
 * The touch type ramp and the large title (#609). A phone reads body at about 17px and titles its screen at about
 * 34px, where Desk's ramp is 14 and 30. An app asks for the larger ramp with `data-type-ramp="touch"` on the root or on
 * any element; nothing turns it on by itself, so a page that doesn't ask is drawn as before. `PaneHeader` `large`
 * draws the title as a phone's large title. Without it the header is as before.
 *
 * jsdom lays nothing out, so each token is worked out from the declaration the stylesheet gives it, as the browser
 * would: var() resolved where the token is declared, then the arithmetic done.
 */

const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const plain = rules.filter(rule => !rule.at.length)
const STEPS = ['caption', 'small', 'body', 'lead', 'title', 'display', 'hero'] as const
/** Main's ramp, in px at text size 100%: HIG.md §2. */
const DESK = { caption: 12, small: 13, body: 14, lead: 16, title: 18, display: 24, hero: 30 }
/** The touch ramp. */
const TOUCH = { caption: 13, small: 15, body: 17, lead: 20, title: 22, display: 28, hero: 34 }

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-type-ramp')
})

/** Where a custom property is declared for `at`, and as what: its own style, else the rule that wins on the nearest ancestor. */
function declared(name: string, at: Element): { value: string; where: Element } {
  for (let here: Element | null = at; here; here = here.parentElement) {
    const own = (here as HTMLElement).style?.getPropertyValue(name)
    if (own) return { value: own, where: here }
    const rule = winner(plain, here, name)
    if (rule) return { value: rule.decls.get(name)!, where: here }
  }
  throw new Error(`No ${name}`)
}

/** A length in px at `at`. A custom property's own var()s resolve where it is declared, as the browser computes them there. */
function px(value: string, at: Element = document.documentElement): number {
  let text = value
  for (let i = 0; i < 20 && /var\(/.test(text); i++) {
    text = text.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (_, name: string) => {
      const { value: inner, where } = declared(name, at)
      return /var\(/.test(inner) ? String(px(inner, where)) + 'px' : inner
    })
  }
  const sum = text.replace(/calc\(/g, '(').replace(/\bmax\(/g, 'M(').replace(/(-?[\d.]+)px/g, '$1')
  if (!/^[\d.\s()+\-*/,M]+$/.test(sum)) throw new Error(`Not a length: ${value} → ${sum}`)
  return Number(new Function('M', `return (${sum})`)(Math.max))
}

const step = (name: (typeof STEPS)[number], at: Element = document.documentElement) => px(`var(--desk-text-${name})`, at)
const ramp = (at?: Element) => Object.fromEntries(STEPS.map(name => [name, step(name, at)]))
const times = (sizes: Record<string, number>, by: number) => Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, v * by]))
const scale = (by: number) => document.documentElement.style.setProperty('--desk-text-scale', String(by))

/** The value of `name` the cascade gives `element`, outside any at-rule, as written. */
const value = (element: Element, name: string) => winner(plain, element, name)?.decls.get(name)

describe('the touch type ramp', () => {
  it('is off unless asked for: the sizes are main’s, exactly', () => {
    expect(ramp()).toEqual(DESK)
    scale(1.25)
    expect(ramp()).toEqual(times(DESK, 1.25))
  })

  it('on the root, is a phone’s ramp: body 17, a large title 34, each step between', () => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    expect(ramp()).toEqual(TOUCH)
  })

  it('is still multiplied by the text size the person chose', () => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(1.25)
    expect(ramp()).toEqual(times(TOUCH, 1.25))
  })

  it('on one element, is that element’s alone', () => {
    const { container } = render(
      <div>
        <div data-type-ramp="touch"><p id="inside">In</p></div>
        <p id="outside">Out</p>
      </div>,
    )
    scale(1.25)
    expect(ramp(container.querySelector('#inside')!)).toEqual(times(TOUCH, 1.25))
    expect(ramp(container.querySelector('#outside')!)).toEqual(times(DESK, 1.25))
  })

  it('any other value is main’s ramp', () => {
    document.documentElement.setAttribute('data-type-ramp', 'desk')
    expect(ramp()).toEqual(DESK)
  })

  /*
   * What holds text at a fixed height is multiplied by the text size alone, not by the ramp's larger steps. Each still
   * holds its text's line (1.2 × its size, a system font's normal line) under the touch ramp, at the largest text size.
   */
  it.each([
    ['desk-menubar', 'body'],
    ['desk-menubar-title', 'body'],
    ['desk-menubar-badge', 'caption'],
    ['desk-dock-badge', 'caption'],
    ['desk-task-mark', 'small'],
    ['desk-menubar-yield', 'body'],
    ['desk-infotip', 'caption'],
  ] as const)('.%s still holds its %s text', (className, text) => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(1.5)
    const { container } = render(<div className={className}>3</div>)
    const element = container.firstElementChild!
    const height = value(element, 'height')
    expect(height).toBeDefined()
    expect(px(height!, element)).toBeGreaterThanOrEqual(step(text, element) * 1.2)
  })

  it('.desk-icon-badge’s fixed line still holds its caption', () => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(1.5)
    const { container } = render(<div className="desk-icon-badge">3</div>)
    const element = container.firstElementChild!
    expect(px(value(element, 'line-height')!, element)).toBeGreaterThanOrEqual(step('caption', element) * 1.2)
  })
})

/*
 * A hosted app with no ramp of its own, under a host at text size 125%, is drawn as on main. Main's host sent each step
 * as its browser computes it (calc(14px * 1.25)) and the app wore it on its root; now only the size goes, and the app
 * works out the same steps from it.
 */
describe('a theme passed on, with no ramp asked for (#609)', () => {
  it('gives a hosted app the same sizes as before', () => {
    const root = document.documentElement
    try {
      scale(1.25)
      const host = ramp()
      const passed = appliedTheme()
      root.removeAttribute('style')
      // Before: main's appliedTheme sent the host's steps, worn on the hosted app's root with the size.
      scale(1.25)
      for (const name of STEPS) root.style.setProperty(`--desk-text-${name}`, `calc(${DESK[name]}px * 1.25)`)
      const before = ramp()
      root.removeAttribute('style')
      // After: only the size goes.
      applyTheme(passed)
      const after = ramp()
      expect(host).toEqual(times(DESK, 1.25))
      expect(before).toEqual(host)
      expect(after).toEqual(before)
      expect(after.body).toBe(17.5)
      // A host on an older Desk still sends the steps: the same again.
      applyTheme({ ...passed, tokens: { ...passed.tokens, ...Object.fromEntries(STEPS.map(name => [`--desk-text-${name}`, `calc(${DESK[name]}px * 1.25)`])) } })
      expect(ramp()).toEqual(before)
    } finally {
      applyTheme({ mode: 'light', look: 'mac', tokens: {} })
      root.removeAttribute('data-theme')
      root.removeAttribute('data-look')
    }
  })
})

describe('PaneHeader large', () => {
  it('is off by default, and the header is as before', () => {
    const before = '<div class="desk-pane-title"><h2 class="desk-pane-title-text">Inbox</h2><div class="desk-pane-title-actions"><button type="button" class="desk-button">Refresh</button></div></div>'
    const { container, rerender } = render(<PaneHeader title="Inbox" actions={<button type="button" className="desk-button">Refresh</button>} />)
    expect(container.innerHTML).toBe(before)
    rerender(<PaneHeader title="Inbox" large={false} actions={<button type="button" className="desk-button">Refresh</button>} />)
    expect(container.innerHTML).toBe(before)
    const text = container.querySelector('.desk-pane-title-text')!
    expect(value(text, 'font-size')).toBe('var(--desk-text-title)')
    expect(value(container.firstElementChild!, 'background')).toBe('var(--desk-band)')
  })

  it('draws the title as a phone’s large title: the largest step, bold, still the pane’s heading', () => {
    const { container } = render(<PaneHeader large title="Inbox" beside={<Button>Add</Button>} actions={<Button>Refresh</Button>} />)
    const header = container.firstElementChild!
    const text = header.querySelector('h2.desk-pane-title-text')!
    expect(header.hasAttribute('data-large')).toBe(true)
    expect(text.textContent).toBe('Inbox')
    expect(header.querySelector('.desk-pane-title-beside')?.textContent).toBe('Add')
    expect(header.querySelector('.desk-pane-title-actions')?.textContent).toBe('Refresh')
    expect(value(text, 'font-size')).toBe('var(--desk-text-hero)')
    expect(value(text, 'font-weight')).toBe('700')
    expect(px(value(text, 'font-size')!, text)).toBe(30)
  })

  it('is 34 under the touch ramp, times the text size', () => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    const { container } = render(<PaneHeader large title="Inbox" />)
    const text = container.querySelector('.desk-pane-title-text')!
    expect(px(value(text, 'font-size')!, text)).toBe(34)
    scale(1.25)
    expect(px(value(text, 'font-size')!, text)).toBe(42.5)
  })

  it('stands in the content: no band and no rule under it, the window’s clear edge either side', () => {
    const { container } = render(<PaneHeader large title="Inbox" />)
    const header = container.firstElementChild!
    expect(value(header, 'background')).toBe('none')
    expect(value(header, 'border-bottom')).toBe('0')
    expect(value(header, 'padding')).toBe('var(--desk-space-3) var(--desk-space-4) var(--desk-space-2)')
  })

  it('over a recessed pane, stands on the recess as the list under it does; over a plain one, on the pane’s ground', () => {
    const { container, rerender } = render(<Pane recessed header={<PaneHeader large title="Inbox" />}>list</Pane>)
    expect(value(container.querySelector('.desk-pane-title')!, 'background')).toBe('var(--desk-recess)')
    rerender(<Pane header={<PaneHeader large title="Inbox" />}>list</Pane>)
    expect(value(container.querySelector('.desk-pane-title')!, 'background')).toBe('none')
  })
})

/*
 * Control heights under the touch ramp (#629). At body 17 times 150% a button's words filled the desk's 28px and
 * grew it to their own line, with no room above or below. Under the touch ramp the two control heights are a phone's,
 * 44 and 34 (iOS's and Material's 44–48 for a regular control at body 16–17), times the text size, so a control keeps
 * its room round its words at every size. Without the ramp they are the desk's 28 and 22, whatever the size: a control
 * there grows past them only when its words need it.
 */
describe('control heights under the touch ramp (#629)', () => {
  const height = (at?: Element) => px('var(--desk-control-height)', at)
  const small = (at?: Element) => px('var(--desk-control-height-small)', at)
  const SCALES = [0.9, 1, 1.1, 1.25, 1.5]

  it('without it, are the desk’s 28 and 22 at every text size', () => {
    for (const by of SCALES) {
      scale(by)
      expect([height(), small()]).toEqual([28, 22])
    }
  })

  it.each(SCALES)('with it, are 44 and 34 times the text size (%s)', by => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(by)
    expect(height()).toBeCloseTo(44 * by, 6)
    expect(small()).toBeCloseTo(34 * by, 6)
  })

  it('on one element, are that element’s alone', () => {
    const { container } = render(
      <div>
        <div data-type-ramp="touch"><p id="inside">In</p></div>
        <p id="outside">Out</p>
      </div>,
    )
    scale(1.5)
    expect(height(container.querySelector('#inside')!)).toBe(66)
    expect(small(container.querySelector('#inside')!)).toBe(51)
    expect(height(container.querySelector('#outside')!)).toBe(28)
    expect(small(container.querySelector('#outside')!)).toBe(22)
  })

  it('any other value keeps the desk’s', () => {
    document.documentElement.setAttribute('data-type-ramp', 'desk')
    scale(1.5)
    expect([height(), small()]).toEqual([28, 22])
  })

  /* Every control drawn at the desk's heights takes the ramp's: each is as tall as its token, with the ramp and without. */
  it.each([
    ['a button', '<button class="desk-button" data-probe>Save</button>', 44],
    ['an icon-only button, square', '<button class="desk-button" data-probe data-icon-only>+</button>', 44],
    ['a small button', '<button class="desk-button" data-probe data-size="small">Save</button>', 34],
    ['a text field', '<input class="desk-input" data-probe>', 44],
    ['a pop-up button', '<button class="desk-popup-button" data-probe>One</button>', 44],
    ['a small pop-up button', '<button class="desk-popup-button" data-probe data-size="small">One</button>', 34],
    ['a segment', '<div class="desk-segmented"><button class="desk-segment" data-probe>All</button></div>', 44],
    ['a small segment', '<div class="desk-segmented" data-size="small"><button class="desk-segment" data-probe>All</button></div>', 34],
    ['a token field', '<div class="desk-token-field" data-probe></div>', 44],
    ['a token field’s input', '<div class="desk-token-field"><input class="desk-token-input" data-probe></div>', 34],
    ['a chip', '<span class="desk-chip" data-probe>Alex</span>', 34],
    ['a disclosure', '<button class="desk-disclosure-toggle" data-probe>More</button>', 34],
    ['a composer field', '<textarea class="desk-composer-field" data-probe></textarea>', 44],
  ] as const)('%s', (_, html, touch) => {
    const { container } = render(<div dangerouslySetInnerHTML={{ __html: html }} />)
    const control = container.querySelector('[data-probe]')!
    const drawn = () => px(value(control, 'min-height')!, control)
    const desk = touch === 44 ? 28 : 22
    scale(1.5)
    expect(drawn()).toBe(desk)
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    expect(drawn()).toBe(touch * 1.5)
    if (control.hasAttribute('data-icon-only')) expect(px(value(control, 'width')!, control)).toBe(touch * 1.5)
  })

  /*
   * A one-line composer field's height as drawn, worked out as the browser lays it out and Composer's auto-grow then
   * sets it (src/react/conversation.tsx): content-box, its height set to scrollHeight, padding and all, so the padding
   * counts twice, as on main; border-box, its height scrollHeight and its 1px border each side.
   */
  function oneLine(field: Element): number {
    const line = px(value(field, 'line-height')!, field)
    const paddingBlock = value(field, 'padding-block')
    const padding = paddingBlock ? px(paddingBlock, field) : px(value(field, 'padding')!.split(' ')[0]!, field)
    const min = px(value(field, 'min-height')!, field)
    if (value(field, 'box-sizing') === 'border-box') return Math.max(line, min - 2 * padding - 2) + 2 * padding + 2
    const scrollHeight = Math.max(line, min) + 2 * padding
    return scrollHeight + 2 * padding + 2
  }

  /* Without the ramp the composer field is main's: content-box, 8px round its line, and 62px tall on one line (64 at 150%). */
  it('without it, a composer field is as on main', () => {
    const { container } = render(<textarea className="desk-composer-field" />)
    const field = container.firstElementChild!
    const MAIN = { 0.9: 62, 1: 62, 1.1: 62, 1.25: 62, 1.5: 64 }
    for (const ramp of [undefined, 'desk']) {
      if (ramp) document.documentElement.setAttribute('data-type-ramp', ramp)
      expect(value(field, 'box-sizing')).toBeUndefined()
      expect(value(field, 'padding-block')).toBeUndefined()
      expect(value(field, 'padding')).toBe('var(--desk-space-2) var(--desk-space-3)')
      expect(value(field, 'min-height')).toBe('var(--desk-control-height)')
      for (const by of SCALES) {
        scale(by)
        expect(oneLine(field)).toBeCloseTo(MAIN[by as keyof typeof MAIN], 6)
      }
    }
  })

  /*
   * The composer field is a textarea, which centres nothing and is content-box unless told: under the ramp its
   * min-height must be the whole box's, and its padding must stand one line in the middle of it, as tall as Send beside
   * it. On the root or on an ancestor.
   */
  it.each(SCALES)('a one-line composer field is the control height, its line in the middle (%s)', by => {
    for (const on of ['root', 'ancestor']) {
      const { container, unmount } = render(
        <div {...(on === 'ancestor' ? { 'data-type-ramp': 'touch' } : {})}><textarea className="desk-composer-field" /></div>,
      )
      if (on === 'root') document.documentElement.setAttribute('data-type-ramp', 'touch')
      const field = container.querySelector('textarea')!
      scale(by)
      expect(value(field, 'box-sizing')).toBe('border-box')
      const line = px(value(field, 'line-height')!, field)
      expect(2 * px(value(field, 'padding-block')!, field) + line + 2).toBeCloseTo(44 * by, 6)
      expect(oneLine(field)).toBeCloseTo(44 * by, 6)
      unmount()
      document.documentElement.removeAttribute('data-type-ramp')
    }
  })

  /* A toolbar and a pane's title band are as tall as a control and their padding, so a row of controls stays even in them. */
  it.each(['desk-toolbar', 'desk-pane-title'])('.%s holds a control and its padding', className => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(1.5)
    const { container } = render(<div className={className} />)
    const bar = container.firstElementChild!
    expect(px(value(bar, 'min-height')!, bar)).toBe(66 + 8 * 2 + 1)
  })

  /*
   * Under a finger a control drawn at the small height is at least 44 tall (HIG.md §9), but never less than the ramp's
   * small height: at 150% that is 51, and a fixed 44 would cap it there, below the chip and the words it holds.
   */
  it.each([
    ['a token', '<div class="desk-token-field"><span class="desk-chip desk-token" data-probe>Alex</span></div>'],
    ['a token field’s input', '<div class="desk-token-field"><input class="desk-token-input" data-probe></div>'],
    ['a token being edited', '<div class="desk-token-field"><input class="desk-token-edit" data-probe></div>'],
    ['the assistant sign’s Stop', '<button class="desk-assist-sign-stop" data-probe>Stop</button>'],
  ] as const)('under a finger, %s is 44 tall or the small height, whichever is more', (_, html) => {
    const coarse = [...plain, ...rules.filter(rule => rule.at.length === 1 && inMedia(rule, 'pointer: coarse'))]
    const { container } = render(<div dangerouslySetInnerHTML={{ __html: html }} />)
    const control = container.querySelector('[data-probe]')!
    const drawn = () => px(winner(coarse, control, 'min-height')!.decls.get('min-height')!, control)
    for (const by of SCALES) {
      scale(by)
      document.documentElement.removeAttribute('data-type-ramp')
      expect(drawn()).toBe(44)
      document.documentElement.setAttribute('data-type-ramp', 'touch')
      expect(drawn()).toBeCloseTo(Math.max(44, 34 * by), 6)
    }
  })

  /* The ramp's body still fits the taller control with room to spare: 1.2 × 17 is 20.4, in 44; at 150%, 30.6 in 66. */
  it.each(SCALES)('still holds the ramp’s body line with room round it (%s)', by => {
    document.documentElement.setAttribute('data-type-ramp', 'touch')
    scale(by)
    expect(height() - step('body') * 1.2).toBeGreaterThanOrEqual(20 * by)
    expect(small() - step('small') * 1.2).toBeGreaterThanOrEqual(14 * by)
  })
})
