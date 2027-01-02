import { useId, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { lineKey } from './direction.js'

/*
 * A phone app's main places (desk#617): Mail's Inbox, Flagged, Outbox and Settings, in a capsule floating over the
 * content at the bottom, clear of the home bar; where the window is wide (an open folding phone, a tablet) a rail at
 * its inline start.
 *
 * NAVIGATION, NOT TABS. Each place is a whole screen of the app, not a view under a strip: ARIA's tab pattern wants a
 * tabpanel the tabs name, and there is none here. So it is what Sidebar is, a <nav> with a list of buttons and the
 * current one `aria-current="page"`: a screen reader says "Mail, navigation, list, 4 items", then "Inbox, current
 * page". A `Tabs` strip switches a view beneath it inside one screen; this switches the screen.
 *
 * ONE TAB STOP, the arrows along it (HIG §9, as the dock and the sidebar are), on the current place. The arrows move
 * the focus and choose nothing, and Return or Space (the button's own) chooses: a place is a whole screen, which the
 * arrows would otherwise open one after another on the way to the one wanted. Left and Right follow the line, swapped
 * in right to left; Up and Down, Home and End are the list's order, so the same keys work on the bar and the rail.
 *
 * A COUNT is drawn over the icon, at most "99+", and never at 0. It is read after the name (its `aria-describedby`),
 * so the name stays the place's alone: the name a voice command or a host's assistant uses doesn't change with the
 * count (HIG §6, Labels make your app drivable). Read in the app's words, `countLabel(count)` ("Outbox, 120 waiting to
 * send"): Desk has no words of its own for what is counted, in English or any language, so without them the number
 * alone is read, as the Dock reads a badge (Dock.tsx, Badge).
 *
 * The bar or the rail: `layout`, 'auto' by a media query at 600px (stylesheet), or 'bar' or 'rail' whatever the width.
 *
 * WHERE IT GOES: after the content it switches, so Tab reaches it last; in a Desk window, inside the window, whose
 * sheets then cover it (outside, it is over them: fixed, above the window's layer).
 */

export interface TabBarItem {
  readonly id: string
  /** The place's name, short: one word where it can be. Shown under the icon, cut with an ellipsis on the bar if it must be. */
  readonly label: string
  /** A picture of the place, drawn at 24px in the label's colour (`currentColor`), decorative: the label names it. */
  readonly icon: ReactNode
  /** How many things wait there (unread, to send). Drawn over the icon, as "99+" past 99; none at 0. */
  readonly count?: number
  /**
   * The count in the app's words, read after the name: `n => \`${n} unread\``, given the whole number (120, not 99+).
   * Without it the number alone is read: Desk has no English, or any, default.
   */
  readonly countLabel?: (count: number) => string
}

/** A bar at the bottom, a rail at the inline start, or 'auto': the rail from 600px wide. */
export type TabBarLayout = 'auto' | 'bar' | 'rail'

export interface TabBarProps {
  /** The accessible name of the navigation, usually the app's: "Mail". */
  readonly label: string
  /** The places, two to five: more than fit on a phone's bar want a Sidebar. */
  readonly items: readonly TabBarItem[]
  /** The current place's id. */
  readonly value: string
  /** Called with the place chosen, the current one too, which an app may take back to its top, as iOS does. */
  readonly onChange: (id: string) => void
  /** 'bar' or 'rail' whatever the width; 'auto' (the default) a rail from 600px wide. */
  readonly layout?: TabBarLayout
  readonly className?: string
}

/** What is drawn for a count: none for 0 or less, or what isn't a count; 99+ past 99. */
const shown = (count: number | undefined) =>
  count === undefined || !Number.isFinite(count) || count < 1 ? undefined : count > 99 ? '99+' : String(Math.floor(count))

export function TabBar({ label, items, value, onChange, layout = 'auto', className }: TabBarProps) {
  const id = useId()
  const nav = useRef<HTMLElement>(null)
  const stop = Math.max(0, items.findIndex(item => item.id === value))

  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...(nav.current?.querySelectorAll<HTMLButtonElement>('.desk-tab-bar-item') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    const key = lineKey(event) ?? event.key
    const next =
      key === 'end' || key === 'ArrowDown' ? buttons[(at + 1) % buttons.length]
      : key === 'start' || key === 'ArrowUp' ? buttons[(at - 1 + buttons.length) % buttons.length]
      : key === 'Home' ? buttons[0]
      : key === 'End' ? buttons.at(-1)
      : undefined
    if (!next) return
    event.preventDefault()
    next.focus()
  }

  return (
    <nav
      ref={nav}
      className={['desk-tab-bar', className].filter(Boolean).join(' ')}
      aria-label={label}
      data-layout={layout}
      onKeyDown={move}
    >
      <ul className="desk-tab-bar-items">
        {items.map((item, index) => {
          const count = shown(item.count)
          const words = `${id}-${index}-count`
          return (
            <li key={item.id}>
              <button
                type="button"
                className="desk-tab-bar-item"
                data-item={item.id}
                aria-current={item.id === value ? 'page' : undefined}
                aria-describedby={count ? words : undefined}
                tabIndex={index === stop ? 0 : -1}
                onClick={() => onChange(item.id)}
              >
                <span className="desk-tab-bar-icon" aria-hidden="true">
                  {item.icon}
                  {/* Left to right in any script, or right to left draws 99+ as +99. */}
                  {count && <span className="desk-tab-bar-badge"><bdi dir="ltr">{count}</bdi></span>}
                </span>
                <span className="desk-tab-bar-label" dir="auto">
                  {item.label}
                </span>
                {count && (
                  <span id={words} hidden>
                    {item.countLabel ? item.countLabel(Math.floor(item.count!)) : Math.floor(item.count!)}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
