import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { getPreference, setPreference, subscribePreferences } from '../core/preferences.js'
import { deskStorageKey } from '../core/storageKey.js'
import { isApplePlatform } from '../core/shortcuts.js'
import { watchSwipes } from '../core/swipe.js'
import { Button, Toggle } from '../react/controls.js'
import { useLayer } from '../react/layers.js'

/*
 * SWIPE TO SWITCH: THE PERSON'S SETTING.
 *
 * An Alt + two-finger swipe (Option on a Mac) on an app's background moves between workspaces; a plain swipe
 * is the page's, and never does. The desktop or a gesture tool
 * may already act on two-finger swipes, and a page can't learn which, so one swipe would do two things.
 * The person decides, in the host's settings; until they do, it is off. A pinch, which opens the overview,
 * is not part of it.
 */

/** Where the choice is kept in Desk's preference store: the person's across the origin, so unscoped. */
const KEY = deskStorageKey(undefined, 'shell', 'swipe')

/** The setting a host hands its router (`swipe: () => setting.get()`) and its settings page. */
export interface SwipeToSwitch {
  /** On or off now: the person's choice, or off while they have made none. */
  get(): boolean
  set(on: boolean): void
  /** Called when it may have changed: here, in the host's preference store, or in another tab. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void
}

/**
 * The swipe setting, kept in Desk's preference store under `desk.shell.swipe` ('on' or 'off'): this browser's
 * localStorage unless the host gives its own (`setPreferenceStore`). Off until the person turns it on.
 */
export function swipeToSwitch(): SwipeToSwitch {
  return {
    get: () => getPreference(KEY) === 'on',
    set: on => setPreference(KEY, on === true ? 'on' : 'off'),
    subscribe: listener =>
      subscribePreferences(key => {
        if (key === null || key === KEY) listener()
      }),
  }
}

export interface SwipeToSwitchSettingProps {
  readonly setting: SwipeToSwitch
  /** A "Try a swipe" button under the switch, which shows whether an Alt + two-finger swipe reaches the page. Off by default. */
  readonly tryIt?: boolean
}

const never = () => () => {}

/** Alt as the person's keyboard names it: Option (⌥) on a Mac. */
const altKey = (apple: boolean) => (apple ? '⌥' : 'Alt')

/** How long the try-it area waits for a swipe before saying none arrived, in ms. */
export const SWIPE_TRY_MS = 5000

/** The row for a host's settings page: a switch that applies at once, and, if asked for, a place to try a swipe first. */
export function SwipeToSwitchSetting({ setting, tryIt = false }: SwipeToSwitchSettingProps) {
  // Off on a server, which can't read the person's choice, and while hydrating, so the page matches its HTML.
  const on = useSyncExternalStore(setting.subscribe, setting.get, () => false)
  // Alt on a server and while hydrating too; a Mac's ⌥ after.
  const alt = altKey(useSyncExternalStore(never, isApplePlatform, () => false))
  const [trying, setTrying] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const closed = useRef(false)
  const close = () => {
    closed.current = true
    setTrying(false)
  }
  // Closed, focus goes back to the button that opened it, once it is drawn again.
  useEffect(() => {
    if (trying || !closed.current) return
    closed.current = false
    opener.current?.focus()
  }, [trying])
  const toggle = (
    <Toggle
      checked={on}
      onChange={setting.set}
      label={`Switch workspaces with ${alt} + two-finger swipe`}
      description={`A plain two-finger swipe still scrolls. Leave this off if your system or a gesture tool already uses ${alt} with a two-finger swipe. A pinch still opens the overview.`}
    />
  )
  if (!tryIt) return toggle
  return (
    <div className="desk-swipe-setting">
      {toggle}
      {trying ? <SwipeTry alt={alt} onClose={close} /> : (
        <Button ref={opener} size="small" onClick={() => setTrying(true)}>
          Try a swipe
        </Button>
      )}
    </div>
  )
}

/*
 * Whether two-finger swipes reach this page can't be asked of the system, only seen: a swipe in the area
 * arrives as wheel events, or the desktop or a gesture tool took it first and nothing comes. So the area
 * listens, says so when one arrives, and after a few seconds of nothing says what that means.
 */
function SwipeTry({ alt, onClose }: { readonly alt: string; readonly onClose: () => void }) {
  const area = useRef<HTMLDivElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const [heard, setHeard] = useState<'waiting' | 'swipe' | 'nothing'>('waiting')
  // A layer, like a popover: Escape closes it before a sheet or dialog it sits in.
  useLayer(useId(), true, onClose)
  useEffect(() => {
    const element = area.current
    if (!element) return
    // Focus on Done, not the area: a swipe goes where the pointer is, and a ring on the area would hide its edge.
    done.current?.focus()
    const timer = setTimeout(() => setHeard(now => (now === 'waiting' ? 'nothing' : now)), SWIPE_TRY_MS)
    const stop = watchSwipes(element, gesture => gesture.type === 'swipe' && setHeard('swipe'), { isBackground: () => true })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])
  return (
    <div
      ref={area}
      className="desk-swipe-try"
      role="group"
      aria-label="Try a swipe"
    >
      <p role="status" className="desk-help">
        {heard === 'swipe'
          ? 'Swipe received: you can turn this on.'
          : heard === 'nothing'
            ? `Nothing arrived. Your system or a gesture tool uses ${alt} with two-finger swipes: leave this off, and use the Workspaces button or a pinch.`
            : `Hold ${alt} and swipe left or right here with two fingers.`}
      </p>
      <Button ref={done} size="small" onClick={onClose}>
        Done
      </Button>
    </div>
  )
}
