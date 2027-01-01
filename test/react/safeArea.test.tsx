// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Desktop, DeskProvider, Sheet } from '../../src/react/index.js'
import { placePopover } from '../../src/react/place.js'
import { beats, PARTS, parse } from '../stylesheet.js'

/*
 * The fullscreen layout on a phone (#608): under viewport-fit=cover the notch, the Dynamic Island and the home bar take
 * the screen's edges, which env(safe-area-inset-*) measures and the --desk-safe-* tokens carry. The stage keeps its
 * windows clear of them and its ground runs under them; a bare window runs to the stage's edges, with no stage padding
 * round it, and keeps its own content clear. Elsewhere nothing changes.
 *
 * jsdom lays nothing out and resolves no env(), so the tokens are set on the root, as a phone's would be, and each side
 * is worked out from the declaration the stylesheet gives it, as the browser would.
 */

const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof SIDES)[number]

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('style')
  document.querySelectorAll('style[data-safe-area]').forEach(style => style.remove())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** What the stylesheet's :root sets a token to, else what is set on the root itself. */
function token(name: string): string {
  const own = document.documentElement.style.getPropertyValue(name)
  if (own) return own
  const rule = rules.filter(rule => !rule.at.length && rule.opened.includes(':root') && rule.decls.has(name)).at(0)
  if (!rule) throw new Error(`No ${name}`)
  return rule.decls.get(name)!
}

/** A length in px: var() and env() resolved (env() to its fallback, as jsdom has none), then the arithmetic done. */
function px(value: string): number {
  let text = value
  for (let i = 0; i < 20 && /var\(|env\(/.test(text); i++) {
    text = text.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (_, name: string) => token(name))
    text = text.replace(/env\([\w-]+,\s*([^()]*)\)/g, (_, fallback: string) => fallback)
  }
  const sum = text.replace(/calc\(/g, '(').replace(/(-?[\d.]+)px/g, '$1')
  if (!/^[\d.\s()+\-*/]+$/.test(sum)) throw new Error(`Not a length: ${value} → ${sum}`)
  return Number(new Function(`return (${sum})`)())
}

/** The side of `property` (padding, margin) the cascade gives `element`, from its longhand or its shorthand. */
function side(element: Element, property: string, at: Side): number {
  const names = [property, `${property}-${at}`]
  const set = rules
    .filter(rule => !rule.at.length)
    .flatMap(rule =>
      [...rule.decls.keys()].flatMap((name, index) =>
        names.includes(name)
          ? rule.selectors.filter(s => !s.includes('::') && element.matches(s)).map(selector => ({ selector, order: rule.order * 100 + index, name, value: rule.decls.get(name)! }))
          : [],
      ),
    )
  const won = set.reduce<(typeof set)[number] | undefined>((best, next) => (!best || beats(next, best) ? next : best), undefined)
  if (!won) return 0
  if (won.name !== property) return px(won.value)
  // Top-level spaces split a shorthand; those inside calc() do not.
  const parts: string[] = []
  let depth = 0
  let part = ''
  for (const ch of won.value) {
    depth += ch === '(' ? 1 : ch === ')' ? -1 : 0
    if (/\s/.test(ch) && depth === 0) {
      if (part) parts.push(part)
      part = ''
    } else part += ch
  }
  if (part) parts.push(part)
  const [top, right = top, bottom = top, left = right] = parts
  return px({ top, right, bottom, left }[at]!)
}

const sides = (element: Element, property: string) => Object.fromEntries(SIDES.map(at => [at, side(element, property, at)]))

/** The safe area a phone reports, set on the root as env() would give it. */
function phone(insets: Record<Side, number>) {
  for (const at of SIDES) document.documentElement.style.setProperty(`--desk-safe-${at}`, `${insets[at]}px`)
}
const PORTRAIT = { top: 47, right: 0, bottom: 34, left: 0 }
const LANDSCAPE = { top: 0, right: 47, bottom: 21, left: 47 }

function mount(layout: 'desktop' | 'fullscreen', key: 'inbox' | 'compose', sheet = false) {
  const desk = createDesk()
  const content = (id: string) => (
    <>
      <p>{id}</p>
      <Sheet open={sheet} onDismiss={() => {}} title="Rename" />
    </>
  )
  render(
    <DeskProvider desk={desk}>
      <Desktop layout={layout} title={id => id} bare={id => id === 'inbox'} renderWindow={content} />
    </DeskProvider>,
  )
  act(() => {
    desk.open(key === 'inbox' ? 'compose' : 'inbox')
    desk.open(key)
  })
  return {
    stage: document.querySelector('.desk-stage')!,
    window: (id: string) => document.querySelector(`[data-desk-window="${id}"]`)!,
  }
}

describe('the safe area (#608)', () => {
  it('is read from env(), and is nothing where there is none', () => {
    for (const at of SIDES) {
      const rule = rules.find(rule => !rule.at.length && rule.opened.includes(':root') && rule.decls.has(`--desk-safe-${at}`))
      expect(rule?.decls.get(`--desk-safe-${at}`)).toBe(`env(safe-area-inset-${at}, 0px)`)
      // In :where(), as every token of the theme's, so an app's own wins.
      expect(rule?.selectors).toEqual([':where(:root)'])
    }
  })

  describe('in the fullscreen layout', () => {
    it('keeps a framed window clear of it, inside the stage\'s padding, upright and on its side', () => {
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'compose')
      expect(sides(stage, 'padding')).toEqual({ top: 12 + 47, right: 12, bottom: 12 + 34, left: 12 })
      expect(sides(window('compose'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
      cleanup()
      phone(LANDSCAPE)
      const turned = mount('fullscreen', 'compose')
      expect(sides(turned.stage, 'padding')).toEqual({ top: 12, right: 12 + 47, bottom: 12 + 21, left: 12 + 47 })
    })

    it('pads nothing round a bare window: it runs to the stage\'s edges and keeps its own content clear', () => {
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'inbox')
      expect(sides(stage, 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
      expect(sides(window('inbox'), 'padding')).toEqual(PORTRAIT)
      cleanup()
      phone(LANDSCAPE)
      const turned = mount('fullscreen', 'inbox')
      expect(sides(turned.stage, 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
      expect(sides(turned.window('inbox'), 'padding')).toEqual(LANDSCAPE)
    })

    it('pads round a framed window again once it is the one shown, over a bare one', () => {
      phone(PORTRAIT)
      const { stage } = mount('fullscreen', 'compose')
      expect(document.querySelector('[data-desk-window="inbox"]')!.hasAttribute('data-hidden')).toBe(true)
      expect(sides(stage, 'padding').top).toBe(12 + 47)
    })

    it('still leaves the app\'s room at the bottom under a bare window', () => {
      phone(PORTRAIT)
      document.documentElement.style.setProperty('--desk-inset-bottom', '50px')
      const { stage, window } = mount('fullscreen', 'inbox')
      expect(sides(stage, 'padding').bottom).toBe(50)
      expect(sides(window('inbox'), 'padding').bottom).toBe(34)
    })

    it('keeps a sheet over a bare window clear of it, its scrim to the edges', () => {
      // The scrim is placed from the window's own edges, not inside its padding, so it keeps clear itself.
      phone(PORTRAIT)
      mount('fullscreen', 'inbox', true)
      const scrim = document.querySelector('[data-desk-window="inbox"] > .desk-sheet-scrim')!
      expect(sides(scrim, 'padding')).toEqual({ top: 16 + 47, right: 16, bottom: 16 + 34, left: 16 })
      cleanup()
      phone({ top: 0, right: 0, bottom: 0, left: 0 })
      mount('fullscreen', 'inbox', true)
      const none = document.querySelector('[data-desk-window="inbox"] > .desk-sheet-scrim')!
      expect(sides(none, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
    })

    it('pads round the stage again once a bare window is minimized', () => {
      phone(PORTRAIT)
      const desk = createDesk()
      render(
        <DeskProvider desk={desk}>
          <Desktop layout="fullscreen" title={id => id} bare={() => true} renderWindow={id => <p>{id}</p>} />
        </DeskProvider>,
      )
      act(() => desk.open('inbox'))
      const stage = document.querySelector('.desk-stage')!
      expect(sides(stage, 'padding').top).toBe(0)
      act(() => desk.minimize('inbox'))
      expect(document.querySelector('[data-desk-window="inbox"]')!.hasAttribute('data-hidden')).toBe(true)
      expect(sides(stage, 'padding')).toEqual({ top: 12 + 47, right: 12, bottom: 12 + 34, left: 12 })
    })

    describe('what floats over a bare window, drawn in the body', () => {
      // Placed from the window's box, which now runs to the screen's edges: it keeps inside the window's padding, the
      // safe area, as the window's own content does. jsdom lays nothing out, so the boxes are given and the padding the
      // stylesheet works out (above) is set as a phone's would be.
      const rect = (left: number, top: number, width: number, height: number) =>
        ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
      function iPhone(boxes: (element: HTMLElement) => DOMRect | undefined) {
        vi.stubGlobal('innerWidth', 390)
        vi.stubGlobal('innerHeight', 844)
        const style = document.createElement('style')
        style.dataset.safeArea = ''
        style.textContent = `.desk-window[data-bare] { padding: ${PORTRAIT.top}px ${PORTRAIT.right}px ${PORTRAIT.bottom}px ${PORTRAIT.left}px; }`
        document.head.append(style)
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          return boxes(this) ?? (this.hasAttribute('data-desk-window') ? rect(0, 0, 390, 844) : rect(0, 0, 0, 0))
        })
      }

      it('keeps an action sheet at the window\'s foot above the home bar', () => {
        iPhone(element => (element.classList.contains('desk-action-sheet') ? rect(0, 0, 240, 100) : undefined))
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true}
              renderWindow={() => <ActionSheet open onDismiss={() => {}} actions={[{ label: 'Archive', onSelect: () => {} }]} />} />
          </DeskProvider>,
        )
        const sheet = document.querySelector<HTMLElement>('.desk-action-sheet')!
        expect(sheet.style.top).toBe(`${844 - 34 - 8 - 100}px`)
        expect(sheet.style.left).toBe('8px')
      })

      it('keeps a list opened above a control clear of the notch, and one below clear of the home bar', () => {
        let y = 0
        iPhone(element => (element.hasAttribute('data-sort') ? rect(16, y, 80, 24) : element.hasAttribute('data-list') ? rect(0, 0, 200, 600) : undefined))
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true} renderWindow={() => <button type="button" data-sort>Sort</button>} />
          </DeskProvider>,
        )
        const control = document.querySelector<HTMLElement>('[data-sort]')!
        const list = document.createElement('div')
        list.dataset.list = ''
        document.body.append(list)
        // Low on the screen: too tall for either side, it goes above, held to the room there.
        y = 600
        placePopover(control, list, 'below', 'start')
        expect(list.dataset.side).toBe('above')
        expect(list.style.top).toBe(`${47 + 8}px`)
        // High on the screen: below, and its room ends above the home bar.
        y = 100
        placePopover(control, list, 'below', 'start')
        expect(list.dataset.side).toBe('below')
        expect(parseFloat(list.style.top) + parseFloat(list.style.maxHeight)).toBe(844 - 34 - 8)
        list.remove()
      })
    })

    it('is as it was with no safe area, as on a desktop', () => {
      phone({ top: 0, right: 0, bottom: 0, left: 0 })
      const { stage, window } = mount('fullscreen', 'compose')
      expect(sides(stage, 'padding')).toEqual({ top: 12, right: 12, bottom: 12, left: 12 })
      expect(sides(window('compose'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
    })
  })

  it('keeps toasts clear of the home bar and, on its side, the notch, and where they were without it', () => {
    const toasts = document.createElement('div')
    toasts.className = 'desk-toasts'
    document.body.append(toasts)
    const at = (name: 'right' | 'bottom') => {
      const rule = rules.filter(rule => !rule.at.length && rule.decls.has(name) && rule.selectors.some(s => toasts.matches(s))).at(-1)
      return px(rule!.decls.get(name)!)
    }
    phone({ top: 0, right: 0, bottom: 0, left: 0 })
    expect([at('right'), at('bottom')]).toEqual([16, 16])
    phone(LANDSCAPE)
    expect([at('right'), at('bottom')]).toEqual([16 + 47, 16 + 21])
    toasts.remove()
  })

  describe('in the desktop layout', () => {
    // A phone's insets are no desktop's; were an app to force the layout on one, the stage is as it always was.
    for (const key of ['compose', 'inbox'] as const) {
      it(`is unchanged, the safe area or not, with ${key === 'inbox' ? 'a bare' : 'a framed'} window in front`, () => {
        phone(PORTRAIT)
        const { stage, window } = mount('desktop', key)
        expect(sides(stage, 'padding')).toEqual({ top: 12, right: 12, bottom: 12, left: 12 })
        expect(sides(window('inbox'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
        expect(sides(window('compose'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
      })
    }
  })
})
