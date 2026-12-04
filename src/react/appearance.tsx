import { useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { LookChoice } from '../core/look.js'
import type { Fx } from '../fx/fx.js'
import { RadioGroup, SegmentedControl } from './controls.js'
import { SoundsToggle } from './soundsToggle.js'

/*
 * APPEARANCE: the rows of Settings that change how the whole app looks and sounds, made once here so every
 * app has them the same way. The app chooses which rows: the colour scheme (light, dark or the system's),
 * the look (the window chrome: the device's, Mac, GNOME or Windows), its sounds, and a slot for a theme
 * picker of its own. An app whose named themes decide light or dark leaves the scheme out.
 *
 * The scheme and the look are remembered in this browser, under `desk.scheme` and `desk.look`, as a widget
 * kept in front is. The scheme is `data-theme` on the root, which the stylesheet already reads; the look is
 * the desk's `look`, chosen here in place of the one the app passes.
 *
 * AN APP THAT RECEIVES ITS THEME FROM A HOST does not choose it: the host does, and sends it (an app in an
 * `AppFrame` with a `theme`, through the bridge). Then the scheme, the look and the app's theme slot are not
 * offered and not applied, since the app follows the host's; sounds stay, being the app's own. The app that
 * is the theme's source keeps them all.
 */

export type ColorScheme = 'system' | 'light' | 'dark'

/** Which rows Appearance has. `true` is the colour scheme alone. */
export interface AppearanceRows {
  /** Light, dark or the system's. Leave out for an app whose named themes decide it. */
  readonly scheme?: boolean
  /** The window chrome: the device's, Mac, GNOME or Windows. */
  readonly look?: boolean
  /** The app's sounds: one switch, `SoundsToggle`. */
  readonly sounds?: Fx<string>
  /** What `sounds` silences, said under the switch. */
  readonly soundsDescription?: ReactNode
  /** The app's own theme picker, drawn after the scheme. */
  readonly theme?: ReactNode
}

export const rowsOf = (appearance: boolean | AppearanceRows | undefined): AppearanceRows =>
  appearance === true ? { scheme: true } : appearance || {}

/** The rows left to show: none of the theme's when it comes from a host. */
export function shownRows(rows: AppearanceRows, fromHost: boolean): AppearanceRows {
  if (!fromHost) return rows
  const { sounds, soundsDescription } = rows
  return { ...(sounds ? { sounds } : {}), ...(soundsDescription != null ? { soundsDescription } : {}) }
}

export const hasRows = (rows: AppearanceRows): boolean => Boolean(rows.scheme || rows.look || rows.sounds || rows.theme != null)

/* A choice kept in this browser, read by every part that shows it, here and in another tab. */
function storedChoice<T extends string>(key: string, values: readonly T[]) {
  const listeners = new Set<() => void>()
  const read = (): T | null => {
    try {
      const kept = globalThis.localStorage?.getItem(key)
      return values.find(v => v === kept) ?? null
    } catch {
      return null
    }
  }
  const write = (value: T | null) => {
    try {
      if (value === null) globalThis.localStorage?.removeItem(key)
      else globalThis.localStorage?.setItem(key, value)
    } catch {
      // Private windows and full storage: it applies until the page is closed.
      memory = value
    }
    listeners.forEach(listener => listener())
  }
  let memory: T | null = null
  const now = () => read() ?? memory
  const fromAnotherTab = (event: StorageEvent) => {
    if (event.key === null || event.key === key) listeners.forEach(listener => listener())
  }
  const subscribe = (listener: () => void) => {
    if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', fromAnotherTab)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', fromAnotherTab)
    }
  }
  return { now, write, subscribe }
}

const scheme = storedChoice<ColorScheme>('desk.scheme', ['system', 'light', 'dark'])
const look = storedChoice<LookChoice>('desk.look', ['auto', 'mac', 'gnome', 'windows'])

/** The colour scheme chosen in Appearance: `system` until one is. */
export const colorScheme = (): ColorScheme => scheme.now() ?? 'system'
/** Chooses a colour scheme, remembers it, and tells everything that shows it. */
export const setColorScheme = (next: ColorScheme): void => scheme.write(next === 'system' ? null : next)
/** The colour scheme, kept current: for an app that tells a native shell, or themes something of its own. */
export const useColorScheme = (): ColorScheme => useSyncExternalStore(scheme.subscribe, colorScheme, () => 'system')

/** The look chosen in Appearance, or null when the person has not chosen one and the app's own stands. */
export const lookChoice = (): LookChoice | null => look.now()
export const setLookChoice = (next: LookChoice): void => look.write(next)
export const useLookChoice = (): LookChoice | null => useSyncExternalStore(look.subscribe, lookChoice, () => null)

/** Puts the scheme on the page: `data-theme`, or none to follow the system through the stylesheet's media query. */
export function showColorScheme(next: ColorScheme, root: HTMLElement = document.documentElement): void {
  if (next === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', next)
}

/**
 * For the page's `<head>`, before anything paints: the remembered scheme on the root, so a dark choice does
 * not open light for a moment while the app loads.
 */
export const COLOR_SCHEME_SCRIPT =
  'try{var s=localStorage.getItem("desk.scheme");if(s=="light"||s=="dark")document.documentElement.setAttribute("data-theme",s)}catch(e){}'

/*
 * Whether a host sends this app its theme. The bridge an `AppFrame` puts in the page says so when the first
 * theme arrives; an app that knows some other way says `themeFromHost`.
 */
interface Bridge {
  readonly theme?: unknown
  onTheme?(handler: (theme: unknown) => void): void
}
const hostListeners = new Set<() => void>()
let themed = false
let watching = false

function watchBridge() {
  if (watching || typeof window === 'undefined') return
  const bridge = (window as unknown as { desk?: Bridge }).desk
  if (!bridge?.onTheme) return
  watching = true
  bridge.onTheme(() => {
    if (themed) return
    themed = true
    hostListeners.forEach(listener => listener())
  })
}

const subscribeHost = (listener: () => void) => {
  watchBridge()
  hostListeners.add(listener)
  return () => void hostListeners.delete(listener)
}

/** Whether this app takes its theme from a host: as declared, or else as the bridge has found. */
export function useThemeFromHost(declared: boolean | undefined): boolean {
  const found = useSyncExternalStore(subscribeHost, () => themed, () => false)
  return declared ?? found
}

const SCHEMES = [
  { value: 'system', label: 'Follow the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: ColorScheme; label: string }[]

const LOOKS = [
  { value: 'auto', label: 'Automatic' },
  { value: 'mac', label: 'Mac' },
  { value: 'gnome', label: 'GNOME' },
  { value: 'windows', label: 'Windows' },
] as const satisfies readonly { value: LookChoice; label: string }[]

export interface AppearanceSettingsProps {
  readonly rows: AppearanceRows
  /** The look the desk wears when the person has chosen none: the app's own. */
  readonly look: LookChoice
}

/** The Appearance rows: what Settings shows, or what an app's own Settings window can draw. */
export function AppearanceSettings({ rows, look: appLook }: AppearanceSettingsProps) {
  const chosenScheme = useColorScheme()
  const chosenLook = useLookChoice() ?? appLook
  return (
    <div className="desk-fields">
      {rows.scheme && <RadioGroup label="Colour scheme" value={chosenScheme} onChange={setColorScheme} options={SCHEMES} />}
      {rows.theme}
      {rows.look && (
        <div className="desk-field">
          <span className="desk-label" aria-hidden="true">Look</span>
          <SegmentedControl label="Look" options={LOOKS} value={chosenLook} onChange={setLookChoice} />
        </div>
      )}
      {rows.sounds && <SoundsToggle fx={rows.sounds} label="Sounds" description={rows.soundsDescription} />}
    </div>
  )
}
