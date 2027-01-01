import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/dock.css'
import '../../../src/css/menus.css'
import '../../../src/css/looks.css'
import '../../../src/css/shell.css'
import type { DeskChrome, DeskTheme, HostMenu } from '../../../src/core/index.js'
import { watchSwipes } from '../../../src/core/index.js'
import { createGestureGate, createPinchFeed, createSwipeController, HostOverview, HostShell, OPEN_SCALE, pageClock, planZoom, poseAt } from '../../../src/shell/index.js'
import type { OverviewPose, OverviewRequest, ShellInsets, ShellWorkspace, SlideFrame, SwipeController, WorkspacesButton } from '../../../src/shell/index.js'

/*
 * A TEST PAGE FOR THE SHELL, standing in for a host. The "apps" are coloured panels where a host
 * would put each app's own view; switching slides them with the same functions a host's main process
 * would use. `?theme=dark` for dark. A click in the switcher goes through the overview, and the
 * overview key opens it; `?overview=1` holds it open on the second workspace, the current one, and `?zoom=120` holds a click from the first
 * workspace to the second that many ms in. "Captures" are drawn pictures of the panels.
 *
 * A two-finger swipe on a panel moves between workspaces, as a hosted app's background passes it to
 * its host: here the page plays both parts, with no router between. `?swipe=0.35` holds a swipe from
 * the second workspace toward the third, that far across. The keys slide on the same controller.
 *
 * A pinch on a panel opens the overview, following the fingers through the same gate a host puts the
 * router's gestures through; one that starts while anything else moves is ignored. `?pinch=0.5`
 * holds a pinch half way open.
 *
 * `?look=gnome` (or windows) wears another look, `?count=6` runs that many workspaces (2 to 6),
 * `?switcher=0` leaves the switcher out, `?button=dots` draws the Workspaces control as dots,
 * `?corner=bottom-right` or `?corner=dock` moves it, `?dock=bottom` moves the dock, `?current=mail` starts there, and
 * `?wallpaper=` gives the theme a wallpaper (a colour, a gradient, or a picture's URL), drawn under the menu bar.
 * `?many=14` gives the notes and the garage that many more windows, so a crowded dock folds into More (desk#274), and
 * `&badge=1` puts a badge on the last of them, folded first.
 *
 * `?menubar=1` draws the one menu bar in place of the switcher: a host menu, the front app's menus and the status
 * menus (the primary's bell with a count and its muted microphone; the garage's microphone, drawn as its label);
 * `?search=1` puts a plain search field in it; `?crowd=1` gives the notes fifty menus with very long titles,
 * and `?crowd=status` gives the garage fifty status menus with very long titles (`&current=garage` to see them). A host
 * lifts its page over the apps' views while a menu or a dock stack is open, or the dock hovered, so it shows: here, the page's own layer,
 * told by `onMenuBarOpenChange`, `onDockStackOpenChange` and `onDockHoverChange`. The shell clears its ground over the apps' area
 * meanwhile, so they still show.
 *
 * `?app=desk` makes each app's view a Desk desktop, a stage with a window on it, wearing the theme's wallpaper on its
 * stage as a hosted app does. `?draws=1` has the host draw the wallpaper instead (#217): the shell draws it across the
 * whole page and the overview under its tiles, and each view's stage leaves its ground transparent, as a hosted app
 * told so by its host does (here the page plays both parts, so the views are panels in it, not views of their own).
 */

const params = new URLSearchParams(location.search)
// `?dir=rtl`: the page reads right to left, as a host's in Arabic or Hebrew does.
if (params.get('dir') === 'rtl') document.documentElement.dir = 'rtl'
const draws = params.get('draws') === '1'
const deskApps = params.get('app') === 'desk'
if (deskApps) void import('../../../src/css/windows.css')
// What DeskProvider does in each app told by its host that the host draws the wallpaper.
if (deskApps && draws) document.documentElement.setAttribute('data-host-draws-wallpaper', '')
// The host's part, as a page that frames its apps: the wallpaper under its views, which shows through their transparent
// ground while the shell is lifted over them (the shell paints no root, which in an app host would hide the views).
if (draws) document.documentElement.style.background = 'var(--desk-wallpaper, var(--desk-ground)) center / cover no-repeat fixed'
const mode = params.get('theme') === 'dark' ? 'dark' : 'light'
const heldSwipe = params.has('swipe') ? Number(params.get('swipe')) : null
const heldPinch = params.has('pinch') ? Number(params.get('pinch')) : null
const heldPose: OverviewPose | undefined = params.has('overview')
  ? { zoom: 1, centre: Number(params.get('overview')) || 0, fog: 1, opacity: 1 }
  : params.has('zoom')
    ? poseAt(planZoom({ zoom: 0, centre: 0, fog: 0.6, opacity: 1 }, { zoom: 0, centre: 1, fog: 1, opacity: 1 }), Number(params.get('zoom')))
    : undefined

/** A stand-in for a host's capture of an app's view: its panel, drawn as a picture. */
const PANEL = {
  light: { notes: '#c9cff6', garage: '#f0d6cb', mail: '#c4e3df', music: '#e8d4ef', maps: '#d6ebc9', photos: '#f3e6bd' },
  dark: { notes: '#161a3b', garage: '#2a1e1a', mail: '#122826', music: '#2a1a30', maps: '#18271a', photos: '#2b2614' },
}
const capture = (id: string, title: string) => {
  const ink = mode === 'dark' ? '#e6e8ee' : '#1b1f27'
  const fill = PANEL[mode][id as keyof (typeof PANEL)['light']]
  // A Desk app whose host draws the wallpaper: its picture is its window alone, transparent where its ground was.
  if (deskApps && draws) {
    const window = `<rect x="218" y="103" width="845" height="601" rx="10" fill="${mode === 'dark' ? '#1c1f27' : '#ffffff'}"/>`
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1364" height="859">${window}<text x="640" y="410" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="${ink}" text-anchor="middle">${title}: a window</text></svg>`)}`
  }
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1364" height="859"><rect width="1364" height="859" fill="${fill}"/><text x="682" y="438" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="${ink}" text-anchor="middle">${title}: the app’s own view</text></svg>`)}`
}

const WORKSPACES: ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, accent: '#5b57f5', state: 'live' },
  { id: 'garage', title: 'Garage', accent: '#e0752d', state: 'live' },
  { id: 'mail', title: 'Mail', accent: '#2a9d8f', state: 'suspended' },
  { id: 'music', title: 'Music', accent: '#9b4dca', state: 'suspended' },
  { id: 'maps', title: 'Maps', accent: '#4c9a2a', state: 'discarded' },
  { id: 'photos', title: 'Photos', accent: '#c9a227', state: 'discarded' },
].slice(0, Math.min(6, Math.max(2, Number(params.get('count')) || 3))) as ShellWorkspace[]

const corner = params.get('corner') === 'bottom-right' ? 'bottom-right' : 'bottom-left'
const workspacesButton: WorkspacesButton =
  params.get('corner') === 'dock' ? 'dock' : params.get('button') === 'dots' ? { place: corner, style: 'dots' } : corner

const glyph = (text: string, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="${fill}"/><text x="20" y="27" font-family="sans-serif" font-size="18" fill="white" text-anchor="middle">${text}</text></svg>`)}`

const item = (id: string, label: string, fill: string, more: object = {}) =>
  ({ type: 'item', id, label, image: glyph(label[0]!, fill), running: false, focused: false, minimized: false, ...more }) as const

// Windows enough to crowd the dock (`?many=`), the last badged with `&badge=1`.
const many = (prefix: string, label: string, fills: readonly string[]) => {
  const n = Number(params.get('many')) || 0
  return Array.from({ length: n }, (_, i) =>
    item(`${prefix}${i}`, `${label} ${i + 1}`, fills[i % fills.length] ?? '#888888', {
      running: i % 3 === 0,
      ...(params.get('badge') === '1' && i === n - 1 ? { badge: '4' } : {}),
    }),
  )
}

const chrome = (dock: DeskChrome['dock'], menus: DeskChrome['menus'] = []): DeskChrome => ({ menus, dock, settings: [{ id: 'general', title: 'General' }], about: null })

// `?together=1` draws one dock for every workspace (#252), each workspace with its app's own icon (all but Photos, which
// shows its initial); `&indock=2` keeps two in the dock and the rest in the Workspaces folder; `&place=0` leaves the
// front workspace's own items out.
const together = params.get('together') === '1'
if (together) for (const w of WORKSPACES) if (w.id !== 'photos') Object.assign(w, { icon: glyph(w.title[0]!, w.accent!) })
const dockWorkspaces = together
  ? { ...(params.has('indock') ? { inDock: Number(params.get('indock')) } : {}), ...(params.get('place') === '0' ? { place: false } : {}) }
  : undefined

const HOST_MENUS: readonly HostMenu[] = [
  {
    id: 'workspaces',
    label: 'Workspaces',
    items: [
      { type: 'item', id: 'overview', label: 'Show Overview', shortcut: 'ctrl+alt+up' },
      { type: 'separator' },
      { type: 'item', id: 'settings', label: 'Settings…' },
    ],
  },
]

const NOTES_MENUS: DeskChrome['menus'] = [
  { id: 'app', label: 'Notes', primary: true, items: [{ type: 'item', id: 'new', label: 'New Note', shortcut: 'mod+n' }, { type: 'item', id: 'close', label: 'Close Note', shortcut: 'mod+w' }] },
  {
    id: 'edit',
    label: 'Edit',
    items: [
      { type: 'item', id: 'undo', label: 'Undo', shortcut: 'mod+z' },
      { type: 'item', id: 'redo', label: 'Redo', shortcut: 'mod+shift+z', enabled: false },
      { type: 'separator' },
      { type: 'header', label: 'Text' },
      { type: 'item', id: 'bold', label: 'Bold', shortcut: 'mod+b', checked: true },
      { type: 'item', id: 'italic', label: 'Italic', shortcut: 'mod+i', checked: false },
      { type: 'item', id: 'paste', label: 'Paste as Plain Text', detail: 'Nothing copied', enabled: false },
    ],
  },
  { id: 'view', label: 'View', items: [{ type: 'item', id: 'sidebar', label: 'Show Sidebar', checked: true }] },
  { id: 'sync', label: 'Sync, 3 waiting', status: true, icon: 'bell', badge: '3', items: [{ type: 'item', id: 'sync', label: 'Sync Now' }] },
  { id: 'calls', label: 'Calls muted, 120 missed', status: true, icon: 'mic-off', badge: '99+', items: [] },
]

// Far more than fits, each title far longer than a title should be: they give way, and the rest of the bar shows.
const CROWD: DeskChrome['menus'] = [
  ...Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, label: `Menu ${i + 1} ${'with a very long title '.repeat(46)}`.slice(0, 1000), items: [{ type: 'item', id: `m${i}`, label: 'Item' }] }) as const),
  ...NOTES_MENUS.filter(m => m.status),
]

const GARAGE_MENUS: DeskChrome['menus'] = [
  { id: 'app', label: 'Garage', primary: true, items: [{ type: 'item', id: 'ride', label: 'New Ride' }] },
  { id: 'ride', label: 'Ride', items: [{ type: 'item', id: 'export', label: 'Export Rides…' }] },
  { id: 'mic', label: 'Microphone on', status: true, icon: 'mic', items: [{ type: 'item', id: 'mute', label: 'Mute' }] },
  // Far more status menus than fit, from an app that isn't the primary: three show, giving way, and the primary's all show.
  ...(params.get('crowd') === 'status'
    ? Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, label: `Status ${i + 1} ${'with a very long title '.repeat(46)}`.slice(0, 1000), status: true, items: [{ type: 'item', id: `s${i}`, label: 'Item' }] }) as const)
    : []),
]

const CHROME: Record<string, DeskChrome> = {
  notes: chrome(
    [
      item('notebook', 'Notebook', '#5b57f5', { running: true, focused: true }),
      item('search', 'Search', '#7a77ff', { badge: '3' }),
      ...many('n', 'Note', ['#5b57f5', '#c75b1a', '#2a9d8f', '#9b4dca']),
      { type: 'separator', id: 's' },
      item('trash', 'Trash', '#8890a0'),
    ],
    params.get('crowd') === '1' ? CROWD : NOTES_MENUS,
  ),
  garage: chrome([
    item('rides', 'Rides', '#e0752d', { running: true }),
    item('service', 'Service', '#c75b1a', { badge: '2' }),
    ...many('g', 'Bike', ['#e0752d', '#a0522d', '#2a9d8f', '#4c9a2a']),
    { type: 'stack', id: 'tools', label: 'Tools', image: glyph('T', '#a0522d'), items: [item('lift', 'Lift', '#a0522d')] },
  ], GARAGE_MENUS),
  mail: chrome([item('inbox', 'Inbox', '#2a9d8f', { badge: '' })]),
}

const look = params.get('look')
const wallpaper = params.get('wallpaper')
const THEME: DeskTheme = { mode, look: look === 'gnome' || look === 'windows' ? look : 'mac', tokens: {}, ...(wallpaper ? { wallpaper } : {}) }

function Host() {
  // A held overview is at rest, so the workspace it centres is the current one, as the switcher shows.
  const [current, setCurrent] = useState(
    params.has('overview') ? WORKSPACES[Number(params.get('overview')) || 0]!.id : heldSwipe === null ? (params.get('current') ?? 'notes') : 'garage',
  )
  const [insets, setInsets] = useState<ShellInsets>({ top: 0, right: 0, bottom: 0, left: 0 })
  // What the browser checks change while a press is held, as a host's would: a workspace's dock items coming and going
  // (its app's windows opening and closing), and a discarded workspace starting, its items arriving as it does.
  const [chromes, setChromes] = useState(CHROME)
  const [workspaces, setWorkspaces] = useState(WORKSPACES)
  useEffect(() => {
    const items = (id: string, change: (dock: DeskChrome['dock']) => DeskChrome['dock']) =>
      setChromes(c => ({ ...c, [id]: chrome(change(c[id]?.dock ?? []), c[id]?.menus ?? []) }))
    const added = (id: string, count: number) => Array.from({ length: count }, (_, i) => item(`${id}-added-${i}`, `Added ${i + 1}`, '#888888'))
    Object.assign(window, {
      shellPage: {
        add: (id: string, count: number) => items(id, dock => [...added(id, count), ...dock]),
        remove: (id: string, count: number) => items(id, dock => dock.slice(count)),
        start: (id: string, count: number) => {
          setWorkspaces(ws => ws.map(w => (w.id === id ? { ...w, state: 'live' } : w)))
          items(id, dock => [...dock, ...added(id, count)])
        },
      },
    })
  }, [])
  const [frame, setFrame] = useState<SlideFrame | null>(null)
  const order = (id: string) => WORKSPACES.findIndex(w => w.id === id)
  const at = useRef(current)
  at.current = current
  const widthOf = useRef(0)
  const [swipes] = useState<SwipeController>(() =>
    createSwipeController({
      count: () => WORKSPACES.length,
      current: () => order(at.current),
      width: () => widthOf.current,
      reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      // The page's direction, as a host reads its shell page's: right to left, the next workspace is on the left.
      rightToLeft: () => getComputedStyle(document.documentElement).direction === 'rtl',
      clock: pageClock(),
      frame: setFrame,
      arrive: index => {
        setFrame(null)
        setCurrent(WORKSPACES[index]!.id)
      },
    }),
  )
  const area = useRef<HTMLDivElement>(null)
  const [request, setRequest] = useState<OverviewRequest | null>(() => {
    if (heldPinch === null) return null
    // Held: a pinch half way, its fingers still down.
    const feed = createPinchFeed()
    feed.push({ type: 'pinch', phase: 'begin', scale: 1 })
    feed.push({ type: 'pinch', phase: 'move', scale: 1 - heldPinch * (1 - OPEN_SCALE) })
    return { kind: 'pinch', feed }
  })
  const overview = useRef(false)
  overview.current = request !== null
  const [gate] = useState(() => createGestureGate({ swipes, overview: () => overview.current, start: feed => setRequest({ kind: 'pinch', feed }) }))
  // What a host does with the router's gestures: all of them through the gate.
  useEffect(() => (area.current ? watchSwipes(area.current, g => gate.gesture(g)) : undefined), [gate])
  useEffect(() => () => swipes.stop(), [swipes])
  const [covered, setCovered] = useState(Boolean(heldPose))
  // The garage and the mail were captured when last left; the current one is captured when asked.
  const [snapshots, setSnapshots] = useState<Record<string, string>>(() =>
    Object.fromEntries(WORKSPACES.filter(w => w.id !== 'notes' || heldPose).map(w => [w.id, capture(w.id, w.title)])),
  )

  const onSwitch = useCallback(
    (to: string, how: 'slide' | 'zoom') => {
      // For the browser checks, which read what the shell asked for.
      console.log('switch', to, how)
      if (request) return
      if (how === 'zoom') return setRequest({ kind: 'switch', to })
      swipes.slideTo(order(to))
    },
    [request, swipes],
  )

  const width = (widthOf.current = innerWidth - insets.left - insets.right)
  // Held: a swipe from the garage toward the mail, as the controller would draw it, once the width is known.
  useEffect(() => {
    if (heldSwipe === null || insets.left === 0) return
    swipes.gesture({ type: 'swipe', phase: 'begin', delta: 0 })
    swipes.gesture({ type: 'swipe', phase: 'move', delta: heldSwipe * width })
  }, [insets.left])
  const panels = frame
    ? [
        { id: WORKSPACES[frame.from]!.id, x: frame.offsets.leaving, opacity: 1 },
        ...(frame.to === frame.from ? [] : [{ id: WORKSPACES[frame.to]!.id, x: frame.offsets.arriving, opacity: frame.fade ?? 1 }]),
      ]
    : [{ id: current, x: 0, opacity: 1 }]

  // The page over the apps' views while a menu of the bar is open, so the menu shows; the shell clears its ground over them.
  const [menuOpen, setMenuOpen] = useState(false)
  const [stackOpen, setStackOpen] = useState(false)
  const [dockHover, setDockHover] = useState(false)
  const lifted = menuOpen || stackOpen || dockHover

  return (
    <>
      <div style={{ position: 'relative', zIndex: lifted ? 1 : 0 }}>
        <HostShell
          workspaces={workspaces}
          current={current}
          chrome={chromes}
          theme={THEME}
          onSwitch={onSwitch}
          onCommand={(app, target, id) => console.log('command', app, target, id)}
          onInsets={setInsets}
          onOverview={from => !request && setRequest({ kind: 'open', ...(from ? { from } : {}) })}
          switcher={params.get('switcher') !== '0'}
          menuBar={params.get('menubar') === '1'}
          hostMenus={HOST_MENUS}
          onHostMenu={id => console.log('host menu', id)}
          onMenuBarClose={reason => console.log('menu bar closed', reason)}
          onMenuBarOpenChange={setMenuOpen}
          onDockStackOpenChange={setStackOpen}
          onDockHoverChange={setDockHover}
          menuBarSearch={params.get('search') === '1' ? <input type="search" placeholder="Search" aria-label="Search" className="shell-page-search" /> : undefined}
          workspacesButton={workspacesButton}
          dockSide={params.get('dock') === 'bottom' ? 'bottom' : 'left'}
          drawsWallpaper={draws}
          {...(dockWorkspaces ? { dockWorkspaces, onAppSettings: (id: string) => console.log('settings', id) } : {})}
        />
      </div>
      {/* Where a host bounds the apps' views: inside the insets. */}
      <div ref={area} style={{ visibility: covered ? 'hidden' : 'visible', position: 'fixed', top: insets.top, left: insets.left, right: insets.right, bottom: insets.bottom, overflow: 'hidden' }}>
        {panels.map(p => {
          const w = WORKSPACES.find(x => x.id === p.id)!
          return (
            <div
              key={p.id}
              data-view={p.id}
              style={{
                position: 'absolute',
                inset: 0,
                transform: `translateX(${p.x}px)`,
                opacity: p.opacity,
                display: 'grid',
                placeItems: 'center',
                background: deskApps ? 'none' : `color-mix(in oklab, ${w.accent} 22%, var(--desk-ground))`,
                color: 'var(--desk-ink)',
                font: '600 22px var(--desk-font)',
                // An app's own view, which the page's forced palette never reaches.
                forcedColorAdjust: 'none',
              }}
            >
              {deskApps ? <DeskView title={w.title} /> : `${w.title}: the app’s own view`}
            </div>
          )
        })}
      </div>
      <HostOverview
        workspaces={workspaces}
        current={current}
        snapshots={snapshots}
        request={request}
        insets={insets}
        drawsWallpaper={draws}
        {...(heldPose ? { pose: heldPose } : {})}
        // A capture takes a few ms in a real host; here, a drawn picture after 15, promised so that the
        // same picture as last time still counts.
        onWantCapture={id =>
          new Promise<string>(resolve =>
            setTimeout(() => {
              const url = capture(id, WORKSPACES.find(w => w.id === id)!.title)
              setSnapshots(s => ({ ...s, [id]: url }))
              resolve(url)
            }, 15),
          )
        }
        onCover={() => setCovered(true)}
        onArrive={id => {
          setCurrent(id)
          setCovered(false)
          setRequest(null)
        }}
        onDismiss={() => {
          setCovered(false)
          setRequest(null)
        }}
      />
    </>
  )
}

/** An app's view as a Desk desktop: its stage, which draws the theme's wallpaper unless the host does, and a window. */
function DeskView({ title }: { readonly title: string }) {
  return (
    <div className="desk-stage" style={{ position: 'absolute', inset: 0 }}>
      <div className="desk-window" data-focused="" style={{ inset: '12% 22% 18% 16%', display: 'grid', placeItems: 'center', font: '600 18px var(--desk-font)' }}>
        {title}: a window
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Host />)
