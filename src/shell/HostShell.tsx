import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { CommandTarget, DeskChrome, HostDockEntry, HostDockItem } from '../core/hosted.js'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import { DeskProvider } from '../react/context.js'
import { Dock, roveFocus } from '../react/Dock.js'
import type { DockEntry, DockItem, DockSide } from '../react/Dock.js'
import { useMediaQuery } from '../react/mediaQuery.js'
import { neighbour, platformOf, switchKeyAction, switchKeys } from './keys.js'
import type { SwitchKeys } from './keys.js'

/*
 * ONE DOCK AND ONE SWITCHER FOR SEVERAL APPS.
 *
 * A host that runs several Desk apps side by side, each in a view of its own, draws the chrome they
 * share once: the dock, and a switcher between them. This is that chrome, for the host's own page.
 * It draws; it moves nothing. The apps' views are the host's, and so is moving them: the shell says
 * what the person asked for (`onSwitch`, `onCommand`) and the host does it, then says where it landed
 * (`current`).
 *
 * The page sits under the apps' views, which the host bounds to the desktop area that `onInsets`
 * reports, so the chrome around them shows and the apps cover the rest.
 */

/** One app the host runs, as the switcher shows it. */
export interface ShellWorkspace {
  readonly id: string
  readonly title: string
  /** A CSS colour: the switcher entry's mark. */
  readonly accent?: string
  /** An image URL or `data:` URI. */
  readonly icon?: string
  /** The app whose theme every workspace wears. */
  readonly primary?: boolean
  /** Running and drawn; asleep, with a snapshot; or closed, with a snapshot, until it is visited again. */
  readonly state: 'live' | 'suspended' | 'discarded'
}

/** Where on the window something is, in CSS pixels: what the overview grows out of. */
export interface ShellRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * Where the Workspaces button stands: at the end of the dock, as part of it (it moves and hides with the
 * dock), or in a bottom corner of the window, clear of the dock.
 */
export type WorkspacesButtonPlace = 'dock' | 'bottom-left' | 'bottom-right'

/** How the host should show a switch: the desktops slide, or (from the overview) zoom. */
export type SwitchHow = 'slide' | 'zoom'

/** The room the chrome takes on each side of the window, in CSS pixels: the apps go inside it. */
export interface ShellInsets {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export interface HostShellProps {
  /** In the switcher's order: the primary first, then as the host registered them. */
  readonly workspaces: readonly ShellWorkspace[]
  /** The workspace on screen. Changes when the host has finished moving to another. */
  readonly current: string
  /** What each app last sent of its chrome, by workspace id; missing or null until it has. */
  readonly chrome: Readonly<Record<string, DeskChrome | null | undefined>>
  /** The primary's theme, applied to this page. */
  readonly theme?: DeskTheme | null
  /** A picture of each workspace that isn't live, for the overview. */
  readonly snapshots?: Readonly<Record<string, string>>
  /** The person asked for another workspace. */
  readonly onSwitch: (id: string, how: SwitchHow) => void
  /** The person chose one of an app's items: `target` says from where, `itemId` is the app's own id for it. */
  readonly onCommand: (appId: string, target: CommandTarget, itemId: string) => void
  /** The room the chrome takes, whenever it changes: bound the apps' views inside it. */
  readonly onInsets?: (insets: ShellInsets) => void
  /** The switching keys; the platform's defaults if left out, none at all with null. */
  readonly keys?: SwitchKeys | null
  /** How a click in the switcher switches: through the overview by default; the keys always slide. */
  readonly clickSwitch?: SwitchHow
  /**
   * The person asked for the overview: the overview key on this page (a host catches it first when an app
   * has focus), or the Workspaces button, which passes where it is so the overview grows out of it.
   */
  readonly onOverview?: (from?: ShellRect) => void
  readonly dockSide?: DockSide
  /** Where the Workspaces button stands; a bottom-left corner by default. */
  readonly workspacesButton?: WorkspacesButtonPlace
}

const imageIcon = (label: string, image: string | undefined) =>
  image ? <img src={image} alt="" draggable={false} /> : <span className="desk-shell-initial">{label.slice(0, 1).toUpperCase()}</span>

/** An app's dock entries, as data, turned back into entries the drawn dock draws; choosing one asks the host. */
export function dockFromHost(entries: readonly HostDockEntry[], choose: (itemId: string) => void): DockEntry[] {
  const item = (entry: HostDockItem): DockItem => ({
    id: entry.id,
    label: entry.label,
    icon: imageIcon(entry.label, entry.image),
    ...(entry.description === undefined ? {} : { description: entry.description }),
    ...(entry.badge === undefined ? {} : { badge: entry.badge === '' ? <span className="desk-shell-dot" /> : entry.badge }),
    ...(entry.disabled ? { disabled: true } : {}),
    status: { running: entry.running, focused: entry.focused, minimized: entry.minimized },
    onSelect: () => choose(entry.id),
  })
  return entries.map((entry): DockEntry => {
    if (entry.type === 'separator') return { type: 'separator', id: entry.id }
    if (entry.type === 'item') return { type: 'item', ...item(entry) }
    return { type: 'stack', id: entry.id, label: entry.label, icon: imageIcon(entry.label, entry.image), items: entry.items.map(item) }
  })
}

const defaultKeys = (): SwitchKeys => switchKeys(platformOf(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent))

export function HostShell(props: HostShellProps) {
  // Its own desk, never hosted: this page is the host's, drawing for the apps.
  return (
    <DeskProvider host={null} look={props.theme?.look ?? 'auto'}>
      <Shell {...props} />
    </DeskProvider>
  )
}

/** Touch-first, as the desk decides its full-screen layout: there, the overview is a gesture away. */
const TOUCH = '(pointer: coarse) and (hover: none)'

const rectOf = (element: Element | null | undefined): ShellRect | undefined => {
  const box = element?.getBoundingClientRect()
  return box && { x: box.x, y: box.y, width: box.width, height: box.height }
}

function Shell(props: HostShellProps) {
  const { workspaces, current, chrome, theme, onSwitch, onCommand, onInsets, onOverview, keys, clickSwitch = 'zoom', dockSide = 'left' } = props
  const place = props.workspacesButton ?? 'bottom-left'
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  /*
   * The Workspaces button: always there, as host chrome, for a mouse that can't make the gestures (a
   * mouse's own swipes belong to the system's spaces). With one workspace there is nowhere to go, and on
   * a touch-first screen the overview is a gesture away.
   */
  const touch = useMediaQuery(TOUCH)
  const index = workspaces.findIndex(w => w.id === current)
  const button =
    workspaces.length > 1 && !touch && onOverview
      ? { label: `Workspaces: ${workspaces[index]?.title ?? 'none'} (${index + 1} of ${workspaces.length})`, icon: <WorkspaceDots count={workspaces.length} current={index} /> }
      : null
  const root = useRef<HTMLDivElement>(null)
  const openFrom = (element: Element | null | undefined) => onOverview?.(rectOf(element))

  const entries = useMemo(() => {
    const own = dockFromHost(chrome[current]?.dock ?? [], itemId => onCommand(current, 'dock', itemId))
    if (!button || place !== 'dock') return own
    // At the foot of the dock, as a dash's Show Apps button: one of its items, so it moves and hides with it.
    const item: DockItem = { id: WORKSPACES_ITEM, label: button.label, icon: button.icon, onSelect: () => openFrom(root.current?.querySelector('.desk-shell-dots')?.closest('button')) }
    return [...own, { type: 'separator', id: `${WORKSPACES_ITEM}-rule` }, { type: 'item', ...item }] satisfies DockEntry[]
    // `button` is rebuilt each render; its label says all that changes about it.
  }, [chrome, current, onCommand, button?.label, place, onOverview])

  // The arrived workspace's title, said once, politely: only on a change, never on first showing.
  const [arrived, setArrived] = useState('')
  const shown = useRef(current)
  useEffect(() => {
    if (shown.current === current) return
    shown.current = current
    setArrived(workspaces.find(w => w.id === current)?.title ?? '')
  }, [current, workspaces])

  // The switching keys, when this page has focus; a host catches them first when an app has it.
  const bound = useMemo(() => (keys === null ? null : keys ?? defaultKeys()), [keys])
  useEffect(() => {
    if (!bound) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      const action = switchKeyAction(event, bound)
      if (!action) return
      event.preventDefault()
      if (action === 'overview') return onOverview?.()
      const to = neighbour(workspaces, current, action)
      if (to) onSwitch(to.id, 'slide')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bound, workspaces, current, onSwitch, onOverview])

  useInsets(root, dockSide, onInsets)

  return (
    <div ref={root} className="desk-shell" data-dock-side={dockSide}>
      <div className="desk-shell-bar">
        <Switcher workspaces={workspaces} current={current} onChoose={id => id !== current && onSwitch(id, clickSwitch)} />
      </div>
      <Dock entries={entries} side={dockSide} label={`${workspaces.find(w => w.id === current)?.title ?? 'App'} dock`} />
      {button && place !== 'dock' && (
        <button type="button" className="desk-shell-workspaces" data-corner={place} aria-label={button.label} title={button.label} onClick={event => openFrom(event.currentTarget)}>
          {button.icon}
        </button>
      )}
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {arrived}
      </div>
    </div>
  )
}

const WORKSPACES_ITEM = 'desk-workspaces'

/** A dot for each workspace, the current one filled: up to seven, then the current one's place on seven. */
function WorkspaceDots({ count, current }: { readonly count: number; readonly current: number }) {
  const shown = Math.min(count, 7)
  const at = count <= 7 ? current : Math.round((current / (count - 1)) * (shown - 1))
  return (
    <span className="desk-shell-dots" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} data-current={i === at || undefined} />
      ))}
    </span>
  )
}

function Switcher({ workspaces, current, onChoose }: { readonly workspaces: readonly ShellWorkspace[]; readonly current: string; readonly onChoose: (id: string) => void }) {
  // One Tab stop: the current workspace's, or the first while the current one is not listed.
  const stop = workspaces.some(w => w.id === current) ? current : workspaces[0]?.id
  const toolbar = useRef<HTMLDivElement>(null)
  // Arrowing moves the stop by hand; once the host has moved, it is the current workspace's again.
  useLayoutEffect(() => {
    toolbar.current?.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.tabIndex = b.dataset.workspace === stop ? 0 : -1))
  }, [stop, workspaces])
  return (
    <div ref={toolbar} role="toolbar" aria-label="Workspaces" className="desk-shell-switcher" onKeyDown={event => {
        // A held modifier makes the arrow a switching key, which the page's listener handles: don't rove too.
        if (!event.ctrlKey && !event.altKey && !event.metaKey) roveFocus(event, { next: ['ArrowRight'], previous: ['ArrowLeft'] })
      }}
    >
      {workspaces.map(w => (
        <button
          key={w.id}
          type="button"
          className="desk-shell-workspace"
          data-rove
          data-workspace={w.id}
          tabIndex={w.id === stop ? 0 : -1}
          aria-current={w.id === current ? 'true' : undefined}
          data-state={w.state}
          onClick={() => onChoose(w.id)}
        >
          {w.icon ? <img src={w.icon} alt="" draggable={false} /> : <span className="desk-shell-mark" style={w.accent ? { background: w.accent } : undefined} aria-hidden="true" />}
          <span>{w.title}</span>
        </button>
      ))}
    </div>
  )
}

/** Reports the room the bar and the dock take, whenever either changes size. */
function useInsets(root: RefObject<HTMLDivElement | null>, side: DockSide, onInsets: ((insets: ShellInsets) => void) | undefined) {
  const last = useRef('')
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !onInsets) return
    const measure = () => {
      const bounds = el.getBoundingClientRect()
      const bar = el.querySelector('.desk-shell-bar')?.getBoundingClientRect()
      const dock = el.querySelector('.desk-dock')?.getBoundingClientRect()
      const gap = dock && dock.width > 0 ? 1 : 0
      const insets = {
        top: Math.ceil(bar ? bar.bottom - bounds.top : 0),
        left: side === 'left' && gap ? Math.ceil(dock!.right - bounds.left) : 0,
        right: side === 'right' && gap ? Math.ceil(bounds.right - dock!.left) : 0,
        bottom: side === 'bottom' && gap ? Math.ceil(bounds.bottom - dock!.top) : 0,
      }
      // A corner button the dock's room doesn't hold takes a column of its own, as wide as it and its margin.
      const corner = el.querySelector('.desk-shell-workspaces')?.getBoundingClientRect()
      if (corner && corner.width > 0 && corner.top < bounds.bottom - insets.bottom) {
        if (corner.left - bounds.left < bounds.right - corner.right) insets.left = Math.max(insets.left, Math.ceil(corner.right + (corner.left - bounds.left) - bounds.left))
        else insets.right = Math.max(insets.right, Math.ceil(bounds.right - corner.left + (bounds.right - corner.right)))
      }
      const key = JSON.stringify(insets)
      if (key === last.current) return
      last.current = key
      onInsets(insets)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.querySelectorAll('.desk-shell-bar, .desk-dock, .desk-shell-workspaces').forEach(node => observer.observe(node))
    return () => observer.disconnect()
  })
}
