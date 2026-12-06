import { describe, expect, it, vi } from 'vitest'
import { deskDrawsWindows } from '../../src/core/location.js'
import { createDesk, focusedId, parse, serialize, syncWithLocation } from '../../src/core/index.js'
import type { LocationEnv } from '../../src/core/index.js'

const stage = { width: 1200, height: 800 }

describe('serialize and parse', () => {
  it('round-trips open windows, modes and focus, but not frames', () => {
    const desk = createDesk()
    desk.open('notes')
    desk.open('clock')
    desk.open('inspector', { mode: 'floating' })
    desk.focus('clock')

    const params = serialize(desk.getState())
    expect(params.get('w')).toBe('notes,clock,inspector~')
    expect(params.get('f')).toBe('clock')

    const restored = parse(params, stage)
    expect(restored.windows.map(w => `${w.id}:${w.mode}`)).toEqual(['notes:filled', 'clock:filled', 'inspector:floating'])
    expect(focusedId(restored)).toBe('clock')
  })

  it('survives ids with commas and tildes', () => {
    const desk = createDesk()
    desk.open('a,b~c')
    expect(parse(serialize(desk.getState()), stage).windows[0]?.id).toBe('a,b~c')
  })

  it('keeps an id ending in a mark apart from the mark', () => {
    const desk = createDesk()
    desk.open('draft_')
    desk.open('wave~')
    desk.open('both~_', { mode: 'floating' })
    const restored = parse(serialize(desk.getState()), stage)
    expect(restored.windows.map(w => `${w.id}:${w.mode}`)).toEqual(['draft_:filled', 'wave~:filled', 'both~_:floating'])
    expect(restored.minimized).toBeUndefined()
  })

  it('drops a window whose id does not decode, and keeps the rest', () => {
    const restored = parse(new URLSearchParams('w=notes,50%25,clock'), stage)
    expect(restored.windows.map(w => w.id)).toEqual(['notes', 'clock'])
  })

  it('drops ids the app does not know', () => {
    const restored = parse(new URLSearchParams('w=notes,evil,clock'), stage, { isKnown: id => id !== 'evil' })
    expect(restored.windows.map(w => w.id)).toEqual(['notes', 'clock'])
  })

  it('ignores a focus that is not open', () => {
    const restored = parse(new URLSearchParams('w=a,b&f=zzz'), stage)
    expect(focusedId(restored)).toBe('b')
  })

  it('writes nothing for an empty desk', () => {
    expect(serialize(createDesk().getState()).toString()).toBe('')
  })
})

function fakeEnv(hash = '') {
  const entries: string[] = [hash]
  let index = 0
  let onPop: (() => void) | null = null
  const env: LocationEnv = {
    location: {
      get hash() {
        return entries[index] ?? ''
      },
      set hash(value: string) {
        entries[index] = value
      },
    },
    history: {
      pushState: (_d, _u, url) => {
        entries.splice(index + 1, entries.length, url)
        index += 1
      },
      replaceState: (_d, _u, url) => {
        entries[index] = url
      },
    },
    addEventListener: (_t, listener) => {
      onPop = listener
    },
    removeEventListener: () => {
      onPop = null
    },
  }
  const back = () => {
    index -= 1
    onPop?.()
  }
  const forward = () => {
    index += 1
    onPop?.()
  }
  return { env, entries: () => entries.slice(0, index + 1), back, forward }
}

describe('syncWithLocation', () => {
  it('reads and writes the windows and the focus under keys of its own, leaving the others alone', () => {
    const { env, entries } = fakeEnv('#w=mine&win=notes,clock~&top=notes')
    const desk = createDesk()
    syncWithLocation(desk, () => stage, { key: 'win', focusKey: 'top', isKnown: () => true }, env)
    expect(desk.getState().windows.map(w => `${w.id}:${w.mode}`)).toEqual(['notes:filled', 'clock:floating'])
    expect(focusedId(desk.getState())).toBe('notes')
    desk.focus('clock')
    const params = new URLSearchParams(entries().at(-1)!.slice(1))
    expect([params.get('w'), params.get('win'), params.get('top'), params.has('f')]).toEqual(['mine', 'notes,clock~', 'clock', false])
  })

  it("keeps a link to the desk's own windows beside the app's, until the desk forgets them", () => {
    const desk = createDesk()
    const forget = deskDrawsWindows(desk, id => id === 'settings')
    syncWithLocation(desk, () => stage, { isKnown: id => id === 'notes' }, fakeEnv('#w=notes,settings,evil').env)
    expect(desk.getState().windows.map(w => w.id)).toEqual(['notes', 'settings'])
    forget()
    const later = createDesk()
    syncWithLocation(later, () => stage, { isKnown: id => id === 'notes' }, fakeEnv('#w=notes,settings').env)
    expect(later.getState().windows.map(w => w.id)).toEqual(['notes'])
  })

  it('warns once for each id taken on trust when no isKnown is given', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      parse(new URLSearchParams('w=trusted-once'), stage)
      parse(new URLSearchParams('w=trusted-once'), stage)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('"trusted-once"')
    } finally {
      warn.mockRestore()
    }
  })

  it('opens what the URL names when it starts', () => {
    const { env } = fakeEnv('#w=notes,clock~&f=notes')
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    expect(desk.getState().windows.map(w => w.id)).toEqual(['notes', 'clock'])
    expect(focusedId(desk.getState())).toBe('notes')
  })

  it('keeps windows the app opened when the URL names none', () => {
    const { env, entries } = fakeEnv('#tab=home')
    const desk = createDesk()
    desk.open('about')
    syncWithLocation(desk, () => stage, {}, env)
    expect(desk.getState().windows.map(w => w.id)).toEqual(['about'])
    expect(env.location.hash).toBe('#tab=home&w=about&f=about')
    expect(entries()).toHaveLength(1)
  })

  it('pushes when a window opens, so Back closes it', () => {
    const { env, back } = fakeEnv()
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes')
    desk.open('clock')
    expect(env.location.hash).toBe('#w=notes,clock&f=clock')
    back()
    expect(desk.getState().windows.map(w => w.id)).toEqual(['notes'])
  })

  it('tidies a hand-written link in place on Back, so Forward still goes forward', () => {
    const { env, entries, back, forward } = fakeEnv('#w=rides,map~_')
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes')
    back()
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides', 'map'])
    expect(entries()).toHaveLength(1)
    expect(env.location.hash).toBe('#w=rides,map~_&f=rides')
    forward()
    expect(desk.getState().windows.map(w => w.id)).toEqual(['rides', 'map', 'notes'])
  })

  it('keeps where free windows are on Back, since a link carries no frames', () => {
    const { env, back } = fakeEnv()
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes', { mode: 'floating' })
    desk.float('notes', { x: 300, y: 200, width: 400, height: 300 })
    desk.open('clock')
    back()
    expect(desk.getState().windows).toEqual([{ id: 'notes', mode: 'floating', frame: { x: 300, y: 200, width: 400, height: 300 } }])
  })

  it('reopens a free window on Forward on a step of its own, not over one that stayed', () => {
    const { env, back, forward } = fakeEnv()
    const desk = createDesk({ stage: () => stage })
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('gone', { mode: 'floating' })
    desk.open('notes', { mode: 'floating' })
    desk.close('gone')
    desk.open('clock', { mode: 'floating' })
    const frameOf = (id: string) => {
      const w = desk.getState().windows.find(o => o.id === id)
      return w?.mode === 'floating' ? w.frame : undefined
    }
    const [notes, clock] = [frameOf('notes'), frameOf('clock')]
    back()
    forward()
    expect(frameOf('notes')).toEqual(notes)
    expect(frameOf('clock')).toEqual(clock)
    expect(clock).not.toEqual(notes)
  })

  it('replaces rather than pushes on focus and mode changes', () => {
    const { env, entries } = fakeEnv()
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes')
    desk.open('clock')
    const depth = entries().length
    desk.focus('notes')
    desk.toggleMode('clock')
    expect(entries()).toHaveLength(depth)
    expect(env.location.hash).toBe('#w=notes,clock~&f=clock')
  })

  it('once stopped, leaves the address alone and Back to the browser', () => {
    const { env, back } = fakeEnv()
    const desk = createDesk()
    const stop = syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes')
    desk.open('clock')
    stop()
    desk.open('map')
    expect(env.location.hash).toBe('#w=notes,clock&f=clock')
    back()
    expect(desk.getState().windows.map(w => w.id)).toEqual(['notes', 'clock', 'map'])
  })

  it('keeps the app’s own hash parameters', () => {
    const { env } = fakeEnv('#tab=query')
    const desk = createDesk()
    syncWithLocation(desk, () => stage, {}, env)
    desk.open('notes')
    expect(new URLSearchParams(env.location.hash.slice(1)).get('tab')).toBe('query')
  })
})
