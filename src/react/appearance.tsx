import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { deviceLook } from '../core/look.js'
import type { LookChoice } from '../core/look.js'
import { getPreference, preferenceChanged, setPreference, subscribePreferences } from '../core/preferences.js'
import { COLOR_SCHEME_KEY, LOOK_KEY } from '../core/scheme.js'
import { setTextScale, TEXT_SCALES, textScale } from '../core/textSize.js'
import type { ColorScheme } from '../core/scheme.js'
import type { Fx } from '../fx/fx.js'
import { RadioGroup, SegmentedControl } from './controls.js'
import { SoundsToggle } from './soundsToggle.js'

/*
 * APPEARANCE: the rows of Settings that change how the whole app looks and sounds, made once here so every
 * app has them the same way. The app chooses which rows: the colour scheme (light, dark or the system's),
 * the look (the window chrome: the device's, Mac, GNOME or Windows), its sounds, and a slot for a theme
 * picker of its own. An app whose named themes decide light or dark leaves the scheme out.
 *
 * The scheme, the look and the text size are remembered in this browser, under `desk.scheme`, `desk.look` and
 * `desk.textScale`, as a widget kept in front is. The scheme is `data-theme` on the root, which the stylesheet already reads; the look is
 * the desk's `look`, chosen here in place of the one the app passes.
 *
 * AN APP THAT RECEIVES ITS THEME FROM A HOST does not choose it: the host does, and sends it (an app in an
 * `AppFrame` with a `theme`, through the bridge). Then the scheme, the look and the app's theme slot are not
 * offered and not applied, nor is the text size, since the app follows the host's; sounds stay, being the
 * app's own. The app that
 * is the theme's source keeps them all.
 */

/** Which rows Appearance has. `true` is the colour scheme alone. */
export interface AppearanceRows {
  /** Light, dark or the system's. Leave out for an app whose named themes decide it. */
  readonly scheme?: boolean
  /** The scheme while the person has chosen none: `system` unless the app says. Give the head script the same. */
  readonly defaultScheme?: ColorScheme
  /** The window chrome: the device's, Mac, GNOME or Windows. */
  readonly look?: boolean
  /** The app's sounds: one switch, `SoundsToggle`. */
  readonly sounds?: Fx<string>
  /** What `sounds` silences, said under the switch. */
  readonly soundsDescription?: ReactNode
  /** The app's own theme picker, drawn after the scheme. */
  readonly theme?: ReactNode
  /**
   * Text size, from 90% to 150%, which every Desk text size follows. Shown with any other row unless this is
   * `false`; `true` shows it in an Appearance with no other row.
   */
  readonly textSize?: boolean
}

/** The rows an `appearance` declaration asks for: `true` is the scheme alone, left out is none. */
export const rowsOf = (appearance: boolean | AppearanceRows | undefined): AppearanceRows =>
  appearance === true ? { scheme: true } : appearance || {}

/** The rows left to show: none of the theme's when it comes from a host. */
export function shownRows(rows: AppearanceRows, fromHost: boolean): AppearanceRows {
  if (!fromHost) return rows
  const { sounds, soundsDescription } = rows
  return { ...(sounds ? { sounds } : {}), ...(soundsDescription != null ? { soundsDescription } : {}), textSize: false }
}

/** Whether any row is left to show: with none, Appearance is no section at all. */
export const hasRows = (rows: AppearanceRows): boolean =>
  Boolean(rows.scheme || rows.look || rows.sounds || drawsSomething(rows.theme) || rows.textSize)

/** Whether a slot draws anything: one left out (`offers && <Picker />`) as null, undefined, a boolean or '' is no row, line or mark; 0 is drawn. */
export const drawsSomething = (slot: ReactNode): boolean => slot != null && typeof slot !== 'boolean' && slot !== ''

/** Whether Appearance offers the text size: with any other row, unless the app says not. */
export const showsTextSize = (rows: AppearanceRows): boolean => rows.textSize ?? hasRows(rows)

/** A choice kept in the preference store, read by every part that shows it, here and in another tab. */
export function storedChoice<T extends string>(key: string, values: readonly T[]) {
  const now = (): T | null => values.find(v => v === getPreference(key)) ?? null
  const write = (value: T | null) => setPreference(key, value)
  const notify = () => preferenceChanged(key)
  return { now, write, subscribe: subscribePreferences, notify }
}

const scheme = storedChoice<ColorScheme>(COLOR_SCHEME_KEY, ['system', 'light', 'dark'])
const look = storedChoice<LookChoice>(LOOK_KEY, ['auto', 'mac', 'gnome', 'windows'])
const textSize = { subscribe: subscribePreferences, now: textScale }

/** The text size chosen in Appearance, kept current: 1 until one is chosen. */
export const useTextScale = (): number => useSyncExternalStore(textSize.subscribe, textSize.now, () => 1)

/*
 * The app's default, while the person has chosen none: what a desk with the scheme row says, `system` when
 * none does. Choosing the default itself forgets the choice, so a later default still applies.
 */
let fallback: ColorScheme = 'system'

/** The desk with the scheme row says what applies while nothing is chosen, until it unmounts. Returns that default. */
export function useDefaultColorScheme(active: boolean, given: ColorScheme | undefined): ColorScheme {
  const next = given ?? 'system'
  useLayoutEffect(() => {
    if (!active) return
    fallback = next
    scheme.notify()
    return () => {
      fallback = 'system'
      scheme.notify()
    }
  }, [active, next])
  return next
}

/** The scheme the person chose, or null while the app's default stands. */
export const useChosenColorScheme = (): ColorScheme | null => useSyncExternalStore(scheme.subscribe, scheme.now, () => null)

/** The colour scheme chosen in Appearance, or the app's default (`system` unless it gives one) until one is. */
export const colorScheme = (): ColorScheme => scheme.now() ?? fallback
/** Chooses a colour scheme, remembers it, and tells everything that shows it. */
export const setColorScheme = (next: ColorScheme): void => scheme.write(next === fallback ? null : next)
/** The colour scheme, kept current: for an app that tells a native shell, or themes something of its own. */
export const useColorScheme = (): ColorScheme => useSyncExternalStore(scheme.subscribe, colorScheme, () => 'system')

/** The look chosen in Appearance, or null when the person has not chosen one and the app's own stands. */
export const lookChoice = (): LookChoice | null => look.now()
/** Chooses a look, remembers it, and puts it on the desk in place of the app's own. */
export const setLookChoice = (next: LookChoice): void => look.write(next)
/** The look chosen in Appearance, kept current, or null while the app's own stands. */
export const useLookChoice = (): LookChoice | null => useSyncExternalStore(look.subscribe, lookChoice, () => null)

/** Puts the scheme on the page: `data-theme`, or none to follow the system through the stylesheet's media query. */
export function showColorScheme(next: ColorScheme, root: HTMLElement = document.documentElement): void {
  if (next === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', next)
}

/*
 * Whether a host sends this app its theme. The bridge an `AppFrame` puts in the page says so when the first
 * theme arrives; an app that knows some other way says `themeFromHost`.
 */
interface Bridge {
  readonly theme?: unknown
  onTheme?(handler: (theme: unknown) => void): void
}
const bridge = (): Bridge | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { desk?: Bridge }).desk)
const hostListeners = new Set<() => void>()
let watched: Bridge | undefined
let themed: Bridge | undefined

/**
 * Whether a host has sent this page its theme, through the bridge: then `data-theme` on the root is the
 * host's, and Appearance must not take it away as it hides. Read from the bridge itself, not only from its
 * handler, so a theme that came before the desk mounted is known on the first render, and the remembered
 * scheme is never put over it, not even for a frame.
 */
export const hostThemed = (): boolean => {
  const found = bridge()
  return found !== undefined && (found.theme != null || themed === found)
}

function watchBridge() {
  const found = bridge()
  if (!found?.onTheme || watched === found) return
  watched = found
  found.onTheme(() => {
    themed = found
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
  const found = useSyncExternalStore(subscribeHost, hostThemed, () => false)
  return declared ?? found
}

const SCHEMES = [
  { value: 'system', label: 'Follow the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: ColorScheme; label: string }[]

const LOOKS = [
  { value: 'mac', label: 'Mac', description: 'Coloured window buttons on the left.' },
  { value: 'gnome', label: 'GNOME', description: 'Round buttons on the right, the title centred.' },
  { value: 'windows', label: 'Windows', description: 'Square buttons on the right, the title at the start.' },
] as const satisfies readonly { value: LookChoice; label: string; description: string }[]

/* Automatic says which look it gives here, so the choice isn't a guess. */
const looks = () => [{ value: 'auto' as const, label: 'Automatic', description: `${LOOKS.find(l => l.value === deviceLook())!.label} on this device.` }, ...LOOKS]

/** What `AppearanceSettings` draws: the rows, and the look to show as chosen when the person has chosen none. */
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
      {rows.look && <RadioGroup label="Look" value={chosenLook} onChange={setLookChoice} options={looks()} />}
      {showsTextSize(rows) && <TextSizeChoice />}
      {rows.sounds && <SoundsToggle fx={rows.sounds} label="Sounds" description={rows.soundsDescription} />}
    </div>
  )
}

const percent = (scale: number) => `${Math.round(scale * 100)}%`

/**
 * The text size, as its five steps side by side: one press picks one, and the desk follows at once. Not a slider:
 * the page is laid out in text units, so a size taken live while dragging widened the slider's own track under the
 * pointer, which held the thumb back until the pointer was well past the next step (desk#306).
 */
function TextSizeChoice() {
  const scale = useTextScale()
  return (
    <div className="desk-text-size">
      {/* Seen as the row's label; the group is named by its own label, so this is not read twice. */}
      <span className="desk-label" aria-hidden="true">Text size</span>
      <SegmentedControl
        label="Text size"
        value={String(scale)}
        onChange={value => setTextScale(Number(value))}
        options={TEXT_SCALES.map(step => ({ value: String(step), label: percent(step) }))}
      />
    </div>
  )
}
