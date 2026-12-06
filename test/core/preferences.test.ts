// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COLOR_SCHEME_KEY, getPreference, LOOK_KEY, setPreference, setPreferenceStore, subscribePreferences } from '../../src/core/index.js'
import type { PreferenceStore } from '../../src/core/index.js'
import { createFx } from '../../src/fx/index.js'

afterEach(() => {
  setPreferenceStore()
  localStorage.clear()
  vi.restoreAllMocks()
})

/** A store kept with the person's account: values the test hands it, and a way to say they arrived. */
function accountStore(values: Record<string, string | null | undefined> = {}) {
  const kept = { ...values }
  const told = new Set<(key: string | null) => void>()
  const store: PreferenceStore = {
    get: key => (key in kept ? kept[key] : null),
    set: (key, value) => void (kept[key] = value),
    subscribe: listener => (told.add(listener), () => told.delete(listener)),
  }
  const arrive = (next: Record<string, string | null>) => {
    Object.assign(kept, next)
    told.forEach(listener => listener(null))
  }
  return { store, kept, arrive }
}

describe('by default', () => {
  it('keeps choices in localStorage, as before, and follows other tabs', () => {
    setPreference(COLOR_SCHEME_KEY, 'dark')
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('dark')
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('dark')
    const heard = vi.fn()
    const stop = subscribePreferences(heard)
    window.dispatchEvent(new StorageEvent('storage', { key: LOOK_KEY }))
    expect(heard).toHaveBeenCalledWith(LOOK_KEY)
    stop()
    setPreference(COLOR_SCHEME_KEY, null)
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBeNull()
  })

  it('tolerates storage that throws: the choice holds until the page closes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    setPreference(COLOR_SCHEME_KEY, 'dark')
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('dark')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('dark')
  })
})

describe('an app’s own store', () => {
  it('is read and written for every choice, the sounds’ mute included', () => {
    const { store, kept } = accountStore({ [LOOK_KEY]: 'gnome' })
    setPreferenceStore(store)
    expect(getPreference(LOOK_KEY)).toBe('gnome')
    setPreference(COLOR_SCHEME_KEY, 'light')
    expect(kept[COLOR_SCHEME_KEY]).toBe('light')
    createFx().setMuted(true)
    expect(kept['desk-fx-muted']).toBe('yes')
    expect(createFx().muted()).toBe(true)
  })

  it('keeps this browser’s copy in step, for the head script', () => {
    const { store, arrive } = accountStore({ [COLOR_SCHEME_KEY]: 'dark' })
    setPreferenceStore(store)
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('dark')
    setPreference(COLOR_SCHEME_KEY, 'light')
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('light')
    const stop = subscribePreferences(() => {})
    arrive({ [COLOR_SCHEME_KEY]: null })
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBeNull()
    stop()
  })

  it('applies a change from the store as it arrives', () => {
    const { store, arrive } = accountStore()
    setPreferenceStore(store)
    const heard = vi.fn()
    const stop = subscribePreferences(heard)
    arrive({ [LOOK_KEY]: 'windows' })
    expect(heard).toHaveBeenCalled()
    expect(getPreference(LOOK_KEY)).toBe('windows')
    stop()
  })

  it('still loading, uses this browser’s copy rather than the default', () => {
    localStorage.setItem(COLOR_SCHEME_KEY, 'dark')
    const { store, arrive } = accountStore({ [COLOR_SCHEME_KEY]: undefined })
    setPreferenceStore(store)
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('dark')
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('dark')
    const stop = subscribePreferences(() => {})
    arrive({ [COLOR_SCHEME_KEY]: 'light' })
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('light')
    stop()
  })

  it('that throws is tolerated: this browser’s copy stands in', () => {
    localStorage.setItem(COLOR_SCHEME_KEY, 'dark')
    setPreferenceStore({
      get: () => {
        throw new Error('offline')
      },
      set: () => {
        throw new Error('offline')
      },
    })
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('dark')
    setPreference(COLOR_SCHEME_KEY, 'light')
    expect(getPreference(COLOR_SCHEME_KEY)).toBe('light')
  })
})

describe('swapping stores', () => {
  it('drops the old store’s subscription, and hears no other tab while an app’s store is set', () => {
    const first = accountStore()
    const second = accountStore()
    const heard = vi.fn()
    const stop = subscribePreferences(heard)
    setPreferenceStore(first.store)
    setPreferenceStore(second.store)
    heard.mockClear()
    first.arrive({ [LOOK_KEY]: 'gnome' })
    window.dispatchEvent(new StorageEvent('storage', { key: LOOK_KEY }))
    expect(heard).not.toHaveBeenCalled()
    second.arrive({ [LOOK_KEY]: 'windows' })
    expect(heard).toHaveBeenCalledWith(null)
    stop()
  })

  it('keeps this browser’s copy of the sounds’ mute in step too, when the store says any key changed', () => {
    const { store, arrive } = accountStore()
    setPreferenceStore(store)
    const fx = createFx()
    const stop = fx.subscribe(() => {})
    expect(fx.muted()).toBe(false)
    arrive({ 'desk-fx-muted': 'yes' })
    expect(localStorage.getItem('desk-fx-muted')).toBe('yes')
    stop()
  })
})
