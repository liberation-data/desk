import { useId, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, MouseEvent, ReactNode, Ref } from 'react'
import { drawsSomething } from './appearance.js'

/*
 * AN INSET-GROUPED LIST FOR TOUCH LAYOUTS (desk#616): a phone's settings screen. Rows stand in a rounded card on the
 * recess, split by hairlines, with a quiet caption above and a note below; a row that opens something shows a chevron,
 * and a fact is a quiet label over its words. Table and Sidebar are a desktop's lists (28px rows); this one is a
 * finger's, 44px a row at the least, growing with its text.
 *
 * The keyboard is the HIG's for a list (§9 Keyboard): one tab stop, and Up, Down, Home and End between what can be
 * pressed in it, as Sidebar's `focusOnly` does on a phone: the rows that open something, which are real buttons and
 * links, and what is only pressed in rows that open nothing (TARGETS). Return opens a row, Space presses its button or
 * switch.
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
   * After the words: a control (a Toggle, a PopUpButton) in a row that opens nothing, or a badge. The row's title is the
   * <label> of a switch, a checkbox, a radio, a field or a select here that has no <label> of its own (a Toggle or a
   * Checkbox with no `label`), and a press on the row's words presses its switch or checkbox. The control's own
   * aria-label or aria-labelledby comes first. Any other control names itself: a button by its words or aria-label, and
   * one that isn't a button or an input (an app's `<div role="switch">`) by aria-label. In a row that opens something it
   * is part of the row's button, so nothing in it may be pressed.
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

/*
 * What the keys move between: what is only ever pressed, whose whole keyboard is focus, then Return or Space. The rows
 * that open something, and in a row's trailing slot a plain button or link, a switch and a checkbox. Nothing else: a
 * field, a slider, a button that opens a pop-up or a disclosure, a segmented control, a control of the app's own the
 * list has never heard of, keeps its own tab stop and its own keys, so the list never takes a key a control wants.
 */
const PRESSED = ':is(button, a[href], input:is([type="checkbox"], [type="button"], [type="submit"], [type="reset"]))'
const TARGETS =
  ':is(a.desk-list-row[href], button.desk-list-row:not(:disabled)), ' +
  `.desk-list-trailing :is(${PRESSED}:not([role]), :is(${PRESSED}, [tabindex]):is([role="switch"], [role="checkbox"], [role="button"]))` +
  ':not(:disabled, [aria-haspopup]:not([aria-haspopup="false"]), [aria-expanded])'

/**
 * ARIA's widgets that move focus within themselves by the keys (its composite roles, and a toolbar), and a text to
 * edit: a button in one is that widget's to move to, not the list's.
 */
const OWN_KEYS =
  '[role="combobox"], [role="grid"], [role="listbox"], [role="menu"], [role="menubar"], [role="radiogroup"], [role="tablist"], [role="toolbar"], [role="tree"], [role="treegrid"], [contenteditable]:not([contenteditable="false"])'

/**
 * The targets of this list, not a nested one's. Within the list only: a whole list hidden or inert (a tab's panel) is
 * shown again with nothing changing in it. A control that took itself out of the tab order (a token's ×, tabindex -1)
 * stays out, unless the list is what put it there (`taken`).
 */
const targetsOf = (rows: HTMLElement, taken: ReadonlyMap<HTMLElement, string | null>) =>
  [...rows.querySelectorAll<HTMLElement>(TARGETS)].filter(el => {
    const within = (selector: string) => {
      const found = el.closest(selector)
      return !!found && rows.contains(found)
    }
    return el.closest('.desk-list-rows') === rows && !within('[inert], [hidden]') && !within(OWN_KEYS) &&
      (taken.has(el) || !(el.hasAttribute('tabindex') && el.tabIndex < 0))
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
    const targets = targetsOf(list, taken.current)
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
    watch.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'href', 'hidden', 'inert', 'aria-current', 'role', 'aria-haspopup', 'aria-expanded'] })
    return () => watch.disconnect()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step && event.key !== 'Home' && event.key !== 'End') return
    const list = event.currentTarget
    const from = event.target as HTMLElement
    // A key from a portal drawn from a row (a pop-up's list) isn't the list's, nor one from a control that keeps its own.
    if (!list.contains(from)) return
    const targets = targetsOf(list, taken.current)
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
          if (list && targetsOf(list, taken.current).includes(event.target as HTMLElement)) keepOneStop(event.target as HTMLElement)
        }}
      >
        {children}
      </ul>
      {noted && <div id={footerId} className="desk-list-footer">{footer}</div>}
    </div>
  )
}

/** The words of a row: its title over its subtitle, each taking its own direction. In a row that holds a control the title is a <label>. */
const words = (title: ReactNode, subtitle: ReactNode, label?: Ref<HTMLLabelElement>) => {
  const dir = typeof title === 'string' ? 'auto' : undefined
  return (
    <span className="desk-list-text">
      {label ? <label ref={label} className="desk-list-title" dir={dir}>{title}</label> : <span className="desk-list-title" dir={dir}>{title}</span>}
      {drawsSomething(subtitle) && <span className="desk-list-subtitle" dir={typeof subtitle === 'string' ? 'auto' : undefined}>{subtitle}</span>}
    </span>
  )
}

/*
 * What the row's title labels: the first control in the trailing slot, when it is one that a <label> can name and that
 * wants the row's words for it, a switch or a checkbox (Toggle, Checkbox), a radio, a field or a select. Not a button of any other kind,
 * which its own words name and a label would press; nor a control that isn't a button or an input (a radio group, an
 * app's <div role="switch">), which no <label> names.
 */
const LABELLED =
  'button:is([role="switch"], [role="checkbox"]), input:not([type="button"], [type="submit"], [type="reset"], [type="image"], [type="hidden"]), select, textarea'
/** What a press anywhere on the row passes on to: a switch or a checkbox, as a settings row's words do on a phone. */
const TOGGLED = 'button:is([role="switch"], [role="checkbox"]), input:is([type="checkbox"], [type="radio"])'

/** A row of a List: one that opens something (a button or a link, with a chevron), or one that holds a control. */
export function ListRow({ title, subtitle, leading, trailing, detail, onOpen, href, selected, disabled, className }: ListRowProps) {
  const controlId = useId()
  const end = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLLabelElement>(null)
  const opens = onOpen !== undefined || href !== undefined

  /*
   * The row's title is its control's <label>, so the browser names the control as it names any: its own aria-label or
   * aria-labelledby comes first, and nothing here guesses what the control already has. Not a control with a <label> of
   * its own (a TextField's), which two would name twice over. At each drawing, and when the control draws itself later.
   */
  useLayoutEffect(() => {
    const slot = end.current
    const title = label.current
    if (!slot || !title) return
    const tie = () => {
      const control = slot.querySelector<HTMLInputElement>('button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]')
      if (!control?.matches(LABELLED) || [...(control.labels ?? [])].some(other => other !== title)) return title.removeAttribute('for')
      if (!control.id) control.id = controlId
      if (title.htmlFor !== control.id) title.htmlFor = control.id
    }
    tie()
    const watch = new MutationObserver(tie)
    watch.observe(slot, { childList: true, subtree: true })
    return () => watch.disconnect()
  })

  // A press on the row's words, its picture or its padding is its switch's or checkbox's, as the title's <label> passes
  // it on: never one on the control, on something else pressed, or on the title, which the browser passes on already.
  // A click that ends a drag selecting the row's words selects them and presses nothing, as the browsers' labels do.
  // Nor one from a portal drawn from the row (a pop-up's list, a sheet), which React passes up as though inside it.
  const press = (event: MouseEvent<HTMLDivElement>) => {
    const title = label.current
    const control = title?.control
    const from = event.target as Element
    if (!title || !control?.matches(TOGGLED) || event.defaultPrevented || !event.currentTarget.contains(from) || title.contains(from)) return
    const selection = event.currentTarget.ownerDocument.getSelection()
    if (selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(event.currentTarget)) return
    const own = from.closest('.desk-list-trailing, a, button, input, select, textarea, label, [tabindex]')
    if (own && event.currentTarget.contains(own)) return
    control.click()
  }

  const parts = (
    <>
      {drawsSomething(leading) && <span className="desk-list-leading" aria-hidden="true">{leading}</span>}
      <span className="desk-list-main">
        {words(title, subtitle, opens || !drawsSomething(trailing) ? undefined : label)}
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
        <div {...marks} onClick={press}>{parts}</div>
      )}
    </li>
  )
}

/** A fact in a List: a quiet label over its words, which can be selected. Nothing in it is pressed. */
export function ListFact({ label, value, className }: ListFactProps) {
  return (
    <li className="desk-list-item">
      <div className={classes('desk-list-row', className)}>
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
