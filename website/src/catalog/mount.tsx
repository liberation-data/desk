import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { DeskProvider, SegmentedControl, setColorScheme, setLookChoice, useColorScheme, useLook, useLookChoice } from '../../../src/react/index.js'
import { showColorScheme } from '../../../src/react/appearance.js'
import { useNamedThemes } from '../../../src/themes/index.js'
import { forgetNamedTheme } from '../../../src/themes/theme.js'
import { CATALOG_THEMES, THEME_CHOICES } from './themes.js'
import { isShown } from './types.js'
import type { CatalogEntry, Example } from './types.js'

/*
 * THE LIVE EXAMPLES. The pages are static HTML, with an empty placeholder where each example goes
 * (`data-catalog-mount="Button:rest:0"`: the component, the state or do/dont, the example's place). This finds
 * them, loads the entries they name, and draws every one with Desk's own React, through portals from a single
 * root under one DeskProvider, so the page's switches re-skin them all at once, as one desk's Appearance does.
 *
 * The switches are Desk's own mechanisms: the scheme is `desk.scheme` (COLOR_SCHEME_KEY) put on the root as
 * Appearance puts it, the look is `desk.look` (LOOK_KEY) worn through DeskProvider's `look`, and a theme is a
 * named theme from `./themes`, put on and taken off by src/themes as an app's is. The head scripts
 * (CatalogPage.astro) wear the kept ones before the first paint.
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

function Live({ view }: { readonly view: () => ReactNode }) {
  return <>{view()}</>
}

const dark = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)')
const systemDark = () => dark?.matches ?? false
const watchSystem = (change: () => void) => {
  dark?.addEventListener('change', change)
  return () => dark?.removeEventListener('change', change)
}

function Switches() {
  const named = useNamedThemes(CATALOG_THEMES)
  const chosen = useColorScheme()
  const isDark = useSyncExternalStore(watchSystem, systemDark, () => false)
  const look = useLook()
  const theme = THEME_CHOICES.find(t => t.value === named.current) ?? THEME_CHOICES[0]!
  // A named theme is light or dark itself; with none on, the scheme is the person's.
  const scheme = theme.scheme ?? (chosen === 'system' ? (isDark ? 'dark' : 'light') : chosen)

  // As Appearance puts the scheme on, unless a named theme has: then its own light or dark stands.
  useLayoutEffect(() => {
    if (!named.current) showColorScheme(chosen)
  }, [chosen, named.current])

  const chooseTheme = (id: string) => {
    if (id !== 'desk') return named.choose(id)
    forgetNamedTheme()
    // The theme's light or dark goes with it: the person's scheme, as useNamedThemes does for a theme no longer listed.
    showColorScheme(chosen)
  }

  return (
    <>
      <SegmentedControl
        label="Light or dark"
        size="small"
        options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]}
        value={scheme}
        disabled={theme.scheme !== undefined}
        onChange={setColorScheme}
      />
      <SegmentedControl
        label="Look"
        size="small"
        options={[{ value: 'mac', label: 'Mac' }, { value: 'gnome', label: 'GNOME' }, { value: 'windows', label: 'Windows' }]}
        value={look}
        onChange={setLookChoice}
      />
      <SegmentedControl label="Theme" size="small" options={THEME_CHOICES} value={theme.value} onChange={chooseTheme} />
      {theme.scheme && <span className="catalog-switch-note">{theme.label} is a {theme.scheme} theme, so it decides light or dark.</span>}
      {named.failure && <span className="catalog-switch-note" role="status">{named.failure}</span>}
    </>
  )
}

function Catalog({ examples, switches }: { readonly examples: readonly (readonly [HTMLElement, Example])[]; readonly switches: HTMLElement | null }) {
  const choice = useLookChoice()
  useEffect(() => {
    document.documentElement.dataset.catalogReady = ''
  }, [])
  return (
    <DeskProvider host={null} publishTheme={false} look={choice ?? 'auto'}>
      {switches && createPortal(<Switches />, switches)}
      {examples.map(([slot, example], at) => createPortal(<Live view={example.view} />, slot, String(at)))}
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
