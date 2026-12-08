import { useSyncExternalStore } from 'react'
import { getPreference, setPreference, subscribePreferences } from '../core/preferences.js'
import { deskStorageKey } from '../core/storageKey.js'
import { Toggle } from '../react/controls.js'

/*
 * SWIPE TO SWITCH: THE PERSON'S SETTING.
 *
 * A two-finger swipe on an app's background moves between workspaces. The desktop or a gesture tool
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
}

/** The row for a host's settings page: a switch that applies at once. */
export function SwipeToSwitchSetting({ setting }: SwipeToSwitchSettingProps) {
  // Off on a server, which can't read the person's choice, and while hydrating, so the page matches its HTML.
  const on = useSyncExternalStore(setting.subscribe, setting.get, () => false)
  return (
    <Toggle
      checked={on}
      onChange={setting.set}
      label="Switch workspaces with a two-finger swipe"
      description="Leave this off if your system or a gesture tool already uses two-finger swipes. A pinch still opens the overview."
    />
  )
}
