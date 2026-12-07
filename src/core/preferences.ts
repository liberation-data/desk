/*
 * Where Desk keeps what a person chooses: the colour scheme, the look, the sounds. This browser's
 * localStorage unless the app gives a store of its own, such as one kept with the person's account.
 *
 * The head script (`colorSchemeScript`) runs before any app code, so it can only read localStorage. With
 * an app's store, Desk writes each value it reads or is told of through to localStorage under the same
 * key: the app's store is the truth, and localStorage a copy for the first paint.
 */
import { COLOR_SCHEME_KEY, LOOK_KEY } from './scheme.js'
import { tellEach } from './events.js'

export interface PreferenceStore {
  /**
   * The value kept under the key, or null when there is none. `undefined` while the store does not know yet,
   * as a remote store before its values arrive: Desk uses this browser's copy meanwhile.
   */
  get(key: string): string | null | undefined
  /** Keeps a value, or forgets it for null. */
  set(key: string, value: string | null): void
  /** Calls back when values change other than through `set`: arrived from a server, or set in another tab. Null: any key. */
  subscribe?(listener: (key: string | null) => void): () => void
}

/* What storage refused, as a private window or a full one does: it applies until the page is closed. */
const unstored = new Map<string, string | null>()

const storage = () => globalThis.localStorage

function readLocal(key: string): string | null {
  let kept: string | null | undefined
  try {
    kept = storage()?.getItem(key)
  } catch {
    // Unreadable: what was kept in memory, if anything.
  }
  return kept ?? unstored.get(key) ?? null
}

function writeLocal(key: string, value: string | null): void {
  try {
    if (value === null) storage()?.removeItem(key)
    else storage()?.setItem(key, value)
    unstored.delete(key)
  } catch {
    // What storage still holds is the old choice, read before this one, so it goes.
    unstored.set(key, value)
    try {
      storage()?.removeItem(key)
    } catch {
      // Unreadable too: then it is never read.
    }
  }
}

/** The default: this browser's localStorage, following changes made in its other tabs. */
export const localPreferences: PreferenceStore = {
  get: readLocal,
  set: writeLocal,
  subscribe(listener) {
    if (typeof window === 'undefined') return () => {}
    const fromAnotherTab = (event: StorageEvent) => listener(event.key)
    window.addEventListener('storage', fromAnotherTab)
    return () => window.removeEventListener('storage', fromAnotherTab)
  },
}

let store = localPreferences
const listeners = new Set<(key: string | null) => void>()
let unsubscribe: (() => void) | undefined
/* Every key Desk has asked for, so a change to "any key" brings all their copies up to date, the sounds' too. */
const keys = new Set([COLOR_SCHEME_KEY, LOOK_KEY])

/** A store's value, or undefined when it does not know yet or fails. */
function fromStore(key: string): string | null | undefined {
  try {
    return store.get(key)
  } catch {
    return undefined
  }
}

/* Brings this browser's copy up to the app's store, for the head script's next first paint. */
function copy(key: string): void {
  const value = fromStore(key)
  if (store !== localPreferences && value !== undefined && value !== readLocal(key)) writeLocal(key, value)
}

/** Tells everything that shows a choice that it may have changed. Null: any of them. */
export function preferenceChanged(key: string | null): void {
  ;(key === null ? [...keys] : [key]).forEach(copy)
  tellEach(listeners, listener => listener(key))
}

/** A remembered choice: the store's, or this browser's copy while the store does not know yet. */
export function getPreference(key: string): string | null {
  keys.add(key)
  const value = fromStore(key)
  return value === undefined ? readLocal(key) : value
}

/** Remembers a choice in the store, and in this browser's copy, and tells everything that shows it. */
export function setPreference(key: string, value: string | null): void {
  try {
    store.set(key, value)
  } catch {
    // The store refused: this browser's copy still has it.
  }
  if (store !== localPreferences) writeLocal(key, value)
  preferenceChanged(key)
}

/** Called with the key when a remembered choice changes, here, in the store, or in another tab. */
export function subscribePreferences(listener: (key: string | null) => void): () => void {
  if (!listeners.size) unsubscribe = store.subscribe?.(preferenceChanged)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    unsubscribe?.()
    unsubscribe = undefined
  }
}

/**
 * Keeps every choice Desk remembers in this store from now on; none puts localStorage back. `DeskShell`'s
 * `preferences` calls it. Its keys: `COLOR_SCHEME_KEY`, `LOOK_KEY`, `TEXT_SCALE_KEY`, `createFx`'s `storageKey` and the shell's `desk.shell.swipe`.
 */
export function setPreferenceStore(next: PreferenceStore = localPreferences): void {
  unsubscribe?.()
  store = next
  unsubscribe = listeners.size ? next.subscribe?.(preferenceChanged) : undefined
  preferenceChanged(null)
}
