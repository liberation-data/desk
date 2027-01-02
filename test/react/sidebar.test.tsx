// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sidebar } from '../../src/react/index.js'
import type { SidebarSection } from '../../src/react/index.js'
import { parse, PARTS, winner } from '../stylesheet.js'
import type { Rule } from '../stylesheet.js'

/* A sidebar's sections, how their headings read (desk#497), and how they fold away under them (desk#513). */

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const SECTIONS: SidebarSection[] = [
  { id: 'places', label: 'Places', items: [{ id: 'inbox', label: 'Inbox' }] },
  { id: 'work', label: 'ada@example.com', asWritten: true, items: [{ id: 'sent', label: 'Sent' }] },
]

const draw = () => render(<Sidebar label="Mailboxes" sections={SECTIONS} value="inbox" onChange={() => {}} />)
const heading = (section: string) => document.querySelector(`[data-section="${section}"] .desk-sidebar-heading`)

describe('a sidebar’s sections', () => {
  it('carry their id, for an app’s own styles', () => {
    draw()
    expect([...document.querySelectorAll('.desk-sidebar-section')].map(section => section.getAttribute('data-section'))).toEqual(['places', 'work'])
  })

  it('mark a heading that reads as written, and only that one', () => {
    draw()
    expect(heading('work')!.hasAttribute('data-as-written')).toBe(true)
    expect(heading('places')!.hasAttribute('data-as-written')).toBe(false)
  })

  it('draw no heading for a section with no label, asWritten or not', () => {
    render(<Sidebar label="Mailboxes" sections={[{ id: 'bare', asWritten: true, items: [{ id: 'inbox', label: 'Inbox' }] }]} value="inbox" onChange={() => {}} />)
    expect(document.querySelector('[data-section="bare"] .desk-sidebar-heading')).toBeNull()
    expect(document.querySelector('[data-as-written]')).toBeNull()
  })
})

describe('a sidebar heading’s case (controls.css)', () => {
  const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
  const decls = (selector: string) => rules.filter(rule => rule.selectors.includes(selector)).map(rule => rule.decls)

  it('is small capitals by default', () => {
    const [heading] = decls('.desk-sidebar-heading')
    expect(heading!.get('text-transform')).toBe('uppercase')
    expect(heading!.get('letter-spacing')).toBe('.08em')
  })

  it('is as written when marked, keeping the caption’s size, weight and colour', () => {
    const marked = decls('.desk-sidebar-heading[data-as-written]')
    expect(marked).toHaveLength(1)
    expect(marked[0]!.get('text-transform')).toBe('none')
    expect(marked[0]!.get('letter-spacing')).toBe('normal')
    for (const kept of ['font-size', 'font-weight', 'color']) expect(marked[0]!.has(kept)).toBe(false)
  })
})

/* One section per account, as Liberation Mail draws them: each folds away under its heading (desk#513). */
const ACCOUNTS: SidebarSection[] = [
  { id: 'places', label: 'Places', items: [{ id: 'inbox', label: 'Inbox' }, { id: 'drafts', label: 'Drafts' }] },
  { id: 'work', label: 'ada@work.example', asWritten: true, collapsible: true, items: [{ id: 'work-inbox', label: 'Inbox' }, { id: 'work-sent', label: 'Sent' }] },
  { id: 'home', label: 'ada@home.example', asWritten: true, collapsible: true, items: [{ id: 'home-inbox', label: 'Inbox' }] },
]

const fold = (section: string) => document.querySelector<HTMLButtonElement>(`[data-section="${section}"] .desk-sidebar-heading button`)
const list = (section: string) => document.querySelector<HTMLElement>(`[data-section="${section}"] .desk-sidebar-items`)!
const folded = (section: string) => fold(section)!.getAttribute('aria-expanded') === 'false'
const item = (id: string) => document.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)!
const changing = (id: string, more: Partial<SidebarSection>) => ACCOUNTS.map(section => (section.id === id ? { ...section, ...more } : section))

function mail(sections = ACCOUNTS, value = 'inbox', onChange: (id: string) => void = () => {}) {
  return render(<Sidebar label="Mailboxes" sections={sections} value={value} onChange={onChange} />)
}

describe('a sidebar section that folds (desk#513)', () => {
  it('is opt-in: a section not marked collapsible keeps a plain heading, and its items always show', () => {
    mail()
    expect(fold('places')).toBeNull()
    expect(heading('places')!.textContent).toBe('Places')
    expect(list('places').hasAttribute('inert')).toBe(false)
    expect(document.querySelector('[data-section="places"]')!.hasAttribute('data-folded')).toBe(false)
  })

  it('makes its heading a disclosure button, open by default, controlling the list it folds', () => {
    mail()
    const button = fold('work')!
    expect(button.getAttribute('type')).toBe('button')
    expect(heading('work')!.firstElementChild).toBe(button) // as llms.txt tells code that measures headings (desk#518)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.textContent).toContain('ada@work.example')
    const controlled = document.getElementById(button.getAttribute('aria-controls')!)
    expect(controlled).toBe(list('work'))
    expect(controlled!.contains(item('work-inbox'))).toBe(true)
  })

  it('draws Desk’s disclosure caret in the button, not a glyph of its own', () => {
    mail()
    const caret = fold('work')!.querySelector('.desk-disclosure-caret')
    expect(caret).not.toBeNull()
    expect(caret!.getAttribute('aria-hidden')).toBe('true')
    expect(caret!.textContent).toBe('')
  })

  it('folds and unfolds on a click, its items then out of reach', () => {
    mail()
    fireEvent.click(fold('work')!)
    expect(folded('work')).toBe(true)
    expect(list('work').hasAttribute('inert')).toBe(true)
    expect(document.querySelector('[data-section="work"]')!.hasAttribute('data-folded')).toBe(true)
    fireEvent.click(fold('work')!)
    expect(folded('work')).toBe(false)
    expect(list('work').hasAttribute('inert')).toBe(false)
  })

  it.each([['Space', ' '], ['Enter', '{Enter}']])('toggles on %s', async (_, key) => {
    const user = userEvent.setup()
    mail()
    fold('work')!.focus()
    await user.keyboard(key)
    expect(folded('work')).toBe(true)
    await user.keyboard(key)
    expect(folded('work')).toBe(false)
  })

  it('folds on Left and unfolds on Right while the heading has focus, each only one way', () => {
    mail()
    const button = fold('work')!
    button.focus()
    fireEvent.keyDown(button, { key: 'ArrowLeft' })
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(button, { key: 'ArrowLeft' })
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(button, { key: 'ArrowRight' })
    expect(folded('work')).toBe(false)
    fireEvent.keyDown(button, { key: 'ArrowRight' })
    expect(folded('work')).toBe(false)
    expect(document.activeElement).toBe(button)
  })

  // The keys follow the line, as a tree's do (desk#599): in right to left the section's contents run left, so Right folds.
  it('folds on Right and unfolds on Left in a right-to-left subtree, each only one way', () => {
    render(<div dir="rtl"><Sidebar label="Mailboxes" sections={ACCOUNTS} value="inbox" onChange={() => {}} /></div>)
    const button = fold('work')!
    button.focus()
    fireEvent.keyDown(button, { key: 'ArrowRight' })
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(button, { key: 'ArrowRight' })
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(button, { key: 'ArrowLeft' })
    expect(folded('work')).toBe(false)
    fireEvent.keyDown(button, { key: 'ArrowLeft' })
    expect(folded('work')).toBe(false)
    expect(document.activeElement).toBe(button)
  })

  it('reads the direction at the heading, so a left-to-right subtree in a right-to-left page folds on Left', () => {
    render(<div dir="rtl"><div dir="ltr"><Sidebar label="Mailboxes" sections={ACCOUNTS} value="inbox" onChange={() => {}} /></div></div>)
    fireEvent.keyDown(fold('work')!, { key: 'ArrowLeft' })
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(fold('work')!, { key: 'ArrowRight' })
    expect(folded('work')).toBe(false)
  })

  it('follows a dir changed after it drew, as the key is pressed', () => {
    const { container } = render(<div dir="ltr"><Sidebar label="Mailboxes" sections={ACCOUNTS} value="inbox" onChange={() => {}} /></div>)
    ;(container.firstElementChild as HTMLElement).dir = 'rtl'
    fireEvent.keyDown(fold('work')!, { key: 'ArrowRight' })
    expect(folded('work')).toBe(true)
  })

  it('leaves Left and Right with a modifier held to the host and system (HIG §9)', () => {
    mail()
    fireEvent.keyDown(fold('work')!, { key: 'ArrowLeft', altKey: true })
    fireEvent.keyDown(fold('work')!, { key: 'ArrowLeft', metaKey: true })
    expect(folded('work')).toBe(false)
  })

  it('starts folded with defaultCollapsed', () => {
    mail(changing('work', { defaultCollapsed: true }))
    expect(folded('work')).toBe(true)
    expect(folded('home')).toBe(false)
  })

  it('tells the app when it folds, uncontrolled too', () => {
    const onCollapsedChange = vi.fn()
    mail(changing('work', { onCollapsedChange }))
    fireEvent.click(fold('work')!)
    expect(onCollapsedChange).toHaveBeenLastCalledWith(true)
    fireEvent.click(fold('work')!)
    expect(onCollapsedChange).toHaveBeenLastCalledWith(false)
  })

  it('is controlled by collapsed: it asks, and folds only when told', () => {
    const onCollapsedChange = vi.fn()
    const { rerender } = mail(changing('work', { collapsed: false, onCollapsedChange }))
    fireEvent.click(fold('work')!)
    expect(onCollapsedChange).toHaveBeenCalledWith(true)
    expect(folded('work')).toBe(false)
    rerender(<Sidebar label="Mailboxes" sections={changing('work', { collapsed: true, onCollapsedChange })} value="inbox" onChange={() => {}} />)
    expect(folded('work')).toBe(true)
    fireEvent.keyDown(fold('work')!, { key: 'ArrowRight' })
    expect(onCollapsedChange).toHaveBeenLastCalledWith(false)
    expect(folded('work')).toBe(true)
  })

  it('remembers the fold under its key, in the desk’s storage scheme, and opens as it was left', () => {
    mail(changing('work', { remember: 'mail.work' }))
    fireEvent.click(fold('work')!)
    // In the words earlier versions wrote and read, so a fold kept by one still opens as left in the other.
    expect(localStorage.getItem('desk.sidebar.mail.work')).toBe('folded')
    cleanup()
    mail(changing('work', { remember: 'mail.work' }))
    expect(folded('work')).toBe(true)
    fireEvent.click(fold('work')!)
    expect(localStorage.getItem('desk.sidebar.mail.work')).toBe('open')
    cleanup()
    mail(changing('work', { remember: 'mail.work', defaultCollapsed: true }))
    expect(folded('work')).toBe(false)
  })

  it('remembers nothing without a key', () => {
    mail()
    fireEvent.click(fold('work')!)
    expect(localStorage.length).toBe(0)
  })

  it('reads storage that holds nothing usable as no memory: the default stands', () => {
    localStorage.setItem('desk.sidebar.mail.work', 'banana')
    mail(changing('work', { remember: 'mail.work', defaultCollapsed: true }))
    expect(folded('work')).toBe(true)
  })

  it('shows its summary beside the heading only while folded, in the heading’s button before the chevron', () => {
    mail(changing('work', { summary: <span data-testid="unread">3</span> }))
    expect(document.querySelector('[data-testid="unread"]')).toBeNull()
    fireEvent.click(fold('work')!)
    const summary = document.querySelector('[data-testid="unread"]')!
    // In the button, so the selected tint of a heading holding the chosen item covers it, and the chevron ends the line.
    expect(fold('work')!.contains(summary)).toBe(true)
    expect(fold('work')!.lastElementChild!.classList.contains('desk-disclosure-caret')).toBe(true)
    fireEvent.click(fold('work')!)
    expect(document.querySelector('[data-testid="unread"]')).toBeNull()
  })

  it('reads a count in its summary in words, as the docs show it (HIG §6)', () => {
    mail(changing('work', { defaultCollapsed: true, summary: <span role="img" aria-label="3 unread">3</span> }))
    expect(screen.getByRole('button', { name: /^ada@work\.example\s*3 unread$/ })).toBe(fold('work'))
  })

  it('needs a heading to fold: a collapsible section with no label just shows its items', () => {
    render(<Sidebar label="Mailboxes" sections={[{ id: 'bare', collapsible: true, defaultCollapsed: true, items: [{ id: 'inbox', label: 'Inbox' }] }]} value="inbox" onChange={() => {}} />)
    expect(document.querySelector('[data-section="bare"] button.desk-sidebar-item')).not.toBeNull()
    expect(document.querySelector('[data-section="bare"] .desk-sidebar-heading')).toBeNull()
    expect(list('bare').hasAttribute('inert')).toBe(false)
  })

  it('stays open when controlled with no onCollapsedChange: a click asks no one, and nothing folds', () => {
    mail(changing('work', { collapsed: false }))
    fireEvent.click(fold('work')!)
    expect(folded('work')).toBe(false)
  })

  it('neither reads nor writes its memory while the app holds the state', () => {
    localStorage.setItem('desk.sidebar.mail.work', 'folded')
    mail(changing('work', { collapsed: false, remember: 'mail.work', onCollapsedChange: () => {} }))
    expect(folded('work')).toBe(false)
    fireEvent.click(fold('work')!)
    expect(localStorage.getItem('desk.sidebar.mail.work')).toBe('folded')
  })

  it('takes focus to its heading when it folds over the focused item, never leaving it in the inert rows', () => {
    const { rerender } = mail(changing('work', { collapsed: false }), 'work-sent')
    act(() => item('work-sent').focus())
    rerender(<Sidebar label="Mailboxes" sections={changing('work', { collapsed: true })} value="work-sent" onChange={() => {}} />)
    expect(document.activeElement).toBe(fold('work'))
  })

  it('takes focus to its heading when a click folds it with focus still in its rows (Safari does not focus a clicked button)', () => {
    mail(ACCOUNTS, 'work-sent')
    act(() => item('work-sent').focus())
    fireEvent.click(fold('work')!)
    expect(document.activeElement).toBe(fold('work'))
  })
})

describe('moving over a sidebar with folded sections (desk#513)', () => {
  it('skips a folded section’s items going down and up', () => {
    const onChange = vi.fn()
    mail(changing('work', { defaultCollapsed: true }), 'drafts', onChange)
    fireEvent.keyDown(item('drafts'), { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('home-inbox')
    cleanup()
    mail(changing('work', { defaultCollapsed: true }), 'home-inbox', onChange)
    fireEvent.keyDown(item('home-inbox'), { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith('drafts')
  })

  it('skips them for Home and End too', () => {
    const onChange = vi.fn()
    mail(changing('home', { defaultCollapsed: true }), 'inbox', onChange)
    fireEvent.keyDown(item('inbox'), { key: 'End' })
    expect(onChange).toHaveBeenLastCalledWith('work-sent')
    cleanup()
    mail(changing('places', { collapsible: true, defaultCollapsed: true }), 'home-inbox', onChange)
    fireEvent.keyDown(item('home-inbox'), { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith('work-inbox')
  })

  it('moves from a heading into its own items, or past them when it is folded', () => {
    const onChange = vi.fn()
    mail(ACCOUNTS, 'inbox', onChange)
    fireEvent.keyDown(fold('work')!, { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('work-inbox')
    fireEvent.click(fold('work')!)
    fireEvent.keyDown(fold('work')!, { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('home-inbox')
    fireEvent.keyDown(fold('work')!, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith('drafts')
  })

  it('focuses the item it moves to, so the walk carries on from there', () => {
    mail(changing('work', { defaultCollapsed: true }), 'drafts', () => {})
    fireEvent.keyDown(item('drafts'), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(item('home-inbox'))
  })
})

describe('the chosen item in a folded section (desk#513)', () => {
  it('stays chosen: folding never changes the value', () => {
    const onChange = vi.fn()
    mail(ACCOUNTS, 'work-sent', onChange)
    fireEvent.click(fold('work')!)
    expect(onChange).not.toHaveBeenCalled()
    expect(item('work-sent').getAttribute('aria-current')).toBe('page')
  })

  it('marks the heading as holding it, in words too, and only while folded', () => {
    mail(ACCOUNTS, 'work-sent')
    expect(fold('work')!.hasAttribute('data-holds-current')).toBe(false)
    fireEvent.click(fold('work')!)
    expect(fold('work')!.hasAttribute('data-holds-current')).toBe(true)
    expect(fold('work')!.getAttribute('aria-description')).toContain('Sent')
    expect(fold('home')!.hasAttribute('data-holds-current')).toBe(false)
    fireEvent.click(fold('work')!)
    expect(fold('work')!.hasAttribute('data-holds-current')).toBe(false)
    expect(fold('work')!.hasAttribute('aria-description')).toBe(false)
  })

  it('makes that heading the list’s tab stop, as the chosen item was', () => {
    mail(ACCOUNTS, 'work-sent')
    fireEvent.click(fold('work')!)
    const stops = [...document.querySelectorAll<HTMLElement>('.desk-sidebar button')].filter(button => button.tabIndex === 0)
    expect(stops).toContain(fold('work'))
    expect(stops).not.toContain(item('work-sent'))
  })

  it('moves on from the heading holding it with the arrows', () => {
    const onChange = vi.fn()
    mail(ACCOUNTS, 'work-sent', onChange)
    fireEvent.click(fold('work')!)
    act(() => fold('work')!.focus())
    fireEvent.keyDown(fold('work')!, { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('home-inbox')
  })
})

describe('a folding heading’s chevron and motion (controls.css, looks.css)', () => {
  const rules = parse([
    { part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') },
    { part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') },
  ])
  const find = (selector: string, name: string) => rules.filter(rule => rule.selectors.includes(selector) && rule.decls.has(name))
  const plain = (selector: string, name: string) => find(selector, name).filter(rule => rule.at.length === 0)

  it('insets the heading by the spacing scale, its words as far from the first item as a plain heading’s (HIG §2)', () => {
    expect(plain('.desk-sidebar-fold', 'padding')[0]?.decls.get('padding')).toBe('var(--desk-space-1) var(--desk-space-2)')
    expect(plain('.desk-sidebar-heading', 'margin')[0]?.decls.get('margin')).toBe('0 0 var(--desk-space-1)')
    expect(plain('.desk-sidebar-heading[data-collapsible]', 'margin-bottom')[0]?.decls.get('margin-bottom')).toBe('0')
  })

  it('hides the chevron on a Mac until the heading is hovered or focused', () => {
    expect(plain('.desk-sidebar-fold .desk-disclosure-caret', 'opacity')[0]?.decls.get('opacity')).toBe('0')
    expect(plain('.desk-sidebar-heading:hover .desk-disclosure-caret', 'opacity')[0]?.decls.get('opacity')).toBe('1')
    expect(plain('.desk-sidebar-fold:focus-visible .desk-disclosure-caret', 'opacity')[0]?.decls.get('opacity')).toBe('1')
  })

  it.each(['gnome', 'windows'])('always shows it in the %s look', look => {
    const shown = plain(`[data-look="${look}"] .desk-sidebar-fold .desk-disclosure-caret`, 'opacity')
    expect(shown[0]?.part).toBe('looks')
    expect(shown[0]?.decls.get('opacity')).toBe('1')
  })

  it('always shows it where there is no hover, on a touch screen (HIG §9)', () => {
    const coarse = find('.desk-sidebar-fold .desk-disclosure-caret', 'opacity').filter(rule => rule.at.some(at => at.includes('pointer: coarse')))
    expect(coarse[0]?.decls.get('opacity')).toBe('1')
  })

  it('turns the caret as Disclosure’s does when open', () => {
    expect(plain('.desk-sidebar-fold[aria-expanded="true"] .desk-disclosure-caret', 'transform')[0]?.decls.get('transform')).toBe('rotate(45deg)')
  })

  it('folds over the HIG’s appearing time, 180–240 ms, on the one easing curve', () => {
    const transition = plain('.desk-sidebar-items', 'transition')[0]?.decls.get('transition') ?? ''
    // The appearing time is a token (desk#611): read it from tokens.css.
    const appear = /--desk-duration-appear:\s*([^;]+);/.exec(readFileSync('src/css/tokens.css', 'utf8'))?.[1] ?? ''
    expect(transition).toContain('var(--desk-duration-appear)')
    const ms = [...transition.replaceAll('var(--desk-duration-appear)', appear).matchAll(/(\d*\.?\d+)(ms|s)\b/g)].map(([, n, unit]) => Number(n) * (unit === 's' ? 1000 : 1))
    expect(ms.length).toBeGreaterThan(0)
    for (const each of ms) {
      expect(each).toBeGreaterThanOrEqual(180)
      expect(each).toBeLessThanOrEqual(240)
    }
    expect(transition).toContain('var(--desk-ease)')
  })

  it('folds with no movement under reduced motion', () => {
    const reduced = find('.desk-sidebar-items', 'transition').filter(rule => rule.at.some(at => at.includes('prefers-reduced-motion: reduce')))
    expect(reduced[0]?.decls.get('transition')).toBe('none')
  })

  it('hides a folded section’s items from sight, not just from the keyboard', () => {
    const hidden = plain('.desk-sidebar-section[data-folded] .desk-sidebar-items', 'visibility')
    expect(hidden[0]?.decls.get('visibility')).toBe('hidden')
  })
})

/** The value the cascade gives an element, from its own rules, else its parent's (for an inherited property, or one set to inherit). */
const cascaded = (rules: readonly Rule[], element: Element | null, name: string, inherited: boolean): string | undefined => {
  if (!element) return undefined
  const value = winner(rules, element, name)?.decls.get(name)
  if (value !== undefined && value !== 'inherit') return value
  return inherited || value === 'inherit' ? cascaded(rules, element.parentElement, name, inherited) : undefined
}

describe('a sidebar’s icon column (desk#666)', () => {
  const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }]).filter(rule => !rule.at.length)
  // jsdom has no layout. Check the column inherited by every row, including one without a picture.
  const column = (element: Element) => cascaded(rules, element, '--desk-sidebar-portrait', true)
  const glyph = <svg role="img" width="16" height="16" />

  it.each([
    ['an image icon', <img alt="" src="inbox.svg" width="16" height="16" />],
    ['an emoji', <span role="img" aria-label="Inbox">📥</span>],
    ['a text glyph', '📥'],
    ['an SVG', glyph],
  ] as const)('keeps the whole section compact for %s', (_, icon) => {
    mail([{ id: 'mail', items: [
      { id: 'inbox', label: 'Inbox', icon, badge: 3 },
      { id: 'wide', label: 'Wider label', icon: glyph },
      { id: 'news', label: 'News' },
    ] }])
    const slot = item('inbox').querySelector('.desk-sidebar-icon')
    expect(column(item('wide'))).toBeUndefined()
    expect(cascaded(rules, slot, 'width', false)).toContain('var(--desk-space-4)')
    expect(cascaded(rules, slot, 'min-inline-size', false)).not.toBe('min-content')
    expect(cascaded(rules, item('inbox'), '--desk-sidebar-selection', true)).toBeUndefined()
    expect(cascaded(rules, screen.getByText('3'), 'background', false)).toContain('var(--desk-ink)')
  })

  it.each([
    ['initials', <span data-avatar style={{ width: 24, height: 24, fontSize: 10 }}>WM</span>],
    ['a photo', <img data-avatar alt="" width="24" height="24" />],
    ['a decorative avatar', <span className="desk-avatar" data-size="small" role="img" aria-label="Wren Mills">WM</span>],
  ] as const)('aligns the section with %s and reads the name only once', (_, icon) => {
    mail([
      { id: 'mail', items: [{ id: 'inbox', label: 'Inbox', icon: glyph }] },
      { id: 'people', items: [
        { id: 'wren', label: 'Wren Mills', icon },
        { id: 'team', label: 'Team', icon: glyph, badge: 3 },
        { id: 'alex', label: 'Alex' },
      ] },
    ], 'wren')
    const row = screen.getByRole('button', { name: 'Wren Mills' })
    const slot = row.querySelector('.desk-sidebar-icon')
    expect(slot?.getAttribute('aria-hidden')).toBe('true')
    expect(column(row)).toContain('var(--desk-space-5)')
    expect(column(row)).toContain('var(--desk-text-scale)')
    expect(column(item('team'))).toBe(column(row))
    expect(column(item('alex'))).toBe(column(row))
    expect(column(item('inbox'))).toBeUndefined()
    expect(cascaded(rules, slot, 'width', false)).toContain('var(--desk-sidebar-portrait,')
    expect(cascaded(rules, row, 'gap', false)).toBe('var(--desk-space-2)')
    expect(cascaded(rules, screen.getByText('3'), 'background', false)).toBe('none')
    const selection = cascaded(rules, row, '--desk-sidebar-selection', true)
    expect(selection).toContain('color-mix(in srgb, var(--desk-accent)')
    expect(selection).toContain('var(--desk-surface)')
    expect(cascaded(rules, row, '--desk-sidebar-selected-weight', true)).toBe('var(--desk-weight-title)')
  })

  it('keeps wide initials inside the picture column at larger text sizes', () => {
    const icon = <span data-avatar style={{ width: 24, height: 24 }}>WW</span>
    mail([{ id: 'people', items: [{ id: 'will', label: 'Will West', icon }] }], 'will')
    const slot = item('will').querySelector('.desk-sidebar-icon')
    expect(cascaded(rules, slot, 'overflow', false)).toBe('hidden')
  })
})

/* A foldable heading's name wraps as a plain heading's does, whole, never cut with an ellipsis (desk#518). */
describe('a folding heading’s name (controls.css, looks.css)', () => {
  const rules = parse([
    { part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') },
    { part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') },
  ]).filter(rule => rule.at.length === 0)
  const drawn = (element: Element | null, name: string, inherited: boolean) => cascaded(rules, element, name, inherited)

  it.each([false, true])('wraps and keeps the whole name, as a plain heading does (asWritten %s)', asWritten => {
    render(
      <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={[
        { id: 'plain', label: 'someone.example@longaccountname.example', asWritten, items: [{ id: 'inbox', label: 'Inbox' }] },
        { id: 'folds', label: 'someone.example@longaccountname.example', asWritten, collapsible: true, items: [{ id: 'sent', label: 'Sent' }] },
      ]} />,
    )
    const plain = heading('plain')
    const label = document.querySelector('[data-section="folds"] .desk-sidebar-fold-label')
    expect(label).not.toBeNull()
    expect(drawn(label, 'white-space', true)).toBe(drawn(plain, 'white-space', true))
    expect(drawn(label, 'text-overflow', false)).toBe(drawn(plain, 'text-overflow', false))
    expect(drawn(label, 'overflow', false)).toBe(drawn(plain, 'overflow', false))
    expect(drawn(label, 'text-transform', true)).toBe(drawn(plain, 'text-transform', true))
    expect(drawn(label, 'overflow-wrap', true)).toBe(drawn(plain, 'overflow-wrap', true))
  })

  it('breaks a name with no spaces, an address, rather than running it past the list', () => {
    draw()
    expect(drawn(heading('work'), 'overflow-wrap', true)).toBe('anywhere')
  })

  it('keeps the chevron by the first line, the one flex line centred in a heading a finger tall', () => {
    const fold = rules.find(rule => rule.selectors.includes('.desk-sidebar-fold') && rule.decls.has('display'))!.decls
    expect(fold.get('align-items')).toBe('baseline')
    expect(fold.get('flex-wrap')).toBe('wrap')
    expect(fold.get('align-content')).toBe('center')
  })
})

/* A heading is a title, and titles are semibold (HIG §2 Typography, desk#502): in every look, plain or folding. */
describe('a sidebar heading’s weight (desk.css)', () => {
  /** A `font` shorthand sets the weight too: its own, else normal; `inherit` passes the parent's on. */
  const shorthand = (font: string) => font === 'inherit' ? 'inherit' : font.match(/^(?:italic\s+)?(var\(--desk-weight-[\w-]+\)|\d{3}|bold|normal)\s/)?.[1] ?? 'normal'
  // jsdom leaves out the browser's own rule that a button's font is not its parent's: put first, any rule of Desk's beats it.
  const rules = parse([{ part: 'browser', css: ':where(button) { font-weight: normal }' }, ...PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))])
    .filter(rule => rule.at.length === 0)
    .map(rule => {
      const font = rule.decls.get('font')
      // Of the two in one rule, the one written later wins.
      const keys = [...rule.decls.keys()]
      if (font === undefined || keys.indexOf('font-weight') > keys.indexOf('font')) return rule
      return { ...rule, decls: new Map([...rule.decls, ['font-weight', shorthand(font)]]) }
    })
  /** The weight the cascade draws an element in: its own rules', else its parent's, as font-weight inherits. */
  const weight = (element: Element | null) => cascaded(rules, element, 'font-weight', true)
  const SEMIBOLD = ['600', 'var(--desk-weight-title)']

  it.each(['mac', 'gnome', 'windows'])('is semibold in the %s look, plain or folding, as written or not', look => {
    render(
      <div data-look={look}>
        <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={[
          { id: 'plain', label: 'Places', items: [{ id: 'inbox', label: 'Inbox' }] },
          { id: 'written', label: 'ada@example.com', asWritten: true, items: [{ id: 'sent', label: 'Sent' }] },
          { id: 'folds', label: 'ada@work.example', asWritten: true, collapsible: true, items: [{ id: 'work', label: 'Inbox' }] },
          { id: 'folds-caps', label: 'Folders', collapsible: true, items: [{ id: 'archive', label: 'Archive' }] },
        ]} />
      </div>,
    )
    for (const section of ['plain', 'written', 'folds', 'folds-caps']) expect(SEMIBOLD, section).toContain(weight(heading(section)))
    for (const section of ['folds', 'folds-caps']) {
      const label = document.querySelector(`[data-section="${section}"] .desk-sidebar-fold-label`)
      expect(label).not.toBeNull()
      expect(SEMIBOLD, section).toContain(weight(label))
    }
  })
})

/* An address in a heading breaks where it reads apart, after the @ and before each dot, not mid-word (desk#562). */
describe('an address in a sidebar heading', () => {
  /** The name's text, a | where the line may break: the <wbr>s in the element that holds it. */
  const breaks = (section: string) => {
    const name = document.querySelector(`[data-section="${section}"] .desk-sidebar-fold-label`) ?? heading(section)!.firstElementChild!
    return [...name.childNodes].map(node => (node.nodeName === 'WBR' ? '|' : node.nodeType === Node.TEXT_NODE ? node.textContent : `<${node.nodeName}>`)).join('')
  }
  const drawHeadings = (labels: readonly string[], more: Partial<SidebarSection> = {}) =>
    render(
      <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={labels.map((label, index) => (
        { id: `s${index}`, label, asWritten: true, ...more, items: [{ id: index === 0 ? 'inbox' : `i${index}`, label: 'Inbox' }] }
      ))} />,
    )

  it.each([false, true])('may break after the @ and before each dot, its text unchanged (collapsible %s)', collapsible => {
    drawHeadings(['robin.kim@longaccountname.example.com'], { collapsible })
    expect(breaks('s0')).toBe('robin|.kim@|longaccountname|.example|.com')
    expect(heading('s0')!.textContent).toBe('robin.kim@longaccountname.example.com')
  })

  it('keeps a folding heading’s name and its summary as they were', () => {
    render(
      <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={[
        { id: 'work', label: 'robin.kim@work.example', asWritten: true, collapsible: true, defaultCollapsed: true,
          summary: <span role="img" aria-label="3 unread">3</span>, items: [{ id: 'sent', label: 'Sent' }] },
      ]} />,
    )
    expect(breaks('work')).toBe('robin|.kim@|work|.example')
    // jsdom lays out no boxes, so it puts no space between the name and the summary, as a browser does between flex items.
    expect(screen.getByRole('button', { name: /^robin\.kim@work\.example ?3 unread$/ })).toBe(fold('work'))
  })

  it('breaks only inside the address in a heading that says more', () => {
    drawHeadings(['Mail for alex@example.com', 'Shared with alex@example.com.'])
    expect(breaks('s0')).toBe('Mail for alex@|example|.com')
    expect(breaks('s1')).toBe('Shared with alex@|example|.com.')
    expect(heading('s1')!.textContent).toBe('Shared with alex@example.com.')
  })

  it.each([
    ['alex@.example.com', 'alex@|.example|.com'],
    ['.alex@example.com', '.alex@|example|.com'],
    ['alex@example..com', 'alex@|example|.|.com'],
    ['  alex@example.com\t and\u00a0 robin@example.org ', '  alex@|example|.com\t and\u00a0 robin@|example|.org '],
  ])('breaks %j once at each place, its spacing as it was', (label, marked) => {
    drawHeadings([label])
    expect(breaks('s0')).toBe(marked)
    expect(heading('s0')!.textContent).toBe(label)
  })

  it.each(['Places', 'Version 1.2', 'Notes.app', 'Sales @ Example', '@team', '@team.example', 'alex@', 'alex@robin@example.com', 'e.g. this'])('leaves %j as it is', label => {
    drawHeadings([label])
    expect(heading('s0')!.querySelector('wbr')).toBeNull()
    expect(breaks('s0')).toBe(label)
  })
})
