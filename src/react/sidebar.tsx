import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { recalled, remember, useStorageScope } from './context.js'
import { lineKey } from './direction.js'

/*
 * A source list: the places inside a window. It is navigation, not a menu, so
 * the chosen item is marked `aria-current` and stays chosen.
 *
 * A SECTION MAY FOLD AWAY UNDER ITS HEADING (desk#513), as a Mac's Finder and Mail sidebars do, when there are many
 * of them: one per account. Its heading is then a disclosure button. Folded, its items stay mounted but out of reach
 * (`inert`), and the arrow keys walk past them. Folding the section that holds the chosen item never changes the
 * value: the page beside the list still shows that place, so the heading is marked as holding it, as a Mac's
 * sidebar marks the folded row over the selection, and becomes the list's tab stop in the item's place.
 */

export interface SidebarItem {
  readonly id: string
  readonly label: string
  /**
   * A 16px icon or a 24px avatar. Both are decorative since `label` names the place. Sidebar recognises an
   * avatar by `.desk-avatar` on the root element. For your own photo or initials, put `data-avatar` there.
   */
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  readonly disabled?: boolean
}

export interface SidebarSection {
  /** Also on the section as `data-section`, for an app's own styles. */
  readonly id: string
  /** The heading over the section's items, in small capitals unless `asWritten`. None, no heading. */
  readonly label?: string
  /**
   * The heading reads as written: no capitals, no tracking, still the caption's size, weight and muted colour.
   * Capitals are for short labels (HIG §2 Typography); use this for a name the app doesn't choose, such as an account's
   * or a folder's. Default false.
   */
  readonly asWritten?: boolean
  readonly items: readonly SidebarItem[]
  /**
   * The section folds away under its heading, which becomes a disclosure button: a click, Space or Return toggles it,
   * and with the heading focused Left folds and Right unfolds, swapped where the heading reads right to left. Needs a
   * `label`. Default false.
   */
  readonly collapsible?: boolean
  /** Folded, when the app holds the state; with it, the section folds only when told, and asks by `onCollapsedChange`. */
  readonly collapsed?: boolean
  /** Folded at first, when the section holds its own state and remembers none. Default false. */
  readonly defaultCollapsed?: boolean
  /** Called with the fold asked for: the new state, controlled or not. */
  readonly onCollapsedChange?: (collapsed: boolean) => void
  /**
   * Remembers the fold in this browser under this key (in the desk's `storageScope`), so the section opens as it was
   * left. Only while the section holds its own state.
   */
  readonly remember?: string
  /**
   * Beside the heading while folded, and only then: what is folded away, said briefly, such as Mail's unread count. It
   * is drawn in the heading's button, before the chevron, so it is read with the heading's name; nothing in it may be a
   * control. A count is said in words too (HIG §6), as PageDots says its place: `<span role="img" aria-label="3 unread">3</span>`.
   */
  readonly summary?: ReactNode
}

export interface SidebarProps {
  readonly sections: readonly SidebarSection[]
  readonly value: string
  readonly onChange: (id: string) => void
  readonly label: string
  readonly footer?: ReactNode
  readonly className?: string
  /**
   * `true` when the list is shown on its own and choosing a place takes you away from it, as on a phone: the
   * arrow keys then only move between the items, and Enter or a click chooses one. Otherwise moving chooses.
   */
  readonly focusOnly?: boolean
}

/** A word that is an address: something, an @, something, with no spaces and no second @. */
const ADDRESS = /^[^\s@]+@[^\s@]+$/

/**
 * A heading's name, with a <wbr> after an address's @ and before each of its dots but one that ends it, so a name too long
 * for the list breaks where an address reads apart, not mid-word (desk#562); overflow-wrap: anywhere still breaks a
 * piece too long on its own. A <wbr> adds no text: the name's text, copied or read out, is unchanged. A name with no
 * address comes back as it is.
 */
function breakingAddresses(name: string): ReactNode {
  const words = name.split(/(\s+)/)
  if (!words.some(word => ADDRESS.test(word))) return name
  return words.flatMap((word, w) => {
    if (!ADDRESS.test(word)) return [word]
    // After the @ and before a dot with something after it: a dot that ends the word stays on its line.
    return word.split(/(?<=@)|(?=\..)/).flatMap((piece, p) => (p ? [<wbr key={`${w}.${p}`} />, piece] : [piece]))
  })
}

/** A section's remembered fold: true, false, or undefined for none (or anything storage holds that isn't one). */
function recall(scope: string, name: string | undefined): boolean | undefined {
  const stored = recalled(scope, 'sidebar', name)
  return stored === 'folded' ? true : stored === 'open' ? false : undefined
}

export function Sidebar({ sections, value, onChange, label, footer, className, focusOnly }: SidebarProps) {
  const nav = useRef<HTMLElement>(null)
  const ids = useId()
  const scope = useStorageScope()
  // Each section that holds its own fold, once it has been folded or unfolded here.
  const [own, setOwn] = useState<Readonly<Record<string, boolean>>>({})

  const folds = (section: SidebarSection) => !!section.label && !!section.collapsible
  const isFolded = (section: SidebarSection): boolean =>
    folds(section) && (section.collapsed ?? own[section.id] ?? recall(scope, section.remember) ?? section.defaultCollapsed ?? false)
  const setFolded = (section: SidebarSection, folded: boolean) => {
    if (folded === isFolded(section)) return
    if (section.collapsed === undefined) {
      setOwn(was => ({ ...was, [section.id]: folded }))
      remember(scope, 'sidebar', section.remember, folded ? 'folded' : 'open')
    }
    section.onCollapsedChange?.(folded)
  }

  // Folded over the focused item, by the app or by a click that left focus where it was (Safari): take focus to the
  // heading before the inert rows drop it to the page.
  useLayoutEffect(() => {
    const rows = document.activeElement?.closest('.desk-sidebar-items[inert]')
    if (rows && nav.current?.contains(rows)) rows.parentElement?.querySelector<HTMLElement>('.desk-sidebar-fold')?.focus()
  })

  const reachable = (section: SidebarSection) => (isFolded(section) ? [] : section.items.filter(item => !item.disabled))
  const items = sections.flatMap(reachable)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const keys = { ArrowDown: 1, ArrowUp: -1 } as const
    const delta = keys[event.key as keyof typeof keys]
    if (!delta && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    // From a heading, into its own items going down (past them when folded), and to those before it going up.
    const fromHeading = sections.findIndex(section => section.id === (event.target as HTMLElement).dataset?.fold)
    // Moving without choosing, it moves from the item that has focus, not the one chosen.
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.item
    const at = items.findIndex(item => item.id === (focusOnly && focused !== undefined ? focused : value))
    const next =
      event.key === 'Home' ? items[0]
      : event.key === 'End' ? items.at(-1)
      : fromHeading >= 0
        ? delta > 0 ? sections.slice(fromHeading).flatMap(reachable)[0] : sections.slice(0, fromHeading).flatMap(reachable).at(-1)
      : at < 0 ? (delta > 0 ? items[0] : items.at(-1))
      : items[(at + delta + items.length) % items.length]
    if (!next) return
    if (!focusOnly) onChange(next.id)
    nav.current?.querySelector<HTMLButtonElement>(`[data-item="${CSS.escape(next.id)}"]`)?.focus()
  }

  return (
    <nav ref={nav} className={['desk-sidebar', className].filter(Boolean).join(' ')} aria-label={label} onKeyDown={onKeyDown}>
      {sections.map((section, index) => {
        const folded = isFolded(section)
        const listId = `${ids}-${index}`
        const held = folded ? section.items.find(item => item.id === value) : undefined
        return (
          <div key={section.id} className="desk-sidebar-section" data-section={section.id} data-folded={folded || undefined}>
            {section.label && (
              <p className="desk-sidebar-heading" data-as-written={section.asWritten || undefined} data-collapsible={folds(section) || undefined}>
                {folds(section) ? (
                  <>
                    <button
                      type="button"
                      className="desk-sidebar-fold"
                      data-fold={section.id}
                      aria-expanded={!folded}
                      aria-controls={listId}
                      aria-description={held ? `Holds the chosen place, ${held.label}` : undefined}
                      data-holds-current={held ? true : undefined}
                      onClick={() => setFolded(section, !folded)}
                      onKeyDown={event => {
                        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                        const line = lineKey(event)
                        if (!line) return
                        event.preventDefault()
                        // Towards the line's start folds, as a tree's keys do: Right in right to left, read at the heading.
                        setFolded(section, line === 'start')
                      }}
                    >
                      <span className="desk-sidebar-fold-label" dir="auto">{breakingAddresses(section.label)}</span>
                      {folded && section.summary != null && <span className="desk-sidebar-summary">{section.summary}</span>}
                      <span className="desk-disclosure-caret" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  // Inline, so the heading keeps the list's direction, and with it its padding and alignment.
                  <span dir="auto">{breakingAddresses(section.label)}</span>
                )}
              </p>
            )}
            <div id={listId} className="desk-sidebar-items" inert={folded || undefined}>
              <ul>
                {section.items.map(item => {
                  const current = item.id === value
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-item={item.id}
                        className="desk-sidebar-item"
                        aria-current={current ? 'page' : undefined}
                        data-current={current || undefined}
                        disabled={item.disabled}
                        tabIndex={current && !folded ? 0 : -1}
                        onClick={() => onChange(item.id)}
                      >
                        {item.icon && <span className="desk-sidebar-icon" aria-hidden="true">{item.icon}</span>}
                        <span className="desk-sidebar-label" dir="auto">{item.label}</span>
                        {item.badge != null && <span className="desk-sidebar-badge">{item.badge}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        )
      })}
      {footer && <div className="desk-sidebar-footer">{footer}</div>}
    </nav>
  )
}
