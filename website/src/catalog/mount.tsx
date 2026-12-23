import { Component, useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { DeskProvider, SegmentedControl, useLook } from '../../../src/react/index.js'
import { showColorScheme } from '../../../src/react/appearance.js'
import { takeOffNamedTheme, wearTheme } from '../../../src/themes/theme.js'
import { lookChoice, schemeChoice, themeChoice } from './choices.js'
import { catalogTheme, THEME_CHOICES } from './themes.js'
import { isShown } from './types.js'
import type { CatalogEntry, Example } from './types.js'

/*
 * THE LIVE EXAMPLES. The pages are static HTML, with an empty placeholder where each example goes
 * (`data-catalog-mount="Button:rest:0"`: the component, the state or do/dont, the example's place). This finds
 * them, loads the entries they name, and draws every one with Desk's own React, through portals from a single
 * root under one DeskProvider, so the page's switches re-skin them all at once, as one desk's Appearance does.
 * Each example draws on its own: one that throws says so in its place, and the rest of the page stands.
 *
 * The switches use Desk's own mechanisms, with the catalog's own keys (./choices), so trying a look or a theme
 * here changes nothing in a Desk app on the same origin: the scheme goes on the root as Appearance puts it
 * (`showColorScheme`), the look is worn through DeskProvider's `look`, and a theme is put on and taken off by
 * src/themes (`wearTheme`, `takeOffNamedTheme`) as an app's is. The head script (`catalogHeadScript`, in
 * CatalogPage.astro) wears the kept ones before the first paint.
 *
 * One thing a desk does is left out: ⌘= ⌘- ⌘0 (Ctrl elsewhere). A DeskProvider takes them from the browser's zoom
 * to step the person's text size (`watchTextSizeKeys`), and keeps it under `desk.textScale`, which is theirs in
 * every Desk app on the origin. Here they zoom the page, as on any other page of the site: the desk is embedded,
 * so it is told not to take them (`textSizeKeys={false}`). It still shows the size the person chose.
 *
 * Nothing else the provider and the examples set up reaches past the page. test/website/catalog-mount.test.tsx holds
 * it to that: every example of every page, used every way, with the browser's keys pressed on each, must leave the
 * origin's storage, the history, the title and the browser's keys as they were, and listen outside its own elements
 * only to a short list. A new app-wide effect in Desk fails it there before it reaches a visitor's Desk apps.
 *
 * Once every example is drawn the root gets `data-catalog-ready`, for a screenshot to wait on.
 */

const entries = import.meta.glob<{ default: CatalogEntry }>('./components/*.tsx')

/** The example a placeholder names, or null when it names none. */
export function exampleFor(entry: CatalogEntry, kind: string, at: number): Example | null {
  if (kind === 'do' || kind === 'dont') return entry.doDont?.[at]?.[kind] ?? null
  const state = (entry.states as Record<string, (typeof entry.states)[keyof typeof entry.states] | undefined>)[kind]
  return state && isShown(state) ? (state.examples[at] ?? null) : null
}

/* One example, drawn on its own: one that throws shows what went wrong in its place, not a blank page. */
export class ExampleBoundary extends Component<{ readonly children: ReactNode }, { readonly error: Error | null }> {
  override state = { error: null as Error | null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // Still reported: a broken example is a bug in the component or its entry.
    console.error('catalog: an example could not be drawn', error, info.componentStack)
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <p className="catalog-failed" role="alert" data-catalog-failed="">
        This example couldn’t be drawn: {error.message || 'it threw'}. The browser’s console has the details.
      </p>
    )
  }
}

function Live({ view }: { readonly view: () => ReactNode }) {
  return <>{view()}</>
}

const SCHEMES = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const

function Switches() {
  const chosen = useSyncExternalStore(schemeChoice.subscribe, schemeChoice.now, () => null)
  const kept = useSyncExternalStore(themeChoice.subscribe, themeChoice.now, () => null)
  const look = useLook()
  const theme = THEME_CHOICES.find(t => t.value === kept) ?? THEME_CHOICES[0]!

  // A named theme is light or dark itself; with none on, the scheme chosen here goes on as Appearance puts it.
  useLayoutEffect(() => {
    const worn = catalogTheme(kept)
    if (worn) {
      wearTheme(worn)
      return
    }
    takeOffNamedTheme()
    document.documentElement.style.removeProperty('color-scheme')
    showColorScheme(chosen ?? 'system')
  }, [kept, chosen])

  return (
    <>
      <Switch label="Light or dark">
        <SegmentedControl
          label="Light or dark"
          size="small"
          options={SCHEMES}
          value={theme.scheme ?? chosen ?? 'system'}
          disabled={theme.scheme !== undefined}
          onChange={value => schemeChoice.write(value === 'system' ? null : value)}
        />
      </Switch>
      <Switch label="Look">
        <SegmentedControl
          label="Look"
          size="small"
          options={[{ value: 'mac', label: 'Mac' }, { value: 'gnome', label: 'GNOME' }, { value: 'windows', label: 'Windows' }]}
          value={look}
          onChange={lookChoice.write}
        />
      </Switch>
      <Switch label="Theme">
        <SegmentedControl label="Theme" size="small" options={THEME_CHOICES} value={theme.value} onChange={id => themeChoice.write(id === 'desk' ? null : id)} />
      </Switch>
      {theme.scheme && <span className="catalog-switch-note">{theme.label} is a {theme.scheme} theme, so it decides light or dark.</span>}
    </>
  )
}

/*
 * A switch with its name shown before it (HIG.md §2 Writing): "Desk" in the theme switch would otherwise read as the
 * crumb's Desk. The control is named the same for assistive technology, so the shown name is hidden from it rather than
 * read twice.
 */
function Switch({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="catalog-switch">
      <span className="catalog-switch-label" aria-hidden="true">{label}</span>
      {children}
    </div>
  )
}

function Catalog({ examples, switches }: { readonly examples: readonly (readonly [HTMLElement, Example])[]; readonly switches: HTMLElement | null }) {
  const look = useSyncExternalStore(lookChoice.subscribe, lookChoice.now, () => null)
  useEffect(() => {
    document.documentElement.dataset.catalogReady = ''
  }, [])
  return (
    <DeskProvider host={null} publishTheme={false} textSizeKeys={false} look={look ?? 'auto'}>
      {switches && createPortal(<Switches />, switches)}
      {examples.map(([slot, example], at) =>
        createPortal(
          <ExampleBoundary>
            <Live view={example.view} />
          </ExampleBoundary>,
          slot,
          String(at),
        ),
      )}
    </DeskProvider>
  )
}

/** Draws every example on the page, and the switches. */
export async function mountCatalog(): Promise<void> {
  const slots = [...document.querySelectorAll<HTMLElement>('[data-catalog-mount]')]
  const names = [...new Set(slots.map(slot => slot.dataset.catalogMount!.split(':')[0]!))]
  const loaded = new Map(
    await Promise.all(names.map(async name => [name, (await entries[`./components/${name}.tsx`]?.())?.default] as const)),
  )
  const examples = slots.flatMap(slot => {
    const [name, kind, at] = slot.dataset.catalogMount!.split(':')
    const entry = loaded.get(name!)
    const example = entry && kind ? exampleFor(entry, kind, Number(at)) : null
    return example ? [[slot, example] as const] : []
  })
  const root = document.createElement('div')
  root.hidden = true
  document.body.append(root)
  createRoot(root).render(<Catalog examples={examples} switches={document.querySelector('[data-catalog-switches]')} />)
}
