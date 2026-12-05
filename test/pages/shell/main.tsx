import { useCallback, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/dock.css'
import '../../../src/css/looks.css'
import '../../../src/css/shell.css'
import type { DeskChrome, DeskTheme } from '../../../src/core/index.js'
import { animate, HostOverview, HostShell, linear, planZoom, poseAt, slideOffsets, slidePlan } from '../../../src/shell/index.js'
import type { OverviewPose, OverviewRequest, ShellInsets, ShellWorkspace } from '../../../src/shell/index.js'

/*
 * A TEST PAGE FOR THE SHELL, standing in for a host. The "apps" are coloured panels where a host
 * would put each app's own view; switching slides them with the same functions a host's main process
 * would use. `?theme=dark` for dark; `?at=0.4` holds a slide from the first workspace to the second
 * at that progress, for a screenshot. A click in the switcher goes through the overview, and the
 * overview key opens it; `?overview=1` holds it open on the second workspace, the current one, and `?zoom=120` holds a click from the first
 * workspace to the second that many ms in. "Captures" are drawn pictures of the panels.
 */

const params = new URLSearchParams(location.search)
const mode = params.get('theme') === 'dark' ? 'dark' : 'light'
const held = params.has('at') ? Number(params.get('at')) : null
const heldPose: OverviewPose | undefined = params.has('overview')
  ? { zoom: 1, centre: Number(params.get('overview')) || 0, fog: 1, opacity: 1 }
  : params.has('zoom')
    ? poseAt(planZoom({ zoom: 0, centre: 0, fog: 0.6, opacity: 1 }, { zoom: 0, centre: 1, fog: 1, opacity: 1 }), Number(params.get('zoom')))
    : undefined

/** A stand-in for a host's capture of an app's view: its panel, drawn as a picture. */
const PANEL = { light: { notes: '#c9cff6', garage: '#f0d6cb', mail: '#c4e3df' }, dark: { notes: '#161a3b', garage: '#2a1e1a', mail: '#122826' } }
const capture = (id: string, title: string) => {
  const ink = mode === 'dark' ? '#e6e8ee' : '#1b1f27'
  const fill = PANEL[mode][id as keyof (typeof PANEL)['light']]
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1364" height="859"><rect width="1364" height="859" fill="${fill}"/><text x="682" y="438" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="${ink}" text-anchor="middle">${title}: the app’s own view</text></svg>`)}`
}

const WORKSPACES: ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, accent: '#5b57f5', state: 'live' },
  { id: 'garage', title: 'Garage', accent: '#e0752d', state: 'live' },
  { id: 'mail', title: 'Mail', accent: '#2a9d8f', state: 'suspended' },
]

const glyph = (text: string, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="${fill}"/><text x="20" y="27" font-family="sans-serif" font-size="18" fill="white" text-anchor="middle">${text}</text></svg>`)}`

const item = (id: string, label: string, fill: string, more: object = {}) =>
  ({ type: 'item', id, label, image: glyph(label[0]!, fill), running: false, focused: false, minimized: false, ...more }) as const

const chrome = (dock: DeskChrome['dock']): DeskChrome => ({ menus: [], dock, settings: [], about: null })

const CHROME: Record<string, DeskChrome> = {
  notes: chrome([
    item('notebook', 'Notebook', '#5b57f5', { running: true, focused: true }),
    item('search', 'Search', '#7a77ff', { badge: '3' }),
    { type: 'separator', id: 's' },
    item('trash', 'Trash', '#8890a0'),
  ]),
  garage: chrome([
    item('rides', 'Rides', '#e0752d', { running: true }),
    item('service', 'Service', '#c75b1a', { badge: '2' }),
    { type: 'stack', id: 'tools', label: 'Tools', image: glyph('T', '#a0522d'), items: [item('lift', 'Lift', '#a0522d')] },
  ]),
  mail: chrome([item('inbox', 'Inbox', '#2a9d8f', { badge: '' })]),
}

const THEME: DeskTheme = { mode, look: 'mac', tokens: {} }

function Host() {
  // A held overview is at rest, so the workspace it centres is the current one, as the switcher shows.
  const [current, setCurrent] = useState(params.has('overview') ? WORKSPACES[Number(params.get('overview')) || 0]!.id : 'notes')
  const [insets, setInsets] = useState<ShellInsets>({ top: 0, right: 0, bottom: 0, left: 0 })
  const [slide, setSlide] = useState<{ from: string; to: string; progress: number; kind: 'slide' | 'fade' } | null>(
    held === null ? null : { from: 'notes', to: 'garage', progress: held, kind: 'slide' },
  )
  const busy = useRef(false)
  const [request, setRequest] = useState<OverviewRequest | null>(null)
  const [covered, setCovered] = useState(Boolean(heldPose))
  // The garage and the mail were captured when last left; the current one is captured when asked.
  const [snapshots, setSnapshots] = useState<Record<string, string>>(() =>
    Object.fromEntries(WORKSPACES.filter(w => w.id !== 'notes' || heldPose).map(w => [w.id, capture(w.id, w.title)])),
  )

  const onSwitch = useCallback(
    (to: string, how: 'slide' | 'zoom') => {
      if (busy.current || request) return
      if (how === 'zoom') return setRequest({ kind: 'switch', to })
      busy.current = true
      const plan = slidePlan(matchMedia('(prefers-reduced-motion: reduce)').matches)
      const run = animate({
        durationMs: plan.durationMs,
        ...(plan.kind === 'fade' ? { curve: linear(plan.durationMs) } : {}),
        step: progress => setSlide({ from: current, to, progress, kind: plan.kind }),
      })
      void run.done.then(() => {
        busy.current = false
        setSlide(null)
        setCurrent(to)
      })
    },
    [current, request],
  )

  const width = innerWidth - insets.left - insets.right
  const order = (id: string) => WORKSPACES.findIndex(w => w.id === id)
  const panels = slide
    ? (() => {
        const direction = order(slide.to) > order(slide.from) ? 1 : -1
        const { leaving, arriving } = slide.kind === 'slide' ? slideOffsets(slide.progress, direction, width) : { leaving: 0, arriving: 0 }
        return [
          { id: slide.from, x: leaving, opacity: 1 },
          { id: slide.to, x: arriving, opacity: slide.kind === 'fade' ? slide.progress : 1 },
        ]
      })()
    : [{ id: current, x: 0, opacity: 1 }]

  return (
    <>
      <HostShell
        workspaces={WORKSPACES}
        current={current}
        chrome={CHROME}
        theme={THEME}
        onSwitch={onSwitch}
        onCommand={(app, target, id) => console.log('command', app, target, id)}
        onInsets={setInsets}
        onOverview={() => !request && setRequest({ kind: 'open' })}
      />
      {/* Where a host bounds the apps' views: inside the insets. */}
      <div style={{ visibility: covered ? 'hidden' : 'visible', position: 'fixed', top: insets.top, left: insets.left, right: insets.right, bottom: insets.bottom, overflow: 'hidden', pointerEvents: 'none' }}>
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
                background: `color-mix(in oklab, ${w.accent} 22%, var(--desk-ground))`,
                color: 'var(--desk-ink)',
                font: '600 22px var(--desk-font)',
              }}
            >
              {w.title}: the app’s own view
            </div>
          )
        })}
      </div>
      <HostOverview
        workspaces={WORKSPACES}
        current={current}
        snapshots={snapshots}
        request={request}
        insets={insets}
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
      />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Host />)
