// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, fitFrame, localLayoutStore, stepFrom } from '../../src/core/index.js'
import type { LayoutStore, SavedLayout } from '../../src/core/index.js'

const memory = (): LayoutStore & { saved: Map<string, SavedLayout> } => {
  const saved = new Map<string, SavedLayout>()
  return { saved, load: type => saved.get(type), save: (type, layout) => void saved.set(type, layout) }
}

const STAGE = { width: 1200, height: 800 }
const CORNER = { x: 700, y: 400, width: 400, height: 300 }

describe('remembered layouts', () => {
  it('opens a window where its kind was last left', () => {
    const layouts = memory()
    const first = createDesk({ layouts, stage: () => STAGE })
    first.open('query')
    first.float('query', CORNER)
    const next = createDesk({ layouts, stage: () => STAGE })
    next.open('query')
    expect(next.getState().windows[0]).toEqual({ id: 'query', mode: 'floating', frame: CORNER })
  })

  it('opens filled again when it was zoomed to fill', () => {
    const layouts = memory()
    const first = createDesk({ layouts, stage: () => STAGE })
    first.open('query', { frame: CORNER })
    first.fill('query')
    const next = createDesk({ layouts, stage: () => STAGE })
    next.open('query')
    expect(next.getState().windows[0]?.mode).toBe('filled')
  })

  it('does not remember a window it was told where to put, or Arrange', () => {
    const layouts = memory()
    const desk = createDesk({ layouts, stage: () => STAGE })
    desk.open('query', { frame: CORNER })
    desk.placeAll({ query: { x: 0, y: 0, width: 600, height: 800 } })
    expect(layouts.saved.size).toBe(0)
  })

  it('an explicit mode or frame wins over what was remembered', () => {
    const layouts = memory()
    layouts.save('query', { mode: 'floating', frame: CORNER })
    const desk = createDesk({ layouts, stage: () => STAGE })
    desk.open('query', { mode: 'filled' })
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it('fits the frame to a desk that has since become smaller', () => {
    const layouts = memory()
    layouts.save('query', { mode: 'floating', frame: CORNER })
    const desk = createDesk({ layouts, stage: () => ({ width: 800, height: 500 }) })
    desk.open('query')
    expect(desk.getState().windows[0]).toEqual({ id: 'query', mode: 'floating', frame: { x: 400, y: 200, width: 400, height: 300 } })
  })

  it('fills a desk too small for the remembered frame to be usable', () => {
    const layouts = memory()
    layouts.save('query', { mode: 'floating', frame: CORNER })
    const desk = createDesk({ layouts, stage: () => ({ width: 200, height: 500 }) })
    desk.open('query')
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it('opens as it would with nothing kept when a store of the app’s own gives back something that is not a layout', () => {
    const broken: unknown[] = [{ mode: 'floating' }, { mode: 'floating', frame: { x: 0, y: 0, width: 'wide', height: 300 } }, { mode: 'floating', frame: [0, 0, 400, 300] }, { mode: 'floating', frame: { x: NaN, y: 0, width: 400, height: 300 } }, { mode: 'floating', frame: { x: 0, y: 0, width: Infinity, height: 300 } }, { mode: 'floating', frame: { x: 0, y: 0, width: -400, height: 0 } }, { mode: 'sideways' }, 'filled', 7, null]
    for (const bad of broken) {
      const desk = createDesk({ layouts: { load: () => bad as SavedLayout, save: () => {} }, stage: () => STAGE })
      expect(() => desk.open('query'), JSON.stringify(bad)).not.toThrow()
      expect(desk.getState().windows[0], JSON.stringify(bad)).toEqual({ id: 'query', mode: 'filled' })
    }
  })

  it('opens as it would with nothing kept when the store throws', () => {
    const desk = createDesk({ layouts: { load: () => { throw new Error('storage gone') }, save: () => {} }, stage: () => STAGE })
    expect(() => desk.open('query')).not.toThrow()
    expect(desk.getState().windows[0]).toEqual({ id: 'query', mode: 'filled' })
  })

  it('still floats and fills a window when the store can’t save', () => {
    const desk = createDesk({ layouts: { load: () => undefined, save: () => { throw new Error('storage full') } }, stage: () => STAGE })
    desk.open('query')
    expect(() => desk.float('query', CORNER)).not.toThrow()
    expect(desk.getState().windows[0]).toEqual({ id: 'query', mode: 'floating', frame: CORNER })
    expect(() => desk.fill('query')).not.toThrow()
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it('steps another window of the same kind down and right, and never on top of one', () => {
    const layouts = memory()
    layouts.save('query', { mode: 'floating', frame: { x: 100, y: 100, width: 400, height: 300 } })
    const desk = createDesk({ layouts, stage: () => STAGE, cascade: { step: { x: 30, y: 30 } } })
    desk.open('query')
    desk.openInstance('query')
    desk.openInstance('query')
    const frames = desk.getState().windows.map(w => (w.mode === 'floating' ? [w.frame.x, w.frame.y] : null))
    expect(frames).toEqual([[100, 100], [130, 130], [160, 160]])
  })
})

describe('fitFrame', () => {
  it('leaves a frame that fits alone', () => {
    expect(fitFrame(CORNER, STAGE)).toEqual(CORNER)
  })

  it('moves a frame back onto the desk', () => {
    expect(fitFrame({ x: -50, y: 2000, width: 400, height: 300 }, STAGE)).toEqual({ x: 0, y: 500, width: 400, height: 300 })
  })

  it('keeps a window smaller than a resize allows at its size, and gives it up only once the desk must shrink it', () => {
    const small = { x: 1100, y: 100, width: 200, height: 120 }
    expect(fitFrame(small, STAGE)).toEqual({ x: 1000, y: 100, width: 200, height: 120 })
    expect(fitFrame(small, { width: 150, height: 800 })).toBeNull()
  })

  it('reopens a small window of its own size free, where it was left, not filling the desk', () => {
    const layouts = memory()
    const first = createDesk({ layouts, stage: () => STAGE })
    first.open('clock', { size: { width: 200, height: 120 } })
    first.float('clock', { x: 40, y: 40, width: 200, height: 120 })
    first.close('clock')
    first.open('clock', { size: { width: 200, height: 120 } })
    expect(first.getState().windows[0]).toEqual({ id: 'clock', mode: 'floating', frame: { x: 40, y: 40, width: 200, height: 120 } })
  })
})

describe('stepFrom', () => {
  it('wraps to the top-left when the next step would run off the desk', () => {
    const open = [{ x: 780, y: 480, width: 400, height: 300 }]
    expect(stepFrom(open[0]!, open, STAGE, { x: 30, y: 30 }, 16)).toEqual({ x: 16, y: 16, width: 400, height: 300 })
  })

  it('stays whole on the desk, on whole pixels, however many are open', () => {
    const size = { width: 400, height: 300 }
    const open = [{ x: 16.4, y: 16.4, ...size }]
    for (let i = 0; i < 40; i++) open.push(stepFrom(open[0]!, open, STAGE, { x: 30, y: 30 }, 16))
    for (const f of open.slice(1)) {
      expect([f.x, f.y].every(Number.isInteger)).toBe(true)
      expect(f.x >= 16 && f.y >= 16 && f.x + f.width <= STAGE.width && f.y + f.height <= STAGE.height).toBe(true)
    }
  })

  it('steps past a place another window of the kind already has, from the one in front', () => {
    const size = { width: 400, height: 300 }
    // The first brought back to the front: a step from it lands on the second, so it goes one further.
    const open = [{ x: 130, y: 130, ...size }, { x: 100, y: 100, ...size }]
    expect(stepFrom(open[1]!, open, STAGE, { x: 30, y: 30 }, 16)).toEqual({ x: 160, y: 160, ...size })
  })

  it('leaves the frame as it is when none of the kind is open', () => {
    expect(stepFrom(CORNER, [], STAGE, { x: 30, y: 30 }, 16)).toBe(CORNER)
  })
})

describe('localLayoutStore', () => {
  beforeEach(() => localStorage.clear())

  it('keeps layouts by kind across stores', () => {
    localLayoutStore('rides').save('query', { mode: 'floating', frame: CORNER })
    localLayoutStore('rides').save('map', { mode: 'filled' })
    expect(localLayoutStore('rides').load('query')).toEqual({ mode: 'floating', frame: CORNER })
    expect(localLayoutStore('rides').load('map')).toEqual({ mode: 'filled' })
  })

  it('treats what is not a layout as none', () => {
    localStorage.setItem('desk.layouts.rides', JSON.stringify({ query: { mode: 'floating', frame: { x: 'left' } } }))
    expect(localLayoutStore('rides').load('query')).toBeUndefined()
    localStorage.setItem('desk.layouts.rides', 'not json')
    expect(localLayoutStore('rides').load('query')).toBeUndefined()
  })

  it('keeps nothing, and does not throw, where storage refuses a save', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage full')
    })
    try {
      expect(() => localLayoutStore('rides').save('query', { mode: 'filled' })).not.toThrow()
      expect(localLayoutStore('rides').load('query')).toBeUndefined()
    } finally {
      setItem.mockRestore()
    }
  })

  it('keeps a scoped store apart from the unscoped one', () => {
    localLayoutStore('rides', 'mail').save('query', { mode: 'filled' })
    expect(localStorage.getItem('desk.mail.layouts.rides')).not.toBeNull()
    expect(localLayoutStore('rides').load('query')).toBeUndefined()
  })
})

describe('opening at a size of its own', () => {
  const memory = (saved?: SavedLayout): LayoutStore => {
    let kept = saved
    return { load: () => kept, save: (_type, layout) => { kept = layout } }
  }
  const stage = () => ({ width: 1200, height: 800 })

  it('opens free at that size, centred, and smaller where the desk is', () => {
    const desk = createDesk({ stage })
    desk.open('settings', { size: { width: 880, height: 640 } })
    expect(desk.getState().windows[0]).toEqual({ id: 'settings', mode: 'floating', frame: { x: 160, y: 80, width: 880, height: 640 } })
    const small = createDesk({ stage: () => ({ width: 700, height: 500 }) })
    small.open('settings', { size: { width: 880, height: 640 } })
    const frame = (small.getState().windows[0] as { frame: { width: number; height: number } }).frame
    expect(frame.width).toBeLessThan(700)
    expect(frame.height).toBeLessThan(500)
  })

  it('opens at that size by the margin on a desk not measured yet', () => {
    const desk = createDesk({ stage: () => ({ width: 0, height: 0 }) })
    desk.open('settings', { size: { width: 880, height: 640 } })
    expect(desk.getState().windows[0]).toEqual({ id: 'settings', mode: 'floating', frame: { x: 16, y: 16, width: 880, height: 640 } })
  })

  it('fills the desk when zoomed, and goes back to where it opened', () => {
    const desk = createDesk({ stage })
    desk.open('settings', { size: { width: 880, height: 640 } })
    const opened = desk.getState().windows[0]
    desk.toggleMode('settings')
    expect(desk.getState().windows[0]?.mode).toBe('filled')
    desk.toggleMode('settings')
    expect(desk.getState().windows[0]).toEqual(opened)
  })

  it('opens as the person left it: filled, or at their frame', () => {
    const filled = createDesk({ stage, layouts: memory({ mode: 'filled' }) })
    filled.open('settings', { size: { width: 880, height: 640 } })
    expect(filled.getState().windows[0]?.mode).toBe('filled')
    const placed = createDesk({ stage, layouts: memory({ mode: 'floating', frame: { x: 20, y: 30, width: 700, height: 500 } }) })
    placed.open('settings', { size: { width: 880, height: 640 } })
    expect(placed.getState().windows[0]).toEqual({ id: 'settings', mode: 'floating', frame: { x: 20, y: 30, width: 700, height: 500 } })
  })
})
