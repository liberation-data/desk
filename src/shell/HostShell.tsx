import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { CommandTarget, DeskChrome, HostDockEntry, HostDockItem } from '../core/hosted.js'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import { DeskProvider } from '../react/context.js'
import { Dock, roveFocus } from '../react/Dock.js'
import type { DockEntry, DockItem, DockSide } from '../react/Dock.js'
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
  /** The overview key was pressed on this page; a host catches it first when an app has focus. */
  readonly onOverview?: () => void
  readonly dockSide?: DockSide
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

function Shell({ workspaces, current, chrome, theme, onSwitch, onCommand, onInsets, onOverview, keys, clickSwitch = 'zoom', dockSide = 'left' }: HostShellProps) {
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  const entries = useMemo(
    () => dockFromHost(chrome[current]?.dock ?? [], itemId => onCommand(current, 'dock', itemId)),
    [chrome, current, onCommand],
  )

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

  const root = useRef<HTMLDivElement>(null)
  useInsets(root, dockSide, onInsets)

  return (
    <div ref={root} className="desk-shell" data-dock-side={dockSide}>
      <div className="desk-shell-bar">
        <Switcher workspaces={workspaces} current={current} onChoose={id => id !== current && onSwitch(id, clickSwitch)} />
      </div>
      <Dock entries={entries} side={dockSide} label={`${workspaces.find(w => w.id === current)?.title ?? 'App'} dock`} />
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {arrived}
      </div>
    </div>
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
      const insets: ShellInsets = {
        top: Math.ceil(bar ? bar.bottom - bounds.top : 0),
        left: side === 'left' && gap ? Math.ceil(dock!.right - bounds.left) : 0,
        right: side === 'right' && gap ? Math.ceil(bounds.right - dock!.left) : 0,
        bottom: side === 'bottom' && gap ? Math.ceil(bounds.bottom - dock!.top) : 0,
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
    el.querySelectorAll('.desk-shell-bar, .desk-dock').forEach(node => observer.observe(node))
    return () => observer.disconnect()
  })
}
