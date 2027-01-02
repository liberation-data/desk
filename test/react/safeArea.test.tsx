// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Desktop, DeskProvider, Dock, dockItem, Sheet } from '../../src/react/index.js'
import { placePopover } from '../../src/react/place.js'
import { beats, inMedia, PARTS, parse, winner } from '../stylesheet.js'

/*
 * The fullscreen layout on a phone (#608): under viewport-fit=cover the notch, the Dynamic Island and the home bar take
 * the screen's edges, which env(safe-area-inset-*) measures and the --desk-safe-* tokens carry. The stage keeps its
 * windows clear of them and its ground runs under them; a bare window stands in the safe area with no other padding
 * round it, the stage painting the bands in its surface, so its box is the safe rect and what is placed in it keeps
 * clear. Elsewhere nothing changes.
 *
 * jsdom lays nothing out and resolves no env(), so the tokens are set on the root, as a phone's would be, and each side
 * is worked out from the declaration the stylesheet gives it, as the browser would.
 */

const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const plain = rules.filter(rule => !rule.at.length)
const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof SIDES)[number]

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('style')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/**
 * What a custom property is at `element`: set on it or the nearest ancestor that sets it (its own style, else the rule
 * that wins there), as inheritance gives it. The root's own style is a phone's, set by phone() below.
 */
function token(name: string, at: Element = document.documentElement): string {
  for (let here: Element | null = at; here; here = here.parentElement) {
    const own = (here as HTMLElement).style?.getPropertyValue(name)
    if (own) return own
    const rule = winner(plain, here, name)
    if (rule) return rule.decls.get(name)!
  }
  throw new Error(`No ${name}`)
}

/** A length in px at `at`: var() and env() resolved (env() to its fallback, as jsdom has none), then the arithmetic done. */
function px(value: string, at: Element = document.documentElement): number {
  let text = value
  for (let i = 0; i < 20 && /var\(|env\(/.test(text); i++) {
    text = text.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (_, name: string) => token(name, at))
    text = text.replace(/env\([\w-]+,\s*([^()]*)\)/g, (_, fallback: string) => fallback)
  }
  const sum = text.replace(/calc\(/g, '(').replace(/(-?[\d.]+)px/g, '$1').replace(/max\(/g, 'Math.max(')
  if (!/^([\d.\s()+\-*/,]|Math\.max)+$/.test(sum)) throw new Error(`Not a length: ${value} → ${sum}`)
  return Number(new Function(`return (${sum})`)())
}

/** The value of `name` the cascade gives `element`, outside any at-rule, as written. */
const value = (element: Element, name: string) => winner(plain, element, name)?.decls.get(name)

/** Each physical side's logical name and axis, left to right and top to bottom, as jsdom's page is. */
const LOGICAL: Record<Side, [axis: 'block' | 'inline', edge: 'start' | 'end']> = {
  top: ['block', 'start'], right: ['inline', 'end'], bottom: ['block', 'end'], left: ['inline', 'start'],
}

/**
 * The side of `property` (padding, margin) the cascade gives `element`, from its longhand or its shorthand, physical or
 * logical (`padding-block-end`, `padding-block`), read left to right.
 */
function side(element: Element, property: string, at: Side): number {
  const [axis, edge] = LOGICAL[at]
  const names = [property, `${property}-${at}`, `${property}-${axis}`, `${property}-${axis}-${edge}`]
  const set = plain.flatMap(rule =>
    [...rule.decls.keys()].flatMap((name, index) =>
      names.includes(name)
        ? rule.selectors.filter(s => !s.includes('::') && element.matches(s)).map(selector => ({ selector, order: rule.order * 100 + index, name, value: rule.decls.get(name)! }))
        : [],
    ),
  )
  const won = set.reduce<(typeof set)[number] | undefined>((best, next) => (!best || beats(next, best) ? next : best), undefined)
  if (!won) return 0
  if (won.name !== property && won.name !== `${property}-${axis}`) return px(won.value, element)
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
  if (won.name !== property) {
    const [start, end = start] = parts
    return px((edge === 'start' ? start : end)!, element)
  }
  const [top, right = top, bottom = top, left = right] = parts
  return px({ top, right, bottom, left }[at]!, element)
}

const sides = (element: Element, property: string) => Object.fromEntries(SIDES.map(at => [at, side(element, property, at)]))

/** The safe area a phone reports, set on the root as env() would give it. */
function phone(insets: Record<Side, number>) {
  for (const at of SIDES) document.documentElement.style.setProperty(`--desk-safe-${at}`, `${insets[at]}px`)
}
const PORTRAIT = { top: 47, right: 0, bottom: 34, left: 0 }
const LANDSCAPE = { top: 0, right: 47, bottom: 21, left: 47 }

function mount(layout: 'desktop' | 'fullscreen', key: 'inbox' | 'compose', sheet = false, dock?: 'bottom' | 'left' | 'right') {
  const desk = createDesk()
  const icon = <svg />
  const content = (id: string) => (
    <>
      <p>{id}</p>
      <Sheet open={sheet} onDismiss={() => {}} title="Rename" />
    </>
  )
  render(
    <DeskProvider desk={desk}>
      <div>
        <Desktop layout={layout} title={id => id} bare={id => id === 'inbox'} renderWindow={content} />
        {dock && <Dock side={dock} entries={[dockItem({ id: 'inbox', label: 'Inbox', icon, window: 'inbox' })]} />}
      </div>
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

    it('stands a bare window in it: the stage pads by it alone and paints the bands in the window\'s surface', () => {
      // The window fills the stage's room, so its box is the safe rect: what is placed in it keeps clear by that alone.
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'inbox')
      expect(sides(stage, 'padding')).toEqual(PORTRAIT)
      expect(value(stage, 'background')).toBe('var(--desk-surface)')
      expect(value(window('inbox'), 'background')).toBe('var(--desk-surface)')
      expect(sides(window('inbox'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
      // And holds what is drawn over it absolutely, a sheet's scrim, in that rect, not in the stage's with its bands.
      expect(value(window('inbox'), 'position')).toBe('relative')
      cleanup()
      phone(LANDSCAPE)
      const turned = mount('fullscreen', 'inbox')
      expect(sides(turned.stage, 'padding')).toEqual(LANDSCAPE)
      expect(sides(turned.window('inbox'), 'padding')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
    })

    it('paints the bands over a host that draws the wallpaper too', () => {
      phone(PORTRAIT)
      document.documentElement.dataset.hostDrawsWallpaper = ''
      try {
        const { stage } = mount('fullscreen', 'inbox')
        expect(value(stage, 'background')).toBe('var(--desk-surface)')
        // Round a framed window, the host's picture still shows through.
        cleanup()
        expect(value(mount('fullscreen', 'compose').stage, 'background')).toBe('transparent')
      } finally {
        delete document.documentElement.dataset.hostDrawsWallpaper
      }
    })

    it('pads round a framed window again once it is the one shown, over a bare one', () => {
      phone(PORTRAIT)
      const { stage } = mount('fullscreen', 'compose')
      expect(document.querySelector('[data-desk-window="inbox"]')!.hasAttribute('data-hidden')).toBe(true)
      expect(sides(stage, 'padding').top).toBe(12 + 47)
    })

    it('still leaves the app\'s room at the bottom under a bare window, above the home bar\'s', () => {
      phone(PORTRAIT)
      document.documentElement.style.setProperty('--desk-inset-bottom', '50px')
      const { stage, window } = mount('fullscreen', 'inbox')
      expect(sides(stage, 'padding').bottom).toBe(50 + 34)
      expect(sides(window('inbox'), 'padding').bottom).toBe(0)
    })

    it('keeps a sheet over a bare window clear of it, and dims the bands as its scrim dims the window', () => {
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'inbox', true)
      const scrim = window('inbox').querySelector(':scope > .desk-sheet-scrim')!
      // Placed in the window, which is the safe rect: its own padding, as anywhere.
      expect(sides(scrim, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
      // The bands: the scrim's colour over the surface, the one the window shows under it.
      const dim = value(scrim, 'background')!.match(/^rgb\(0 0 0 \/ (\d+%)\)$/)![1]
      expect(value(stage, 'background-color')).toBe(`color-mix(in srgb, rgb(0 0 0) ${dim}, var(--desk-surface))`)
      // Fading in as the scrim does, over the same time and curve, from the surface.
      const [, ...timing] = value(scrim, 'animation')!.split(' ')
      const [name, ...own] = value(stage, 'animation')!.split(' ')
      expect(own).toEqual(timing)
      const from = rules.find(rule => rule.at.includes(`@keyframes ${name}`) && rule.selectors.includes('from'))
      expect(from?.decls.get('background-color')).toBe('var(--desk-surface)')
      // And, with less motion asked for, not at all, as the scrim doesn't.
      const still = (element: Element) =>
        rules.some(rule => inMedia(rule, 'prefers-reduced-motion: reduce') && rule.decls.get('animation') === 'none' && rule.selectors.some(s => element.matches(s)))
      expect(still(scrim)).toBe(true)
      expect(still(stage)).toBe(true)
    })

    it('dims the bands with a sheet over a sheet as the two scrims dim the window, fading from one to two', () => {
      phone(PORTRAIT)
      const desk = createDesk()
      desk.open('inbox')
      render(
        <DeskProvider desk={desk}>
          <Desktop layout="fullscreen" title={id => id} bare={() => true}
            renderWindow={() => <Sheet open onDismiss={() => {}} title="Rename"><Sheet open onDismiss={() => {}} title="Sure?" /></Sheet>} />
        </DeskProvider>,
      )
      const stage = document.querySelector('.desk-stage')!
      const scrims = document.querySelectorAll('[data-desk-window="inbox"] > .desk-sheet-scrim')
      expect(scrims).toHaveLength(2)
      const once = 'color-mix(in srgb, rgb(0 0 0) 35%, var(--desk-surface))'
      expect(value(stage, 'background-color')).toBe(`color-mix(in srgb, rgb(0 0 0) 35%, ${once})`)
      const [name, ...own] = value(stage, 'animation')!.split(' ')
      const [, ...timing] = value(scrims[1]!, 'animation')!.split(' ')
      expect(own).toEqual(timing)
      const from = rules.find(rule => rule.at.includes(`@keyframes ${name}`) && rule.selectors.includes('from'))
      expect(from?.decls.get('background-color')).toBe(once)
      expect(rules.some(rule => inMedia(rule, 'prefers-reduced-motion: reduce') && rule.decls.get('animation') === 'none' && rule.selectors.some(s => stage.matches(s)))).toBe(true)
    })

    it('leaves the ground as it was round a framed window in front of a bare one whose sheet is up, and holds its own sheet in it', () => {
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'compose', true)
      expect(window('inbox').querySelector(':scope > .desk-sheet-scrim')).not.toBeNull()
      expect(value(stage, 'background')).toBe('var(--desk-wallpaper, var(--desk-ground)) center / cover no-repeat')
      expect(value(stage, 'animation')).toBeUndefined()
      // The framed window holds its sheet's scrim in its own box, as in the desktop layout: the sheet dims that window
      // alone (it "blocks only that window"), and keeps clear of the notch as the window stands in the safe area.
      expect(value(window('compose'), 'position')).toBe('relative')
      expect(sides(stage, 'padding')).toEqual({ top: 12 + 47, right: 12, bottom: 12 + 34, left: 12 })
      const scrim = window('compose').querySelector(':scope > .desk-sheet-scrim')!
      expect(sides(scrim, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
      cleanup()
      // And in the desktop layout its scrim is the window's own, padded as ever.
      const still = mount('desktop', 'compose', true)
      expect(sides(still.window('compose').querySelector(':scope > .desk-sheet-scrim')!, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
    })

    it('leaves the bands the surface with no sheet, and to a desk-level sheet\'s own scrim', () => {
      phone(PORTRAIT)
      const { stage, window } = mount('fullscreen', 'inbox')
      expect(value(stage, 'background')).toBe('var(--desk-surface)')
      const desk = document.createElement('div')
      desk.className = 'desk-sheet-scrim'
      desk.dataset.level = 'desk'
      window('inbox').append(desk)
      expect(value(stage, 'background')).toBe('var(--desk-surface)')
      desk.remove()
    })

    describe('a bottom sheet (desk#612)', () => {
      const DIM = 'color-mix(in srgb, rgb(0 0 0) 35%, var(--desk-surface))'
      // The sheet's surface, with its side lines (its 1px border in --desk-rule) running on down to the screen's foot.
      const SHEET_FOOT = 'linear-gradient(to right, var(--desk-rule) 1px, var(--desk-surface) 0 calc(100% - 1px), var(--desk-rule) 0)'
      const FOOT_BOX = {
        size: 'min(var(--desk-sheet-width), 100% - var(--desk-safe-left) - var(--desk-safe-right)) var(--desk-safe-bottom)',
        position: 'calc(50% + (var(--desk-safe-left) - var(--desk-safe-right)) / 2) 100%',
        repeat: 'no-repeat',
      }
      /**
       * The band under the sheet, as the stage paints it: the longhands, which must each beat every rule that sets the
       * `background` shorthand there, or the shorthand's reset would wipe them.
       */
      const foot = (stage: Element) => {
        const won = (name: string) => {
          const rule = winner(plain, stage, name)
          if (!rule) return undefined
          const at = rule.selectors.find(s => stage.matches(s))!
          for (const other of plain.filter(r => r.decls.has('background'))) {
            for (const selector of other.selectors.filter(s => stage.matches(s))) {
              expect(beats({ selector: at, order: rule.order }, { selector, order: other.order }), `${name} under ${selector}`).toBe(true)
            }
          }
          return rule.decls.get(name)
        }
        return { image: won('background-image'), size: won('background-size'), position: won('background-position'), repeat: won('background-repeat') }
      }

      it('over a bare window stands on the window\'s foot, which is the safe rect: above the home bar, not padded by it again', () => {
        phone(PORTRAIT)
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true}
              renderWindow={() => <Sheet open placement="bottom" onDismiss={() => {}} title="Send?" />} />
          </DeskProvider>,
        )
        const scrim = document.querySelector('[data-desk-window="inbox"] > .desk-sheet-scrim')!
        const sheet = scrim.querySelector('.desk-sheet')!
        expect(sides(scrim, 'padding')).toEqual({ top: 16, right: 0, bottom: 0, left: 0 })
        expect(sides(sheet, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
        // The stage keeps the window off the home bar; the band under the sheet is the sheet's, so the sheet runs to the
        // screen's foot, while the rest of the bands dim with the scrim, fading as under any sheet.
        const stage = document.querySelector('.desk-stage')!
        expect(sides(stage, 'padding').bottom).toBe(34)
        expect(value(stage, 'background-color')).toBe(DIM)
        expect(value(stage, 'animation')).toBe('desk-bands-dim .16s var(--desk-ease)')
        expect(foot(stage)).toEqual({ image: SHEET_FOOT, ...FOOT_BOX })
        // As wide as the sheet is, the window's width up to a sheet's, centred on the window, not the screen, should the
        // two sides' insets differ.
        expect(value(sheet, 'width')).toBe('min(var(--desk-sheet-width), 100%)')
      })

      it('has its band follow a width the app gives sheets, and its side lines the sheet\'s own border', () => {
        phone(PORTRAIT)
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true}
              renderWindow={() => <Sheet open placement="bottom" onDismiss={() => {}} title="Send?" />} />
          </DeskProvider>,
        )
        const stage = document.querySelector('.desk-stage')!
        const sheet = document.querySelector('[data-desk-window="inbox"] .desk-sheet')!
        // What each is held to before the window's own width: the first term of its min().
        const cap = (element: Element, declared: string) => px(declared.match(/^min\(((?:var\([^()]*\)|[^,])+),/)![1]!, element)
        const widths = () => [cap(sheet, value(sheet, 'width')!), cap(stage, value(stage, 'background-size')!)]
        expect(widths()).toEqual([440, 440])
        document.documentElement.style.setProperty('--desk-sheet-width', '320px')
        expect(widths()).toEqual([320, 320])
        // The lines at the band's sides are the sheet's border, in its width and colour.
        const [, width, colour] = value(sheet, 'border')!.match(/^(\S+) solid (.+)$/)!
        expect(SHEET_FOOT).toBe(`linear-gradient(to right, ${colour} ${width}, var(--desk-surface) 0 calc(100% - ${width}), ${colour} 0)`)
      })

      it('over a centred sheet keeps the band under it its own, the rest of the bands dimmed twice as the window is', () => {
        phone(LANDSCAPE)
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true} renderWindow={() => (
              <Sheet open onDismiss={() => {}} title="Rename"><Sheet open placement="bottom" onDismiss={() => {}} title="Discard?" /></Sheet>
            )} />
          </DeskProvider>,
        )
        const stage = document.querySelector('.desk-stage')!
        expect(document.querySelectorAll('[data-desk-window="inbox"] > .desk-sheet-scrim')).toHaveLength(2)
        expect(value(stage, 'background-color')).toBe(`color-mix(in srgb, rgb(0 0 0) 35%, ${DIM})`)
        expect(foot(stage)).toEqual({ image: SHEET_FOOT, ...FOOT_BOX })
      })

      it('under a centred sheet has the band under it dimmed once, as the sheet is by the scrim over it', () => {
        phone(PORTRAIT)
        const desk = createDesk()
        desk.open('inbox')
        render(
          <DeskProvider desk={desk}>
            <Desktop layout="fullscreen" title={id => id} bare={() => true} renderWindow={() => (
              <Sheet open placement="bottom" onDismiss={() => {}} title="Send?"><Sheet open onDismiss={() => {}} title="Address" /></Sheet>
            )} />
          </DeskProvider>,
        )
        const stage = document.querySelector('.desk-stage')!
        const scrims = document.querySelectorAll('[data-desk-window="inbox"] > .desk-sheet-scrim')
        expect(scrims).toHaveLength(2)
        expect(value(stage, 'background-color')).toBe(`color-mix(in srgb, rgb(0 0 0) 35%, ${DIM})`)
        // The second scrim's own colour, laid over the sheet's band.
        const over = value(scrims[1]!, 'background')
        expect(foot(stage)).toEqual({ image: `linear-gradient(${over}, ${over}), ${SHEET_FOOT}`, ...FOOT_BOX })
      })

      it('with no window, the desk\'s, runs its surface to the foot of the page and keeps what it holds above the home bar', () => {
        phone(PORTRAIT)
        render(<DeskProvider desk={createDesk()}><Sheet open placement="bottom" onDismiss={() => {}} title="Send?" /></DeskProvider>)
        const scrim = document.querySelector('.desk-sheet-scrim[data-level="desk"]')!
        const sheet = scrim.querySelector('.desk-sheet')!
        // Clear of the notch at the top, should it be tall; none kept at its sides or foot.
        expect(sides(scrim, 'padding')).toEqual({ top: 16 + 47, right: 0, bottom: 0, left: 0 })
        expect(sides(sheet, 'padding')).toEqual({ top: 16, right: 16, bottom: 16 + 34, left: 16 })
        cleanup()
        // With no safe area, as on a desktop, only its own padding.
        phone({ top: 0, right: 0, bottom: 0, left: 0 })
        render(<DeskProvider desk={createDesk()}><Sheet open placement="bottom" onDismiss={() => {}} title="Send?" /></DeskProvider>)
        const still = document.querySelector('.desk-sheet-scrim[data-level="desk"]')!
        expect(sides(still, 'padding')).toEqual({ top: 16, right: 0, bottom: 0, left: 0 })
        expect(sides(still.querySelector('.desk-sheet')!, 'padding')).toEqual({ top: 16, right: 16, bottom: 16, left: 16 })
      })
    })

    describe('beside an overlay dock', () => {
      // The dock's lane (--desk-dock-room) already keeps the stage off that edge: the home bar, or the notch on its side,
      // is not kept clear of a second time. Where the dock itself stands is #619.
      it('does not keep clear of the home bar again above a bottom dock', () => {
        phone(PORTRAIT)
        for (const key of ['inbox', 'compose'] as const) {
          const { stage } = mount('fullscreen', key, false, 'bottom')
          expect(token('--desk-safe-bottom', stage)).toBe('0px')
          expect(sides(stage, 'padding')).toEqual(key === 'inbox' ? { ...PORTRAIT, bottom: 0 } : { top: 12 + 47, right: 12, bottom: 12, left: 12 })
          cleanup()
        }
      })

      it('does not keep clear of the notch again beside a side dock, only on the dock\'s side', () => {
        phone(LANDSCAPE)
        const left = mount('fullscreen', 'inbox', false, 'left')
        expect(sides(left.stage, 'padding')).toEqual({ ...LANDSCAPE, left: 0 })
        cleanup()
        const right = mount('fullscreen', 'inbox', false, 'right')
        expect(sides(right.stage, 'padding')).toEqual({ ...LANDSCAPE, right: 0 })
      })

      it('keeps clear as ever with no dock, and in the desktop layout reads none of it', () => {
        phone(PORTRAIT)
        expect(sides(mount('fullscreen', 'inbox').stage, 'padding')).toEqual(PORTRAIT)
        cleanup()
        expect(sides(mount('desktop', 'inbox', false, 'bottom').stage, 'padding')).toEqual({ top: 12, right: 12, bottom: 12, left: 12 })
      })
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
      expect(sides(stage, 'padding').top).toBe(47)
      act(() => desk.minimize('inbox'))
      expect(document.querySelector('[data-desk-window="inbox"]')!.hasAttribute('data-hidden')).toBe(true)
      expect(sides(stage, 'padding')).toEqual({ top: 12 + 47, right: 12, bottom: 12 + 34, left: 12 })
    })

    describe('what floats over a bare window, drawn in the body', () => {
      // Placed from the window's box, as ever: the stage stands the window in the safe area (above), so that box is the
      // safe rect, and what is placed in it keeps clear with no more said. jsdom lays nothing out, so the boxes are given,
      // the window's where the stylesheet puts it on a phone upright.
      const rect = (left: number, top: number, width: number, height: number) =>
        ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
      function iPhone(boxes: (element: HTMLElement) => DOMRect | undefined) {
        vi.stubGlobal('innerWidth', 390)
        vi.stubGlobal('innerHeight', 844)
        const safe = rect(PORTRAIT.left, PORTRAIT.top, 390 - PORTRAIT.left - PORTRAIT.right, 844 - PORTRAIT.top - PORTRAIT.bottom)
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          return boxes(this) ?? (this.hasAttribute('data-desk-window') ? safe : rect(0, 0, 0, 0))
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
    const at = (name: 'inset-inline-end' | 'bottom') => {
      const rule = rules.filter(rule => !rule.at.length && rule.decls.has(name) && rule.selectors.some(s => toasts.matches(s))).at(-1)
      return px(rule!.decls.get(name)!)
    }
    phone({ top: 0, right: 0, bottom: 0, left: 0 })
    expect([at('inset-inline-end'), at('bottom')]).toEqual([16, 16])
    phone(LANDSCAPE)
    expect([at('inset-inline-end'), at('bottom')]).toEqual([16 + 47, 16 + 21])
    toasts.remove()
  })

  it('pads a toast more at the line’s start than its end, the right in right to left (desk#655)', () => {
    const own = rules.filter(rule => !rule.at.length && rule.selectors.includes('.desk-toast'))
    // A four-value padding is physical: its wider left stays on the left in right to left, the words against the edge.
    for (const rule of own) {
      const padding = rule.decls.get('padding')
      if (padding) expect(padding.trim().split(/\s+(?![^(]*\))/).length).toBeLessThan(4)
      for (const side of ['padding-left', 'padding-right']) expect(rule.decls.has(side)).toBe(false)
    }
    const start = own.filter(rule => rule.decls.has('padding-inline-start')).at(-1)
    expect(start?.decls.get('padding-inline-start')).toBe('var(--desk-space-3)')
  })

  it('puts toasts at the line’s end: the left in right to left, clear of the notch on that side (desk#655)', () => {
    const own = rules.filter(rule => !rule.at.length && rule.selectors.some(s => /^\.desk-toasts(:dir\(rtl\))?$/.test(s)))
    // Never a physical side, which would leave them on the right in right to left.
    for (const rule of own) for (const side of ['left', 'right', 'inset-inline-start', 'inset']) expect(rule.decls.has(side)).toBe(false)
    const end = (rtl: boolean) => {
      const rule = own.filter(rule => rule.decls.has('inset-inline-end') && rule.selectors.some(s => s.endsWith(':dir(rtl)') === rtl)).at(-1)
      return px(rule!.decls.get('inset-inline-end')!)
    }
    // A notch on one side only, as a phone on its side can have.
    phone({ top: 0, right: 47, bottom: 21, left: 0 })
    expect([end(false), end(true)]).toEqual([16 + 47, 16])
    phone({ top: 0, right: 0, bottom: 21, left: 47 })
    expect([end(false), end(true)]).toEqual([16, 16 + 47])
    phone({ top: 0, right: 0, bottom: 0, left: 0 })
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
