// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TabBar } from '../../src/react/index.js'
import type { TabBarItem } from '../../src/react/index.js'
import { contrast, hex, mix } from '../contrast.js'
import { inMedia, parse } from '../stylesheet.js'

/*
 * A phone app's main places (desk#617): a floating bar at the bottom, a rail at the inline start when the window is
 * wide. Navigation between places, not tabs over one panel, so a <nav> of buttons with the current one
 * aria-current="page", as Sidebar is; one tab stop, the arrows moving the focus, Return or Space choosing.
 */

afterEach(cleanup)

const icon = <svg viewBox="0 0 24 24" />

const PLACES: readonly TabBarItem[] = [
  { id: 'inbox', label: 'Inbox', icon, badge: 3 },
  { id: 'flagged', label: 'Flagged', icon },
  { id: 'outbox', label: 'Outbox', icon, badge: 120, badgeLabel: '120 waiting to send' },
  { id: 'settings', label: 'Settings', icon, badge: 0 },
]

function Mail({ initial = 'inbox', onChange = () => {}, rail }: { initial?: string; onChange?: (id: string) => void; rail?: boolean }) {
  const [place, setPlace] = useState(initial)
  return (
    <TabBar
      label="Mail"
      items={PLACES}
      value={place}
      {...(rail === undefined ? {} : { rail })}
      onChange={id => {
        setPlace(id)
        onChange(id)
      }}
    />
  )
}

const item = (name: string) => screen.getByRole('button', { name })
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.item

describe('TabBar', () => {
  it('is navigation named by its label, a list of the places, the current one marked as the page', () => {
    render(<Mail />)
    const nav = screen.getByRole('navigation', { name: 'Mail' })
    expect(screen.getByRole('list').closest('nav')).toBe(nav)
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(item('Inbox').getAttribute('aria-current')).toBe('page')
    for (const other of ['Flagged', 'Outbox', 'Settings']) expect(item(other).hasAttribute('aria-current')).toBe(false)
    // Not tabs: there is no panel for a tab to name.
    expect(screen.queryAllByRole('tab')).toEqual([])
  })

  it('draws each place\'s icon as a picture its name already says', () => {
    render(<Mail />)
    for (const button of screen.getAllByRole('button')) expect(button.querySelector('svg')?.closest('[aria-hidden="true"]')).toBeTruthy()
  })

  it('chooses a place on a click, and says so again for the current one, which an app may take back to its top', async () => {
    const onChange = vi.fn()
    render(<Mail onChange={onChange} />)
    await userEvent.click(item('Flagged'))
    expect(onChange).toHaveBeenLastCalledWith('flagged')
    expect(item('Flagged').getAttribute('aria-current')).toBe('page')
    await userEvent.click(item('Flagged'))
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('is one tab stop, on the current place', () => {
    render(<Mail initial="outbox" />)
    expect(screen.getAllByRole('button').filter(b => b.tabIndex === 0).map(b => b.dataset.item)).toEqual(['outbox'])
  })

  it('keeps a stop on the first place when none is current', () => {
    render(<Mail initial="nowhere" />)
    expect(screen.getAllByRole('button').filter(b => b.tabIndex === 0).map(b => b.dataset.item)).toEqual(['inbox'])
  })

  it('moves the focus with the arrows along the bar and down the rail, without choosing, and wraps', async () => {
    const onChange = vi.fn()
    render(<Mail onChange={onChange} />)
    item('Inbox').focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(focused()).toBe('flagged')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('outbox')
    await userEvent.keyboard('{ArrowUp}')
    expect(focused()).toBe('flagged')
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(focused()).toBe('settings')
    await userEvent.keyboard('{Home}')
    expect(focused()).toBe('inbox')
    await userEvent.keyboard('{End}')
    expect(focused()).toBe('settings')
    expect(onChange).not.toHaveBeenCalled()
    expect(item('Inbox').getAttribute('aria-current')).toBe('page')
  })

  it('chooses the focused place with Return or Space', async () => {
    const onChange = vi.fn()
    render(<Mail onChange={onChange} />)
    item('Inbox').focus()
    await userEvent.keyboard('{ArrowRight}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('flagged')
    await userEvent.keyboard('{ArrowRight} ')
    expect(onChange).toHaveBeenLastCalledWith('outbox')
  })

  it('swaps Left and Right where the bar reads right to left; Up, Down, Home and End keep the list\'s order', async () => {
    render(<div dir="rtl"><Mail /></div>)
    item('Inbox').focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(focused()).toBe('flagged')
    await userEvent.keyboard('{ArrowRight}')
    expect(focused()).toBe('inbox')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('flagged')
  })

  it('leaves an arrow with a modifier to the host or the system', async () => {
    render(<Mail />)
    item('Inbox').focus()
    await userEvent.keyboard('{Control>}{ArrowRight}{/Control}{Alt>}{ArrowDown}{/Alt}')
    expect(focused()).toBe('inbox')
  })

  describe('a badge', () => {
    it('shows a count over the icon, read as words after the place\'s name, which stays the name alone', () => {
      render(<Mail />)
      const inbox = item('Inbox')
      expect(inbox.querySelector('.desk-tab-bar-badge')?.textContent).toBe('3')
      expect(inbox.querySelector('.desk-tab-bar-badge')?.closest('[aria-hidden="true"]')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Inbox', description: '3 new' })).toBe(inbox)
    })

    it('shows 99+ past 99 and reads the whole number, in the app\'s words where it gives them', () => {
      render(<Mail />)
      const outbox = item('Outbox')
      expect(outbox.querySelector('.desk-tab-bar-badge')?.textContent).toBe('99+')
      expect(screen.getByRole('button', { name: 'Outbox', description: '120 waiting to send' })).toBe(outbox)
    })

    it('is not drawn or read at 0, nor for a count that isn\'t one', () => {
      render(
        <TabBar
          label="Mail"
          value="a"
          onChange={() => {}}
          items={[
            { id: 'a', label: 'Settings', icon, badge: 0 },
            { id: 'b', label: 'Drafts', icon, badge: Number.NaN },
            { id: 'c', label: 'Junk', icon, badge: -2 },
          ]}
        />,
      )
      for (const button of screen.getAllByRole('button')) {
        expect(button.querySelector('.desk-tab-bar-badge')).toBeNull()
        expect(button.hasAttribute('aria-describedby')).toBe(false)
      }
    })

    it('reads the whole number of 100 as words, 99 as itself', () => {
      render(
        <TabBar
          label="Mail"
          value="a"
          onChange={() => {}}
          items={[
            { id: 'a', label: 'Inbox', icon, badge: 99 },
            { id: 'b', label: 'Junk', icon, badge: 100 },
          ]}
        />,
      )
      expect(item('Inbox').querySelector('.desk-tab-bar-badge')?.textContent).toBe('99')
      expect(item('Junk').querySelector('.desk-tab-bar-badge')?.textContent).toBe('99+')
      expect(screen.getByRole('button', { name: 'Junk', description: '100 new' })).toBeTruthy()
    })
  })

  describe('the rail', () => {
    it('follows the window\'s width by itself, with no rail given', () => {
      render(<Mail />)
      expect(screen.getByRole('navigation').hasAttribute('data-rail')).toBe(false)
    })

    it('is forced either way by rail', () => {
      const { unmount } = render(<Mail rail />)
      expect(screen.getByRole('navigation').getAttribute('data-rail')).toBe('true')
      unmount()
      render(<Mail rail={false} />)
      expect(screen.getByRole('navigation').getAttribute('data-rail')).toBe('false')
    })
  })
})

/*
 * Its stylesheet: where it stands, when it is a rail, the room it tells content to keep, its glass and its states. Read
 * from the rules themselves, as jsdom lays nothing out; the browser check (scripts/tabbar-check.mjs) lays it out.
 */
const rules = parse(['tokens', 'controls'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const decl = (selector: string, name: string, media?: string) =>
  rules.filter(rule => rule.opened.includes(selector) && (media ? inMedia(rule, media) : rule.at.length === 0) && rule.decls.has(name)).at(-1)?.decls.get(name)

describe('TabBar\'s stylesheet', () => {
  it('floats over the content, clear of the home bar and the screen\'s sides', () => {
    expect(decl('.desk-tab-bar', 'position')).toBe('fixed')
    expect(decl('.desk-tab-bar', 'bottom')).toContain('--desk-tab-bar-inset-bottom')
    expect(decl(':root', '--desk-tab-bar-inset-bottom')).toContain('--desk-safe-bottom')
    expect(decl(':root', '--desk-tab-bar-inset-side')).toMatch(/--desk-safe-left.*--desk-safe-right|--desk-safe-right.*--desk-safe-left/)
  })

  it('becomes a rail at 600px wide unless the app says not, and is one wherever the app says so', () => {
    expect(decl('.desk-tab-bar:not([data-rail="false"])', 'inset-inline-start', '(min-width: 600px)')).toBeTruthy()
    expect(decl('.desk-tab-bar[data-rail="true"]', 'inset-inline-start')).toBeTruthy()
  })

  it('tells content the room to keep, at the bottom for the bar and at the inline start for the rail', () => {
    expect(decl(':root', '--desk-tab-bar-room')).toBe('0px')
    expect(decl(':root', '--desk-tab-bar-room-start')).toBe('0px')
    expect(decl(':root:has(.desk-tab-bar:not([hidden] *, .desk-window[data-hidden] *))', '--desk-tab-bar-room')).toContain('--desk-tab-bar-height')
    const rail = rules.find(rule => rule.opened.some(s => s.includes(':has(.desk-tab-bar[data-rail="true"]')))
    expect(rail?.decls.get('--desk-tab-bar-room')).toBe('0px')
    expect(rail?.decls.get('--desk-tab-bar-room-start')).toContain('--desk-tab-bar-rail-width')
  })

  it('has Desk\'s scrollers stop what Tab focuses clear of the bar and the rail, by scroll-padding on the scroll container', () => {
    // WCAG 2.2 SC 2.4.11: a row tabbed to in a list under the bar is scrolled in above it, not behind it. The
    // browser check walks it (scripts/tabbar-check.mjs); here, that each scroller Desk draws takes it.
    const css = ['controls', 'windows', 'conversation', 'apps'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))
    const all = parse(css)
    const padded = all.find(rule => rule.decls.get('scroll-padding-block-end') === 'var(--desk-tab-bar-room)')
    // Beside the rail, what fills the screen from its edge; a scroller nested in content already clear of it, not twice.
    const besideRail = all.find(rule => rule.decls.get('scroll-padding-inline-start') === 'var(--desk-tab-bar-room-start)')
    expect(besideRail?.opened).toEqual([':root', '.desk-stage', '.desk-body', '.desk-pane-body'])
    const scrollers = ['.desk-stage', '.desk-body', '.desk-pane-body', '.desk-thread-scroll', '.desk-settings-list', '.desk-table-wrap', '.desk-sidebar', '.desk-outline']
    for (const scroller of scrollers) {
      expect(all.some(rule => rule.opened.includes(scroller) && /(auto|scroll)$/.test(rule.decls.get('overflow') ?? rule.decls.get('overflow-y') ?? ''))).toBe(true)
      expect(padded?.opened).toContain(scroller)
    }
    expect(padded?.opened).toContain(':root')
  })

  it('gives every place a 44px target', () => {
    expect(decl('.desk-tab-bar-item', 'min-height')).toBe('44px')
    expect(decl('.desk-tab-bar-item', 'min-width')).toBe('44px')
  })

  it('is glass that holds its words at 4.5:1 over white and black content, light and dark', () => {
    const opacity = parseFloat(decl(':root', '--desk-tab-bar-opacity')!) / 100
    expect(decl('.desk-tab-bar', 'background')).toBe('color-mix(in srgb, var(--desk-surface) var(--desk-tab-bar-opacity), transparent)')
    for (const [surface, ink] of [['#ffffff', '#1b1f27'], ['#101828', '#e6e6e6']] as const)
      for (const under of ['#ffffff', '#000000'])
        expect(contrast(hex(ink), mix(hex(surface), hex(under), opacity))).toBeGreaterThanOrEqual(4.5)
    // Words are ink, never muted, on glass (HIG §2 Materials).
    expect(decl('.desk-tab-bar-item', 'color')).toBe('var(--desk-ink)')
  })

  it('is thick enough that content\'s words under it read as a shadow at most where nothing blurs it, and opaque where the browser has no blur', () => {
    // A WebView without a compositor, or saving power, parses backdrop-filter and draws no blur: then the glass alone
    // keeps the list's words under it from reading through the labels (HIG §2 Materials). Black on white and white on
    // black under it, light and dark, come through at under 1.4:1.
    const opacity = parseFloat(decl(':root', '--desk-tab-bar-opacity')!) / 100
    for (const surface of ['#ffffff', '#101828'])
      for (const [text, ground] of [['#000000', '#ffffff'], ['#ffffff', '#000000']] as const)
        expect(contrast(mix(hex(surface), hex(text), opacity), mix(hex(surface), hex(ground), opacity))).toBeLessThan(1.4)
    const noBlur = rules.filter(rule => rule.opened.includes('.desk-tab-bar') && rule.at.some(at => at.startsWith('@supports not')) && rule.decls.has('background'))
    expect(noBlur.at(-1)?.decls.get('background')).toBe('var(--desk-surface)')
  })

  it('keeps room for a bar that is drawn, not for one in a hidden view', () => {
    const room = rules.filter(rule => rule.opened.some(s => s.includes(':has(.desk-tab-bar')))
    expect(room.length).toBe(3)
    for (const rule of room) for (const s of rule.opened) expect(s).toMatch(/:not\((.+, )?\[hidden\] \*, /)
  })

  it('keeps no room for a bar in a window Desk keeps hidden', () => {
    for (const rule of rules.filter(rule => rule.opened.some(s => s.includes(':has(.desk-tab-bar'))))
      for (const s of rule.opened) expect(s).toContain('.desk-window[data-hidden] *')
  })

  it('has the toasts stand above the bar, not over its places', () => {
    const toasts = parse([{ part: 'overlays', css: readFileSync('src/css/overlays.css', 'utf8') }]).find(rule => rule.opened.includes('.desk-toasts') && rule.decls.has('bottom'))
    expect(toasts?.decls.get('bottom')).toBe('max(calc(var(--desk-space-4) + var(--desk-safe-bottom)), var(--desk-tab-bar-room))')
  })

  it('marks the current place by a shape on an opaque tint and a heavier label, not by colour alone', () => {
    expect(decl('.desk-tab-bar-item[aria-current="page"]', 'background')).toBe('color-mix(in srgb, var(--desk-accent) 18%, var(--desk-surface))')
    expect(decl('.desk-tab-bar-item[aria-current="page"]', 'font-weight')).toBe('600')
    // The rest regular, as a tab's: the pill can all but vanish on glass over some content, so the weight's step is
    // what is left besides the icon's colour, and medium is for emphasis in running text (HIG §2 Typography).
    expect(decl('.desk-tab-bar-item', 'font-weight')).toBe('400')
  })

  it('is the opaque surface where the person asks for less transparency, and Canvas in a forced palette', () => {
    expect(decl('.desk-tab-bar', 'background', 'prefers-reduced-transparency: reduce')).toBe('var(--desk-surface)')
    expect(decl('.desk-tab-bar', 'background', 'forced-colors: active')).toBe('Canvas')
    expect(decl('.desk-tab-bar-item[aria-current="page"]', 'background', 'forced-colors: active')).toBe('Highlight')
  })

  it('shows hover only under a fine pointer', () => {
    const hover = rules.filter(rule => rule.opened.some(s => s.startsWith('.desk-tab-bar') && s.includes(':hover')))
    expect(hover.length).toBeGreaterThan(0)
    for (const rule of hover) expect(inMedia(rule, '(hover: hover)')).toBe(true)
  })
})
