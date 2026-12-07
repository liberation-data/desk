import { useSyncExternalStore } from 'react'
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

/** Where the choice is kept. Synchronous: the router asks it as each swipe begins. */
export interface SwipeSettingStore {
  /** The person's choice, or undefined while they have made none. */
  load(): boolean | undefined
  save(on: boolean): void
}

/** The setting a host hands its router (`swipe: () => setting.get()`) and its settings page. */
export interface SwipeToSwitch {
  /** On or off now: the person's choice, or off while they have made none. */
  get(): boolean
  set(on: boolean): void
  /** Called after each `set`; returns the unsubscribe. */
  subscribe(listener: () => void): () => void
}

/** Keeps the choice in this browser, under `desk.shell.swipe`: the person's across the origin, so unscoped. */
export function localSwipeStore(): SwipeSettingStore {
  const name = deskStorageKey(undefined, 'shell', 'swipe')
  return {
    load() {
      try {
        const raw = globalThis.localStorage?.getItem(name)
        return raw === 'on' ? true : raw === 'off' ? false : undefined
      } catch {
        return undefined
      }
    },
    save(on) {
      try {
        globalThis.localStorage?.setItem(name, on ? 'on' : 'off')
      } catch {
        // Private windows and full storage: the choice holds until the page closes.
      }
    },
  }
}

/** The swipe setting, kept in `store` (this browser's localStorage when left out): off until the person turns it on. */
export function swipeToSwitch(store: SwipeSettingStore = localSwipeStore()): SwipeToSwitch {
  const listeners = new Set<() => void>()
  let on = store.load() === true
  return {
    get: () => on,
    set(next) {
      on = next === true
      store.save(on)
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export interface SwipeToSwitchSettingProps {
  readonly setting: SwipeToSwitch
}

/** The row for a host's settings page: a switch that applies at once. */
export function SwipeToSwitchSetting({ setting }: SwipeToSwitchSettingProps) {
  const on = useSyncExternalStore(setting.subscribe, setting.get, setting.get)
  return (
    <Toggle
      checked={on}
      onChange={setting.set}
      label="Switch workspaces with a two-finger swipe"
      description="Turn this off if your system or a gesture tool already uses two-finger swipes. A pinch still opens the overview."
    />
  )
}
