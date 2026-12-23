import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { setPreference, subscribePreferences } from '../core/preferences.js'
import { isPlainValue } from '../core/theme.js'
import { colorScheme, showColorScheme, storedChoice } from '../react/appearance.js'
import { useWearsHostTheme } from '../react/context.js'
import { Button, RadioGroup, SegmentedControl } from '../react/controls.js'
import { THEME_KEY, THEME_ROTATION_KEY, THEME_WALLPAPER_KEY } from './keys.js'
import { rotationIndex, untilNextRotation } from './rotation.js'
import type { ThemeRotation } from './rotation.js'
import { applyNamedTheme, cachedTheme, forgetNamedTheme, listedThemes, showWallpaper, takeOffNamedTheme, wallpaperOf, wearCachedTheme } from './theme.js'
import type { NamedTheme, ThemeSource } from './theme.js'

/*
 * The rows of Appearance for named themes, for `appearance.theme`: the picker, rotation and the wallpaper.
 * Every choice lives in Desk's preference store, so the rows, a keeper mounted at the app's root, other
 * tabs and the head script all read the same ones.
 */

/** Which picture the desk shows behind the windows. */
export type WallpaperChoice = 'theme' | 'own' | 'none'

/** The person's own picture: where it is kept is the app's business, so choosing and forgetting it are too. */
export interface ThemeWallpaper {
  /**
   * The person's picture, a URL, a path from the root (`/…`) or a `data:` image, since it is kept for the
   * next first paint (a `blob:` URL, which dies with the page, is refused); none until they choose one. One that arrives after `choose`, or
   * replaces another, is shown; one that arrives unasked (the app's copy loading late) leaves the choice.
   */
  readonly own?: string | undefined
  /**
   * Asks the person for a picture (a file chooser, say); the app keeps it and passes it back as `own`. It may
   * return a promise of `false` when the person cancels, so a picture that arrives after is taken as unasked.
   */
  readonly choose: () => void | PromiseLike<unknown>
  /** Forgets the person's picture. */
  readonly clear: () => void
}

/** Named themes as a component sees them, and the ways to change them. */
export interface NamedThemes {
  /** The source's list, or null until it arrives. */
  readonly themes: readonly NamedTheme[] | null
  /** The id of the theme on now, or null while the app's stylesheet stands. */
  readonly current: string | null
  /** Why the last change didn't happen, while it is news; the current theme stayed. */
  readonly failure: string | null
  readonly rotation: ThemeRotation
  readonly wallpaper: WallpaperChoice
  /** Puts a theme on by hand, which turns rotation off. */
  choose(id: string): void
  setRotation(rotation: ThemeRotation): void
  setWallpaper(choice: WallpaperChoice): void
}

const rotationChoice = storedChoice<ThemeRotation>(THEME_ROTATION_KEY, ['hourly', 'daily', 'weekly'])
const wallpaperChoice = storedChoice<WallpaperChoice>(THEME_WALLPAPER_KEY, ['own', 'none'])
const rotationNow = (): ThemeRotation => rotationChoice.now() ?? 'off'
const wallpaperNow = (): WallpaperChoice => wallpaperChoice.now() ?? 'theme'
const currentNow = () => cachedTheme()?.id ?? null

/* The picture to show with a theme, for a choice: the person's falls back to the one kept, for a keeper given none. */
function pictureFor(theme: NamedTheme | undefined, choice: WallpaperChoice, own: string | undefined): string | null {
  if (choice === 'none') return null
  if (choice === 'own') return own ?? cachedTheme()?.wallpaper ?? null
  return theme?.wallpaper ?? null
}

/*
 * The person's ask for a picture of their own (the rows' Choose Picture…), so the next one to arrive is shown;
 * null when there is none. A picture that arrives unasked is the app's copy loading late, and the choice made
 * stands. The ask ends when the chooser says it was cancelled, or when the person chooses a wallpaper after it.
 */
let pictureAsked: object | null = null

function askForPicture(wallpaper: ThemeWallpaper): void {
  const ask = {}
  pictureAsked = ask
  const asked = wallpaper.choose()
  // Only this ask's cancel: a later one is the person's newer ask. A chooser that fails still goes unhandled, as before.
  void Promise.resolve(asked).then(chosen => void (chosen === false && pictureAsked === ask && (pictureAsked = null)))
}

/* Sources whose kept theme has been loaded afresh this page, so an app's changed palette reaches the cache once. */
const refreshed = new WeakSet<ThemeSource>()

/**
 * Named themes from `source`, kept on: the kept one worn at once (for a page without the head script), then
 * loaded afresh; the clock's when rotation is on, changing at each boundary while mounted; the source's
 * `default` when nothing was chosen. The rows use it; mount it at the app's root as well, so rotation goes
 * on while Settings is closed. `own` is the person's picture, as `ThemeWallpaper.own`. Give the same `source`
 * each render (a module constant, or memoised): a new one is a new list, loaded again.
 *
 * In a desk that wears its host's theme (as `DeskProvider` decides), it puts nothing on and takes the named
 * theme off, leaving the host's tokens: one desktop in a palette of its own would break the host's look.
 */
export function useNamedThemes(source: ThemeSource, own?: string): NamedThemes {
  const [themes, setThemes] = useState<readonly NamedTheme[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const current = useSyncExternalStore(subscribePreferences, currentNow, () => null)
  const rotation = useSyncExternalStore<ThemeRotation>(subscribePreferences, rotationNow, () => 'off')
  const wallpaper = useSyncExternalStore<WallpaperChoice>(subscribePreferences, wallpaperNow, () => 'theme')
  // The person's or the clock's latest ask, one per ask: the same theme asked again after another is a new one.
  const wanted = useRef<{ readonly id: string } | null>(null)
  const hosted = useWearsHostTheme()
  // The person's picture as last seen: a theme that lands shows the wallpaper chosen then, not when it was asked for.
  const shownOwn = useRef(own)

  useLayoutEffect(() => {
    if (hosted) {
      // A slower load put on before the host's theme came says nothing either.
      wanted.current = null
      return takeOffNamedTheme()
    }
    wearCachedTheme()
    return subscribePreferences(key => void ((key === null || key === THEME_KEY) && wearCachedTheme()))
  }, [hosted])

  useEffect(() => {
    let live = true
    // A list that throws rather than rejects fails the same way.
    new Promise<unknown>(resolve => resolve(source.list())).then(
      list => live && setThemes(listedThemes(list)),
      () => live && setThemes([]),
    )
    return () => void (live = false)
  }, [source])

  const put = useCallback(
    (theme: NamedTheme) => {
      if (hosted) return
      const ask = { id: theme.id }
      wanted.current = ask
      void applyNamedTheme(source, theme, pictureFor(theme, wallpaperNow(), own)).then(result => {
        // A slower, earlier choice says nothing once another was made, even of this same theme.
        if (wanted.current !== ask) return
        // Only one still loading or failed is held back from asking again: once on, it is the kept theme.
        if (result.ok) {
          wanted.current = null
          const picture = pictureFor(theme, wallpaperNow(), shownOwn.current)
          if (wallpaperOf(picture) !== cachedTheme()?.wallpaper) showWallpaper(picture)
        }
        const stays = themes?.find(t => t.id === currentNow())?.name
        setFailure(result.ok ? null : `Couldn’t change to ${theme.name}: ${result.reason}. ${stays ? `${stays} stays on.` : 'Nothing changed.'}`)
      })
    },
    [source, own, themes, hosted],
  )

  // What should be on: the clock's, else the kept one loaded afresh once, else the source's default.
  useEffect(() => {
    if (hosted || !themes?.length) return
    const at = rotationIndex(rotation, themes.length)
    const kept = currentNow()
    // A kept theme the source no longer lists gives way to the default, as if none were kept; with none, it goes.
    const theme = at !== null ? themes[at] : (themes.find(t => t.id === kept) ?? themes.find(t => t.id === source.default))
    // One still loading, or asked for and failed, waits for the next period, a new list or the person: the
    // clock is checked every minute, and a source that is down should not be asked again each time.
    if (theme && ((theme.id !== kept && theme.id !== wanted.current?.id) || !refreshed.has(source))) {
      refreshed.add(source)
      put(theme)
    } else if (!theme && kept !== null && !themes.some(t => t.id === kept)) {
      forgetNamedTheme()
      // The theme's light or dark goes with it: the person's scheme, as a reload's head script would give.
      showColorScheme(colorScheme())
    }
    const wait = untilNextRotation(rotation)
    if (wait === null) return
    // A minute at most: a timer counts only time awake, so one set before a computer sleeps fires late.
    const timer = setTimeout(() => setTick(n => n + 1), Math.min(wait, 60_000))
    return () => clearTimeout(timer)
    // Not on `put`: it changes with `own`, which is no reason to put a theme on again.
  }, [themes, rotation, tick, source, hosted])

  // A picture the person asked for, or one replacing theirs, is what they chose it for: show it.
  useEffect(() => {
    if (hosted) return
    if (own === shownOwn.current) {
      // With no theme on, none keeps the person's picture for the page: shown here, as it was chosen.
      if (own && wallpaperNow() === 'own' && !cachedTheme()) showWallpaper(own)
      return
    }
    const chosen = pictureAsked !== null || shownOwn.current !== undefined || wallpaperNow() === 'own'
    shownOwn.current = own
    if (own && chosen) {
      pictureAsked = null
      setPreference(THEME_WALLPAPER_KEY, 'own')
      showWallpaper(own)
    } else if (wallpaperNow() === 'own') {
      setPreference(THEME_WALLPAPER_KEY, null)
      showWallpaper(pictureFor(themes?.find(t => t.id === currentNow()), 'theme', undefined))
    }
  }, [own, themes, hosted])

  return {
    themes,
    current,
    failure,
    rotation,
    wallpaper,
    choose(id) {
      const theme = themes?.find(t => t.id === id)
      if (!theme) return
      setPreference(THEME_ROTATION_KEY, null)
      put(theme)
    },
    setRotation(next) {
      // The person asking for the clock's theme again asks again for one that failed.
      wanted.current = null
      setPreference(THEME_ROTATION_KEY, next === 'off' ? null : next)
    },
    setWallpaper(choice) {
      // A choice made after Choose Picture… stands over the picture asked for, should it still come.
      pictureAsked = null
      setPreference(THEME_WALLPAPER_KEY, choice === 'theme' ? null : choice)
      if (!hosted) showWallpaper(pictureFor(themes?.find(t => t.id === currentNow()), choice, own))
    },
  }
}

/** A theme's colours side by side, filling the radio's picture, which clips them to its corners. Only plain colours: nothing that loads. */
function Swatch({ colours }: { readonly colours: readonly string[] }) {
  return (
    <span style={{ display: 'flex', width: '100%', height: '100%' }}>
      {colours.filter(c => isPlainValue(c)).map((colour, i) => (
        <span key={i} style={{ flex: 1, background: colour }} />
      ))}
    </span>
  )
}

const ROTATION_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
] as const satisfies readonly { value: ThemeRotation; label: string }[]

/** What `NamedThemeRows` draws from: the app's themes, and which of the optional rows it wants. */
export interface NamedThemeRowsProps {
  readonly source: ThemeSource
  /** The row that changes the theme by itself through the list. Shown unless `false`. */
  readonly rotation?: boolean
  /**
   * The person's own picture. With it, the wallpaper row offers it; without it, the row offers the theme's
   * picture or none, and only when some theme has one.
   */
  readonly wallpaper?: ThemeWallpaper
}

/**
 * Appearance's rows for named themes: `settings: { appearance: { look: true, theme: <NamedThemeRows source={…} /> } }`.
 * Leave the scheme row out: each theme decides light or dark.
 */
export function NamedThemeRows({ source, rotation = true, wallpaper }: NamedThemeRowsProps) {
  const named = useNamedThemes(source, wallpaper?.own)
  const list = named.themes ?? []
  const current = list.find(t => t.id === named.current)
  const showsWallpaper = wallpaper !== undefined || list.some(t => t.wallpaper)
  const noPicture = current ? `${current.name} has no picture.` : 'No theme is on.'
  // Remove Picture goes with the picture: the keyboard it had moves to Choose Picture…, not to the page.
  const choosePicture = useRef<HTMLButtonElement>(null)
  const removing = useRef(false)
  const own = wallpaper?.own
  useEffect(() => {
    if (own || !removing.current) return
    removing.current = false
    const active = document.activeElement
    if (!active || active === document.body) choosePicture.current?.focus()
  }, [own])
  return (
    <>
      <div className="desk-field">
        {/* A choice between pictures (HIG §6 Selection): radios, each with its swatch as the picture. */}
        <RadioGroup
          label="Theme"
          value={named.current}
          onChange={named.choose}
          options={list.map(theme => ({
            value: theme.id,
            label: theme.name,
            ...(theme.description ? { description: theme.description } : {}),
            ...(theme.swatch?.length ? { picture: <Swatch colours={theme.swatch} /> } : {}),
          }))}
        />
        {/* There before it has anything to say, so a screen reader hears the failure when it comes. */}
        <p className="desk-help" role="status">
          {named.failure}
        </p>
      </div>
      {rotation && (
        <div className="desk-field">
          <span className="desk-label" aria-hidden="true">Change theme</span>
          <SegmentedControl label="Change theme" options={ROTATION_OPTIONS} value={named.rotation} onChange={named.setRotation} />
        </div>
      )}
      {showsWallpaper && (
        <div className="desk-field">
          <RadioGroup<WallpaperChoice>
            label="Wallpaper"
            value={named.wallpaper}
            onChange={named.setWallpaper}
            options={[
              { value: 'theme', label: 'The theme’s own', ...(current?.wallpaper ? {} : { disabled: true, description: noPicture }) },
              // Unavailable until there is one, so arrowing through the choices never opens a file chooser.
              ...(wallpaper ? [{ value: 'own' as const, label: 'Your own picture', ...(wallpaper.own ? {} : { disabled: true, description: 'Choose one to use it.' }) }] : []),
              { value: 'none', label: 'None' },
            ]}
          />
          {wallpaper && (
            <div style={{ display: 'flex', gap: 'var(--desk-space-2)' }}>
              <Button ref={choosePicture} size="small" onClick={() => askForPicture(wallpaper)}>Choose Picture…</Button>
              {wallpaper.own && <Button size="small" onClick={() => ((removing.current = true), wallpaper.clear())}>Remove Picture</Button>}
            </div>
          )}
        </div>
      )}
    </>
  )
}
