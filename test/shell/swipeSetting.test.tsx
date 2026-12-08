// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL, setPreferenceStore } from '../../src/core/index.js'
import type { PreferenceStore } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import { Sheet } from '../../src/react/index.js'
import { SWIPE_TRY_MS, swipeToSwitch, SwipeToSwitchSetting } from '../../src/shell/index.js'

beforeEach(() => localStorage.clear())
afterEach(() => (cleanup(), setPreferenceStore()))

/** A host's own preference store, as one kept with the person's account: `changed` is a value arriving from it. */
const memory = (kept: Record<string, string> = {}) => {
  const listeners = new Set<(key: string | null) => void>()
  const store: PreferenceStore & { kept: Record<string, string>; changed(key: string, value: string): void } = {
    kept,
    get: key => kept[key] ?? null,
    set: (key, value) => void (value === null ? delete kept[key] : (kept[key] = value)),
    subscribe: listener => (listeners.add(listener), () => void listeners.delete(listener)),
    changed(key, value) {
      kept[key] = value
      listeners.forEach(listener => listener(key))
    },
  }
  return store
}

describe('swipe to switch, the person’s setting (#192)', () => {
  it('is off until the person turns it on', () => {
    expect(swipeToSwitch().get()).toBe(false)
    setPreferenceStore(memory())
    expect(swipeToSwitch().get()).toBe(false)
  })

  it('keeps the person’s choice, either way, in the host’s preference store, and tells each listener', () => {
    const store = memory()
    setPreferenceStore(store)
    const setting = swipeToSwitch()
    const heard = vi.fn()
    const stop = setting.subscribe(heard)
    setting.set(true)
    expect(setting.get()).toBe(true)
    expect(store.kept['desk.shell.swipe']).toBe('on')
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    setting.set(false)
    expect(store.kept['desk.shell.swipe']).toBe('off')
    expect(heard).toHaveBeenCalledTimes(1)
    setPreferenceStore(memory({ 'desk.shell.swipe': 'on' }))
    expect(swipeToSwitch().get()).toBe(true)
  })

  it('persists in this browser by default, and a fresh setting reads it back', () => {
    swipeToSwitch().set(true)
    expect(localStorage.getItem('desk.shell.swipe')).toBe('on')
    expect(swipeToSwitch().get()).toBe(true)
    swipeToSwitch().set(false)
    expect(localStorage.getItem('desk.shell.swipe')).toBe('off')
    expect(swipeToSwitch().get()).toBe(false)
  })

  it('takes anything else in storage as no choice, and holds a choice storage refuses until the page closes', () => {
    localStorage.setItem('desk.shell.swipe', 'true')
    expect(swipeToSwitch().get()).toBe(false)
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    try {
      const setting = swipeToSwitch()
      setting.set(true)
      expect(setting.get()).toBe(true)
    } finally {
      set.mockRestore()
      swipeToSwitch().set(false)
    }
  })

  it('stores only a boolean, whatever a caller from JS passes', () => {
    const setting = swipeToSwitch()
    setting.set(true)
    // From JS, a truthy non-boolean is not "on": 'off' is a string.
    setting.set('off' as unknown as boolean)
    expect(setting.get()).toBe(false)
  })

  it('is the row a settings page shows: a switch, named, that applies at once', () => {
    const setting = swipeToSwitch()
    render(<SwipeToSwitchSetting setting={setting} />)
    const toggle = screen.getByRole('switch', { name: 'Switch workspaces with Alt + two-finger swipe' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(setting.get()).toBe(true)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    act(() => setting.set(false))
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('says when to leave it off, as it starts off: a system or gesture tool that already takes two-finger swipes', () => {
    render(<SwipeToSwitchSetting setting={swipeToSwitch()} />)
    const toggle = screen.getByRole('switch')
    const description = document.getElementById(toggle.getAttribute('aria-describedby')!)!.textContent
    expect(description).toMatch(/^A plain two-finger swipe still scrolls\. Leave this off if your system or a gesture tool already uses Alt with a two-finger swipe\./)
  })

  it('tells its listeners nothing of another preference changing', () => {
    const store = memory()
    setPreferenceStore(store)
    const heard = vi.fn()
    const stop = swipeToSwitch().subscribe(heard)
    store.changed('desk.look', 'gnome')
    expect(heard).not.toHaveBeenCalled()
    store.changed('desk.shell.swipe', 'on')
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
  })

  it('keeps every row and setting on the page as one: set by another, in another tab, or in the host’s store', () => {
    const forRouter = swipeToSwitch()
    render(
      <>
        <SwipeToSwitchSetting setting={swipeToSwitch()} />
        <SwipeToSwitchSetting setting={swipeToSwitch()} />
      </>,
    )
    const rows = () => screen.getAllByRole('switch').map(row => row.getAttribute('aria-checked'))
    fireEvent.click(screen.getAllByRole('switch')[0]!)
    expect(rows()).toEqual(['true', 'true'])
    expect(forRouter.get()).toBe(true)
    act(() => {
      localStorage.setItem('desk.shell.swipe', 'off')
      window.dispatchEvent(new StorageEvent('storage', { key: 'desk.shell.swipe' }))
    })
    expect(rows()).toEqual(['false', 'false'])
    expect(forRouter.get()).toBe(false)
    const store = memory()
    act(() => setPreferenceStore(store))
    act(() => store.changed('desk.shell.swipe', 'on'))
    expect(rows()).toEqual(['true', 'true'])
    expect(forRouter.get()).toBe(true)
  })

  it('shows the new store’s choice when the host swaps its preference store under a row', () => {
    const heard = vi.fn()
    const stop = swipeToSwitch().subscribe(heard)
    render(<SwipeToSwitchSetting setting={swipeToSwitch()} />)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    act(() => setPreferenceStore(memory({ 'desk.shell.swipe': 'on' })))
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
  })

  it('renders off on a server, and hydrates a page whose person turned it on without a mismatch, then shows it on', async () => {
    const setting = swipeToSwitch()
    const page = document.createElement('div')
    page.innerHTML = renderToString(<SwipeToSwitchSetting setting={setting} />)
    document.body.append(page)
    expect(page.querySelector('[role=switch]')!.getAttribute('aria-checked')).toBe('false')
    localStorage.setItem('desk.shell.swipe', 'on')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const mismatched = vi.fn()
    try {
      const root = await act(async () => hydrateRoot(page, <SwipeToSwitchSetting setting={setting} />, { onRecoverableError: mismatched }))
      expect(errors).not.toHaveBeenCalled()
      expect(mismatched).not.toHaveBeenCalled()
      expect(page.querySelector('[role=switch]')!.getAttribute('aria-checked')).toBe('true')
      act(() => root.unmount())
    } finally {
      errors.mockRestore()
      page.remove()
    }
  })

  it('wired to the router as a host does: swipes go while it is on, and a pinch always', () => {
    const setting = swipeToSwitch()
    const heard: string[] = []
    const router = createBroadcastRouter({ deliver: () => {}, gesture: (_, g) => heard.push(`${g.type} ${g.phase}`), swipe: () => setting.get() })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    const send = (type: 'swipe' | 'pinch', phase: 'begin' | 'end') =>
      router.receive('notes', { desk: DESK_PROTOCOL, kind: 'gesture', gesture: type === 'swipe' ? { type, phase, delta: 0, alt: true } : { type, phase, scale: 1 } })
    expect(send('swipe', 'begin')).toBe('not granted')
    send('pinch', 'begin')
    send('pinch', 'end')
    setting.set(true)
    send('swipe', 'begin')
    send('swipe', 'end')
    expect(heard).toEqual(['pinch begin', 'pinch end', 'swipe begin', 'swipe end'])
  })

  it('offers no try-it button unless the host asks for one (#208)', () => {
    const { container } = render(<SwipeToSwitchSetting setting={swipeToSwitch()} />)
    expect(screen.queryByRole('button', { name: 'Try a swipe' })).toBeNull()
    // The bare switch, as before: no wrapper around it.
    expect(container.querySelector('.desk-swipe-setting')).toBeNull()
  })

  it('names Alt as a Mac does, ⌥, after hydrating a page rendered with Alt, without a mismatch (#192)', async () => {
    const page = document.createElement('div')
    page.innerHTML = renderToString(<SwipeToSwitchSetting setting={swipeToSwitch()} tryIt />)
    document.body.append(page)
    expect(page.querySelector('[role=switch]')!.getAttribute('aria-label') ?? page.textContent).toMatch(/Alt \+ two-finger swipe/)
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const mismatched = vi.fn()
    try {
      const root = await act(async () => hydrateRoot(page, <SwipeToSwitchSetting setting={swipeToSwitch()} tryIt />, { onRecoverableError: mismatched }))
      expect(errors).not.toHaveBeenCalled()
      expect(mismatched).not.toHaveBeenCalled()
      expect(page.textContent).toContain('Switch workspaces with ⌥ + two-finger swipe')
      expect(page.textContent).toContain('already uses ⌥ with a two-finger swipe')
      act(() => root.unmount())
    } finally {
      platform.mockRestore()
      errors.mockRestore()
      page.remove()
    }
  })

  describe('trying a swipe first (#208)', () => {
    // With Alt held, as the swipe the area tests needs, unless a test says otherwise.
    const wheel = (target: Element, init: WheelEventInit) => act(() => void target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, altKey: true, ...init })))
    const open = () => {
      render(<SwipeToSwitchSetting setting={swipeToSwitch()} tryIt />)
      fireEvent.click(screen.getByRole('button', { name: 'Try a swipe' }))
      return screen.getByRole('group', { name: 'Try a swipe' })
    }
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('asks for a swipe, with focus on Done in the area, and says when a two-finger sideways swipe arrives', () => {
      const area = open()
      expect(document.activeElement).toBe(within(area).getByRole('button', { name: 'Done' }))
      expect(screen.getByRole('status').textContent).toBe('Hold Alt and swipe left or right here with two fingers.')
      for (let i = 0; i < 4; i++) wheel(area, { deltaX: 12 })
      expect(screen.getByRole('status').textContent).toBe('Swipe received: you can turn this on.')
      // Heard, it stays heard: the timeout no longer says otherwise.
      act(() => vi.advanceTimersByTime(SWIPE_TRY_MS))
      expect(screen.getByRole('status').textContent).toBe('Swipe received: you can turn this on.')
    })

    it('says what it means when nothing arrives in a few seconds, and still hears a late swipe', () => {
      const area = open()
      act(() => vi.advanceTimersByTime(SWIPE_TRY_MS - 1))
      expect(screen.getByRole('status').textContent).toBe('Hold Alt and swipe left or right here with two fingers.')
      act(() => vi.advanceTimersByTime(1))
      expect(screen.getByRole('status').textContent).toMatch(/^Nothing arrived\. Your system or a gesture tool uses Alt with two-finger swipes/)
      for (let i = 0; i < 4; i++) wheel(area, { deltaX: -12 })
      expect(screen.getByRole('status').textContent).toBe('Swipe received: you can turn this on.')
    })

    it('takes neither a plain swipe, without Alt, nor scrolling up and down, nor a pinch for a swipe', () => {
      const area = open()
      for (let i = 0; i < 4; i++) wheel(area, { deltaX: 12, altKey: false })
      act(() => vi.advanceTimersByTime(200))
      for (let i = 0; i < 4; i++) wheel(area, { deltaY: 12 })
      act(() => vi.advanceTimersByTime(200))
      for (let i = 0; i < 4; i++) wheel(area, { deltaY: 12, ctrlKey: true })
      act(() => vi.advanceTimersByTime(200))
      for (let i = 0; i < 4; i++) wheel(area, { deltaX: 12, ctrlKey: true })
      expect(screen.getByRole('status').textContent).toBe('Hold Alt and swipe left or right here with two fingers.')
    })

    it('closes with Escape or Done, focus back on the button, and stops listening', () => {
      render(<SwipeToSwitchSetting setting={swipeToSwitch()} tryIt />)
      // React's own scheduling uses timers too: let them run before counting.
      const settled = () => (act(() => vi.advanceTimersByTime(1)), vi.getTimerCount())
      const before = settled()
      fireEvent.click(screen.getByRole('button', { name: 'Try a swipe' }))
      const area = screen.getByRole('group', { name: 'Try a swipe' })
      expect(vi.getTimerCount()).toBeGreaterThan(before)
      fireEvent.keyDown(area, { key: 'Escape' })
      expect(screen.queryByRole('group', { name: 'Try a swipe' })).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try a swipe' }))
      act(() => vi.advanceTimersByTime(SWIPE_TRY_MS))
      fireEvent.click(screen.getByRole('button', { name: 'Try a swipe' }))
      // Opened again, it starts again: waiting, not what it heard or timed out on before.
      expect(screen.getByRole('status').textContent).toBe('Hold Alt and swipe left or right here with two fingers.')
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      expect(screen.queryByRole('status')).toBeNull()
      // Its wait for a swipe is gone with it: only what was pending before it opened is left.
      expect(settled()).toBeLessThanOrEqual(before)
    })

    it('closes with Escape pressed on Done, where focus is, and gives focus back to the button', () => {
      open()
      const done = screen.getByRole('button', { name: 'Done' })
      expect(document.activeElement).toBe(done)
      fireEvent.keyDown(done, { key: 'Escape' })
      expect(screen.queryByRole('group', { name: 'Try a swipe' })).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try a swipe' }))
    })

    it('keeps a sideways swipe in the area from going back or forward a page', () => {
      const area = open()
      const steps = Array.from({ length: 4 }, () => new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 12, altKey: true }))
      for (const step of steps) act(() => void area.dispatchEvent(step))
      // The first step only starts deciding (under 6 px); every step after it is the area's, not the browser's.
      expect(steps.slice(1).every(step => step.defaultPrevented)).toBe(true)
    })

    it('in a sheet, Escape closes the area and leaves the sheet open', () => {
      const dismiss = vi.fn()
      render(
        <Sheet open onDismiss={dismiss} title="Settings">
          <SwipeToSwitchSetting setting={swipeToSwitch()} tryIt />
        </Sheet>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Try a swipe' }))
      fireEvent.keyDown(screen.getByRole('group', { name: 'Try a swipe' }), { key: 'Escape' })
      expect(screen.queryByRole('group', { name: 'Try a swipe' })).toBeNull()
      expect(dismiss).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try a swipe' }))
      // Closed, the next Escape is the sheet's again.
      fireEvent.keyDown(screen.getByRole('button', { name: 'Try a swipe' }), { key: 'Escape' })
      expect(dismiss).toHaveBeenCalledTimes(1)
    })

    it('leaves the setting as it is: trying is not choosing', () => {
      const setting = swipeToSwitch()
      render(<SwipeToSwitchSetting setting={setting} tryIt />)
      fireEvent.click(screen.getByRole('button', { name: 'Try a swipe' }))
      const area = screen.getByRole('group', { name: 'Try a swipe' })
      for (let i = 0; i < 4; i++) wheel(area, { deltaX: 12 })
      expect(setting.get()).toBe(false)
      expect(screen.getByRole('switch').getAttribute('aria-checked') ?? (screen.getByRole('switch') as HTMLInputElement).checked.toString()).toBe('false')
    })
  })
})
