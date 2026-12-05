import { useCallback, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/dock.css'
import '../../../src/css/looks.css'
import '../../../src/css/shell.css'
import type { DeskChrome, DeskTheme } from '../../../src/core/index.js'
import { animate, HostShell, linear, slideOffsets, slidePlan } from '../../../src/shell/index.js'
import type { ShellInsets, ShellWorkspace } from '../../../src/shell/index.js'

/*
 * A TEST PAGE FOR THE SHELL, standing in for a host. The "apps" are coloured panels where a host
 * would put each app's own view; switching slides them with the same functions a host's main process
 * would use. `?theme=dark` for dark; `?at=0.4` holds a slide from the first workspace to the second
 * at that progress, for a screenshot.
 */

const params = new URLSearchParams(location.search)
const mode = params.get('theme') === 'dark' ? 'dark' : 'light'
const held = params.has('at') ? Number(params.get('at')) : null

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
  const [current, setCurrent] = useState(held === null ? 'notes' : 'notes')
  const [insets, setInsets] = useState<ShellInsets>({ top: 0, right: 0, bottom: 0, left: 0 })
  const [slide, setSlide] = useState<{ from: string; to: string; progress: number; kind: 'slide' | 'fade' } | null>(
    held === null ? null : { from: 'notes', to: 'garage', progress: held, kind: 'slide' },
  )
  const busy = useRef(false)

  const onSwitch = useCallback(
    (to: string) => {
      if (busy.current) return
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
    [current],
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
      />
      {/* Where a host bounds the apps' views: inside the insets. */}
      <div style={{ position: 'fixed', top: insets.top, left: insets.left, right: insets.right, bottom: insets.bottom, overflow: 'hidden', pointerEvents: 'none' }}>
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
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Host />)
