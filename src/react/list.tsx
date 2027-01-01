import { useId, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { drawsSomething } from './appearance.js'

/*
 * AN INSET-GROUPED LIST FOR TOUCH LAYOUTS (desk#616): a phone's settings screen. Rows stand in a rounded card on the
 * recess, split by hairlines, with a quiet caption above and a note below; a row that opens something shows a chevron,
 * and a fact is a quiet label over its words. Table and Sidebar are a desktop's lists (28px rows); this one is a
 * finger's, 44px a row at the least, growing with its text.
 *
 * The keyboard is the HIG's for a list (§9 Keyboard): one tab stop, and Up, Down, Home and End between what can be
 * pressed in it, as Sidebar's `focusOnly` does on a phone: the rows that open something, which are real buttons and
 * links, and the controls in rows that open nothing. Return opens a row, Space presses its button or switch.
 */

export interface ListProps {
  /** Quiet words over the card, which name the group: "Connections". */
  readonly caption?: ReactNode
  /** A note under the card: what the rows above do, or what changing them means. Read with the list as its description. */
  readonly footer?: ReactNode
  /**
   * A rounded card on the recess, kept 16px from the sides (iOS's inset grouped, GNOME's boxed list). `false` draws the
   * rows edge to edge, with a rule above and below (Material's list). Default true.
   */
  readonly inset?: boolean
  /** The list's accessible name where there is no caption. */
  readonly label?: string
  /** ListRow and ListFact. */
  readonly children: ReactNode
  readonly className?: string
}

export interface ListRowProps {
  readonly title: ReactNode
  /** A second line, smaller and muted. At most one (HIG §6 Lists and tables). */
  readonly subtitle?: ReactNode
  /** An icon or an avatar before the words, 24 to 40px. Seen, not read: the title names the row. */
  readonly leading?: ReactNode
  /**
   * After the words: a control (a Toggle, a PopUpButton) in a row that opens nothing, or a badge. A control with no name
   * of its own is named by the row's title. In a row that opens something it is part of the row's button, so nothing
   * in it may be pressed.
   */
  readonly trailing?: ReactNode
  /** Muted words at the row's end, before the chevron: the value the row opens ("English", "Signed in"). */
  readonly detail?: ReactNode
  /** The row opens something: it is a button, the whole row the target, with a chevron at its end. */
  readonly onOpen?: () => void
  /**
   * The row opens a place: it is a link, with a chevron at its end. With `onOpen` too, a plain click or Return is
   * `onOpen`'s, for a router, and the link isn't followed; a click with a modifier or the middle button is the browser's.
   */
  readonly href?: string
  /** What the row opens is showing beside the list (a tablet's split view): marked, and `aria-current`. */
  readonly selected?: boolean
  /** Drawn dimmed, and neither pressed nor reached by the keys. A control in it is the app's to disable. */
  readonly disabled?: boolean
  readonly className?: string
}

export interface ListFactProps {
  /** What the fact is, quiet, over it: "Email". */
  readonly label: ReactNode
  /** The fact itself, which can be selected and copied. */
  readonly value: ReactNode
  readonly className?: string
}

const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

/** What the keys move between: rows that open something, and the controls in rows that don't. */
const TARGETS =
  ':is(a.desk-list-row[href], button.desk-list-row:not(:disabled)), .desk-list-trailing :is(a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex])'

/**
 * A control that uses Up, Down, Home or End itself (a PopUpButton opens on Up and Down), or a group that roves its own (a SegmentedControl): the keys are its,
 * and so is its tab stop. It is not one of the list's stops, or focus left in it could never arrow on to the rows past it.
 */
const OWN_KEYS =
  'input:not([type="checkbox"], [type="button"], [type="submit"], [type="reset"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="spinbutton"], [role="combobox"], [role="listbox"], [aria-haspopup="listbox"], [role="radio"], [role="radiogroup"], [role="menu"], [role="menubar"], [role="toolbar"], [role="tablist"], [role="grid"], [role="tree"], [role="treegrid"]'

// Hidden or inert within the list only: a whole list that is (a tab's panel) is shown again with nothing changing in it.
const targetsOf = (rows: HTMLElement) =>
  [...rows.querySelectorAll<HTMLElement>(TARGETS)].filter(el => {
    const off = el.closest('[inert], [hidden]')
    return el.closest('.desk-list-rows') === rows && !(off && rows.contains(off)) && !el.closest(OWN_KEYS)
  })

/** A group of rows: a card on the recess, or rows edge to edge. */
export function List({ caption, footer, inset = true, label, children, className }: ListProps) {
  const rows = useRef<HTMLUListElement>(null)
  // The one the keys left, or a press: the list's tab stop while it is there. Until then, the row that is showing.
  const stop = useRef<HTMLElement | null>(null)
  // What each target's tabindex was before the list took it, given back when it is no longer one (a row disabled, a
  // link that lost its href), or it would stay in the tab order.
  const taken = useRef(new Map<HTMLElement, string | null>())
  const ids = useId()
  const captioned = drawsSomething(caption)
  const noted = drawsSomething(footer)

  const keepOneStop = (into?: HTMLElement) => {
    const list = rows.current
    if (!list) return
    const targets = targetsOf(list)
    stop.current = into ?? (stop.current && targets.includes(stop.current) ? stop.current : null)
    const keep = stop.current ?? targets.find(target => target.matches('.desk-list-row[aria-current]')) ?? targets[0]
    for (const target of targets) {
      if (!taken.current.has(target)) taken.current.set(target, target.getAttribute('tabindex'))
      if (target.tabIndex !== (target === keep ? 0 : -1)) target.tabIndex = target === keep ? 0 : -1
    }
    for (const [target, was] of taken.current) {
      if (targets.includes(target)) continue
      taken.current.delete(target)
      if (was === null) target.removeAttribute('tabindex')
      else target.setAttribute('tabindex', was)
    }
  }

  // Rows and controls come and go, and are disabled, without the list drawing again: keep one stop through them.
  useLayoutEffect(() => {
    keepOneStop()
    const list = rows.current
    if (!list) return
    const watch = new MutationObserver(() => keepOneStop())
    watch.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'href', 'hidden', 'inert', 'aria-current'] })
    return () => watch.disconnect()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step && event.key !== 'Home' && event.key !== 'End') return
    const list = event.currentTarget
    const from = event.target as HTMLElement
    // A key from a portal drawn from a row (a pop-up's list) isn't the list's, nor one a control in it uses itself.
    if (!list.contains(from) || from.closest(OWN_KEYS)) return
    const targets = targetsOf(list)
    const at = targets.indexOf(from)
    if (at < 0) return
    const next =
      event.key === 'Home' ? targets[0]
      : event.key === 'End' ? targets.at(-1)
      : targets[(at + step + targets.length) % targets.length]
    if (!next) return
    event.preventDefault()
    keepOneStop(next)
    next.focus()
  }

  const captionId = `${ids}-caption`
  const footerId = `${ids}-footer`
  return (
    <div className={classes('desk-list', className)} {...(inset ? { 'data-inset': '' } : {})}>
      {captioned && <div id={captionId} className="desk-list-caption">{caption}</div>}
      <ul
        ref={rows}
        className="desk-list-rows"
        aria-labelledby={captioned ? captionId : undefined}
        aria-label={captioned ? undefined : label}
        aria-describedby={noted ? footerId : undefined}
        onKeyDown={onKeyDown}
        onFocus={event => {
          const list = rows.current
          if (list && targetsOf(list).includes(event.target as HTMLElement)) keepOneStop(event.target as HTMLElement)
        }}
      >
        {children}
      </ul>
      {noted && <div id={footerId} className="desk-list-footer">{footer}</div>}
    </div>
  )
}

/** The words of a row: its title over its subtitle, each taking its own direction. */
const words = (title: ReactNode, subtitle: ReactNode, titleId?: string) => (
  <span className="desk-list-text">
    <span id={titleId} className="desk-list-title" dir={typeof title === 'string' ? 'auto' : undefined}>{title}</span>
    {drawsSomething(subtitle) && <span className="desk-list-subtitle" dir={typeof subtitle === 'string' ? 'auto' : undefined}>{subtitle}</span>}
  </span>
)

/** A row of a List: one that opens something (a button or a link, with a chevron), or one that holds a control. */
export function ListRow({ title, subtitle, leading, trailing, detail, onOpen, href, selected, disabled, className }: ListRowProps) {
  const titleId = useId()
  const end = useRef<HTMLSpanElement>(null)
  const opens = onOpen !== undefined || href !== undefined

  // A control with no name of its own is named by the row's title, as the words beside a switch name it.
  useLayoutEffect(() => {
    if (opens) return
    const control = end.current?.querySelector<HTMLElement>('button, input:not([type="hidden"]), select, textarea, [tabindex]')
    if (!control) return
    const ours = control.getAttribute('aria-labelledby') === titleId
    const named = control.hasAttribute('aria-label') || (control.hasAttribute('aria-labelledby') && !ours) ||
      ((control as HTMLInputElement).labels?.length ?? 0) > 0 || !!control.textContent?.trim()
    if (!named && !ours) control.setAttribute('aria-labelledby', titleId)
    else if (named && ours) control.removeAttribute('aria-labelledby')
  })

  const parts = (
    <>
      {drawsSomething(leading) && <span className="desk-list-leading" aria-hidden="true">{leading}</span>}
      <span className="desk-list-main">
        {words(title, subtitle, opens ? undefined : titleId)}
        {drawsSomething(detail) && <span className="desk-list-detail">{detail}</span>}
        {drawsSomething(trailing) && <span ref={end} className="desk-list-trailing">{trailing}</span>}
        {opens && <span className="desk-list-chevron" aria-hidden="true" />}
      </span>
    </>
  )
  const marks = {
    className: classes('desk-list-row', className),
    'data-opens': opens ? '' : undefined,
    'data-selected': selected ? '' : undefined,
    'data-disabled': disabled ? '' : undefined,
    'aria-current': selected ? ('true' as const) : undefined,
  }
  return (
    <li className="desk-list-item">
      {href !== undefined ? (
        <a {...marks} href={disabled ? undefined : href} aria-disabled={disabled || undefined} role={disabled ? 'link' : undefined} onClick={disabled ? undefined : event => {
          // A click with a modifier, or another button's, is the browser's: a new tab or window, never a route as well.
          if (!onOpen || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onOpen()
        }}>
          {parts}
        </a>
      ) : onOpen ? (
        <button {...marks} type="button" disabled={disabled} onClick={onOpen}>
          {parts}
        </button>
      ) : (
        <div {...marks}>{parts}</div>
      )}
    </li>
  )
}

/** A fact in a List: a quiet label over its words, which can be selected. Nothing in it is pressed. */
export function ListFact({ label, value, className }: ListFactProps) {
  return (
    <li className="desk-list-item">
      <div className={classes('desk-list-row', className)} data-fact="">
        <span className="desk-list-main">
          <span className="desk-list-text">
            <span className="desk-list-fact-label" dir={typeof label === 'string' ? 'auto' : undefined}>{label}</span>
            <span className="desk-list-fact-value" dir={typeof value === 'string' ? 'auto' : undefined}>{value}</span>
          </span>
        </span>
      </div>
    </li>
  )
}
