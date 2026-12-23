import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { warnOnce } from '../core/location.js'

/*
 * The views of one window, one at a time.
 *
 * Not a segmented control. A segmented control CHOOSES — a filter, a unit, a mode — and what it
 * governs stays on screen. Tabs SWITCH what the window shows: the strip is the heading of the
 * view beneath it, and the view beneath it is a tabpanel the strip names. Screen readers say
 * "tab 2 of 4" for one and "radio button" for the other, and they are right to.
 *
 * Selection follows focus, as the arrow keys move it: a tab is a place, and a place is cheap to
 * look at. A view that is expensive to open should load when it is shown, not ask to be clicked.
 *
 * The selected tab is marked by an indicator the width of its label, which slides from tab to tab
 * (desk#235), and by its label in ink and bold. Each label reserves its bold width, so choosing a
 * tab never moves the row.
 *
 * Panels drawn elsewhere (desk#441): a host whose views are drawn by someone else, a library's own panes, gives each
 * tab the id of its panel as `controls`. Then the strip draws no tabpanel, and every tab's `aria-controls` names its
 * own panel, as WAI-ARIA's tabs pattern asks of each tab whose panel exists. The strip's own panel is one element that
 * holds only the selected view, so there only the selected tab names it, as before. Keys, indicator and actions are the same.
 */

export interface Tab<T extends string> {
  readonly value: T
  readonly label: string
  /** A count or a state beside the label, e.g. the 3 in "Needs review 3". */
  readonly badge?: ReactNode
  /**
   * True when the view can't be chosen, or a string saying why, e.g. "Waiting for the aerial photo". With a
   * reason the tab stays in the accessibility tree as unavailable (`aria-disabled`) and is described by the
   * reason: the arrow keys stop on it, so a screen reader hears why it is grey, and a pointer sees it on hover.
   * It is never selected. Plain `true` is passed by the arrow keys.
   */
  readonly disabled?: boolean | string
  /**
   * The id of the tabpanel this tab controls, when the views are drawn elsewhere rather than as `children`. Give it to
   * every tab or to none: with it, `Tabs` draws no tabpanel of its own and each tab's `aria-controls` is its own
   * `controls`. Each panel is then the host's to draw, with `role="tabpanel"`, that id, `aria-labelledby` its tab and
   * `hidden` while its tab isn't selected, and it stays in the document so every tab's `aria-controls` finds it.
   * The tab's own id is then that id with `-tab` after it, so the panel `"run"` is labelled by `"run-tab"`.
   */
  readonly controls?: string
}

export interface TabsProps<T extends string> {
  /** Two to seven views. More than fit on one line want a `<Sidebar>`. */
  readonly tabs: readonly Tab<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
  /** The accessible name for the strip, usually the window's, e.g. "Model Router". */
  readonly label: string
  /**
   * Controls for the whole window rather than one view — Refresh, say — at the end of the strip.
   * Outside the tablist, so they are ordinary tab stops and not tabs.
   */
  readonly actions?: ReactNode
  /** The selected view. Rendered inside the tabpanel the selected tab controls. Not with tabs that carry `controls`. */
  readonly children?: ReactNode
  readonly className?: string
}

const KEYS = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' } as const

export function Tabs<T extends string>({ tabs, value, onChange, label, actions, children, className }: TabsProps<T>) {
  const id = useId()
  const strip = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const shown = useRef<T | null>(null)
  const panelId = `${id}-panel`
  // Panels drawn elsewhere only when every tab names its own; tabs that only some name keep the strip's own panel.
  const controlled = tabs.filter(t => t.controls).length
  const external = controlled > 0 && controlled === tabs.length
  // A panel drawn elsewhere is labelled by its tab, so that tab's id is one its host can write: its panel's id and `-tab`.
  const tabId = (v: T) => {
    const controls = external ? tabs.find(t => t.value === v)?.controls : undefined
    return controls ? `${controls}-tab` : `${id}-tab-${v}`
  }

  useEffect(() => {
    if (controlled > 0 && !external) warnOnce(`desk: some of the "${label}" tabs give controls and some don't. Give it to every tab or to none; until then the tabs draw their own panel.`)
    if (external && children != null) warnOnce(`desk: the "${label}" tabs give controls, so their panels are drawn elsewhere and the children passed to Tabs are not shown.`)
  }, [controlled, external, children != null, label])

  // The indicator goes under the selected tab's label, at its width, on the tab's bottom edge (the strip's rule).
  // A tab isn't positioned, so its label's offsets are already from the strip; an app's positioned tab makes them the tab's.
  // `shown` is the tab it was last placed under, or null when it is next placed without sliding: at first, after no tab
  // was selected (it appears where it is, not from the last one), and after the strip was not drawn (below).
  const place = () => {
    const style = mark.current?.style
    const tab = strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const text = tab?.querySelector<HTMLElement>('.desk-tab-label')
    if (!style) return
    style.opacity = tab && text ? '' : '0'
    if (!tab || !text) { shown.current = null; return }
    // A strip that isn't drawn (in a hidden window, `display: none`) measures 0 everywhere: left where it was, not sent to the corner to slide back.
    if (!text.offsetParent) { shown.current = null; style.transition = 'none'; return }
    const left = text.offsetParent === tab ? tab.offsetLeft + text.offsetLeft : text.offsetLeft
    style.transform = `translate(${left}px, ${tab.offsetTop + tab.offsetHeight - (mark.current?.offsetHeight ?? 0)}px)`
    style.width = `${text.offsetWidth}px`
    shown.current = tab.dataset.value as T
  }

  // Placed without sliding the first time, so it does not slide in from the corner; after that it slides.
  useLayoutEffect(() => {
    if (mark.current && shown.current !== value) mark.current.style.transition = shown.current === null ? 'none' : ''
    place()
  })

  // The strip changing size moves every tab in it: a window resized, a font arriving, the row wrapping.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !strip.current) return
    const observer = new ResizeObserver(() => place())
    observer.observe(strip.current)
    return () => observer.disconnect()
  }, [])

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = KEYS[event.key as keyof typeof KEYS]
    // A tab disabled with a reason is a stop, so the reason is heard; one disabled plainly is passed by.
    const stops = tabs.filter(t => t.disabled !== true)
    if (key === undefined || !stops.length) return
    event.preventDefault()
    const focused = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]')?.dataset.value ?? value
    const at = stops.findIndex(t => t.value === focused)
    const next = key === 'first' ? stops[0]
      : key === 'last' ? stops[stops.length - 1]
      : stops[(at + key + stops.length) % stops.length]
    if (!next) return
    if (!next.disabled) onChange(next.value)
    strip.current?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus()
  }

  return (
    <div className={['desk-tabs', className].filter(Boolean).join(' ')}>
      <div className="desk-tabbar">
        <div ref={strip} role="tablist" aria-label={label} className="desk-tablist" onKeyDown={move}>
          <span ref={mark} className="desk-tab-indicator" aria-hidden="true" />
          {tabs.map(tab => {
            const selected = tab.value === value
            const why = typeof tab.disabled === 'string' && tab.disabled ? tab.disabled : undefined
            return (
              <button
                key={tab.value}
                id={tabId(tab.value)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={external ? tab.controls : selected ? panelId : undefined}
                data-value={tab.value}
                className="desk-tab"
                tabIndex={selected ? 0 : -1}
                disabled={tab.disabled === true}
                aria-disabled={why ? true : undefined}
                aria-describedby={why ? `${tabId(tab.value)}-why` : undefined}
                title={why}
                onClick={() => { if (!tab.disabled) onChange(tab.value) }}
              >
                <span className="desk-tab-label" data-label={tab.label}>{tab.label}</span>
                {tab.badge != null && <span className="desk-tab-badge">{tab.badge}</span>}
                {why && <span id={`${tabId(tab.value)}-why`} className="desk-tab-why" aria-hidden="true">{why}</span>}
              </button>
            )
          })}
        </div>
        {actions != null && <div className="desk-tabs-actions">{actions}</div>}
      </div>
      {!external && (
        <div role="tabpanel" id={panelId} aria-labelledby={tabId(value)} className="desk-tabpanel">
          {children}
        </div>
      )}
    </div>
  )
}
