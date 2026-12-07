// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import { localSwipeStore, swipeToSwitch, SwipeToSwitchSetting } from '../../src/shell/index.js'
import type { SwipeSettingStore } from '../../src/shell/index.js'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const memory = (saved?: boolean): SwipeSettingStore & { saved: boolean | undefined } => {
  const store = {
    saved: saved as boolean | undefined,
    load: () => store.saved,
    save: (on: boolean) => {
      store.saved = on
    },
  }
  return store
}

describe('swipe to switch, the person’s setting (#192)', () => {
  it('is off until the person turns it on', () => {
    expect(swipeToSwitch(memory()).get()).toBe(false)
    expect(swipeToSwitch().get()).toBe(false)
  })

  it('keeps the person’s choice, either way, and tells each listener', () => {
    const store = memory()
    const setting = swipeToSwitch(store)
    const heard = vi.fn()
    const stop = setting.subscribe(heard)
    setting.set(true)
    expect(setting.get()).toBe(true)
    expect(store.saved).toBe(true)
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    setting.set(false)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(swipeToSwitch(memory(false)).get()).toBe(false)
    expect(swipeToSwitch(memory(true)).get()).toBe(true)
  })

  it('persists in this browser by default, and a fresh setting reads it back', () => {
    swipeToSwitch().set(true)
    expect(localStorage.getItem('desk.shell.swipe')).toBe('on')
    expect(swipeToSwitch().get()).toBe(true)
    swipeToSwitch().set(false)
    expect(localStorage.getItem('desk.shell.swipe')).toBe('off')
    expect(swipeToSwitch().get()).toBe(false)
    swipeToSwitch().set(true)
    expect(swipeToSwitch().get()).toBe(true)
  })

  it('takes anything else in storage, or storage that throws, as no choice', () => {
    localStorage.setItem('desk.shell.swipe', 'true')
    expect(localSwipeStore().load()).toBeUndefined()
    expect(swipeToSwitch().get()).toBe(false)
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    try {
      const setting = swipeToSwitch()
      expect(setting.get()).toBe(false)
      setting.set(true)
      expect(setting.get()).toBe(true)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })

  it('stores only a boolean, whatever a caller from JS passes', () => {
    const store = memory()
    const setting = swipeToSwitch(store)
    setting.set(true)
    // From JS, a truthy non-boolean is not "on": 'off' is a string.
    setting.set('off' as unknown as boolean)
    expect(setting.get()).toBe(false)
    expect(store.saved).toBe(false)
  })

  it('is the row a settings page shows: a switch, named, that applies at once', () => {
    const setting = swipeToSwitch(memory())
    render(<SwipeToSwitchSetting setting={setting} />)
    const toggle = screen.getByRole('switch', { name: 'Switch workspaces with a two-finger swipe' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(setting.get()).toBe(true)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    act(() => setting.set(false))
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('wired to the router as a host does: swipes go while it is on, and a pinch always', () => {
    const setting = swipeToSwitch(memory())
    const heard: string[] = []
    const router = createBroadcastRouter({ deliver: () => {}, gesture: (_, g) => heard.push(`${g.type} ${g.phase}`), swipe: () => setting.get() })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    const send = (type: 'swipe' | 'pinch', phase: 'begin' | 'end') =>
      router.receive('notes', { desk: DESK_PROTOCOL, kind: 'gesture', gesture: type === 'swipe' ? { type, phase, delta: 0 } : { type, phase, scale: 1 } })
    expect(send('swipe', 'begin')).toBe('not granted')
    send('pinch', 'begin')
    send('pinch', 'end')
    setting.set(true)
    send('swipe', 'begin')
    send('swipe', 'end')
    expect(heard).toEqual(['pinch begin', 'pinch end', 'swipe begin', 'swipe end'])
  })
})
