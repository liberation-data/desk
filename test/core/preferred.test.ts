import { describe, expect, it, vi } from 'vitest'
import { createDesk, parse, syncWithLocation } from '../../src/core/index.js'
import type { Desk, DeskOptions, Frame, LayoutStore, LocationEnv, SavedLayout, Stage, WindowLimits } from '../../src/core/index.js'

const STAGE: Stage = { width: 1920, height: 1032 }
/** The middle of the desk inside its margin: 16 to 1904 across, 16 to 1016 down. */
const MIDDLE: Frame = { x: 720, y: 316, width: 480, height: 400 }
const FORM: WindowLimits = { preferredWidth: 480, preferredHeight: 400 }
/** `form` and `chat` like a size; `wide` is only limited; nothing else says anything. */
const LIMITS: Record<string, WindowLimits> = {
  form: FORM,
  chat: FORM,
  wide: { minWidth: 300, maxWidth: 500 },
}
const limits = (id: string) => LIMITS[id.split('#')[0]!] ?? null

const make = (options: DeskOptions = {}) => createDesk({ stage: () => STAGE, limits, ...options })
const on = (desk: Desk, id: string) => desk.getState().windows.find(w => w.id === id)
const frameOf = (desk: Desk, id: string) => {
  const w = on(desk, id)
  return w?.mode === 'floating' ? w.frame : null
}
const overlap = (a: Frame, b: Frame) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const memory = (): LayoutStore & { saved: Map<string, SavedLayout> } => {
  const saved = new Map<string, SavedLayout>()
  return { saved, load: type => saved.get(type), save: (type, layout) => void saved.set(type, layout) }
}

describe('a window that declares a preferred size', () => {
  it('opens free, at that size, in the middle of an empty desk', () => {
    const desk = make()
    desk.open('form')
    expect(on(desk, 'form')).toEqual({ id: 'form', mode: 'floating', frame: MIDDLE })
  })

  it('covers no visible window while there is space, the same way every time', () => {
    const ids = ['form', 'chat', 'form#2', 'chat#2', 'form#3', 'chat#3']
    const frames = () => {
      const desk = make({ stage: () => ({ width: 2560, height: 1392 }) })
      ids.forEach(id => desk.open(id))
      return ids.map(id => frameOf(desk, id)!)
    }
    const placed = frames()
    placed.forEach((a, i) => placed.slice(i + 1).forEach(b => expect(overlap(a, b)).toBe(false)))
    expect(frames()).toEqual(placed)
  })

  it('places two opened in the same tick as it places two opened apart', () => {
    const desk = make()
    desk.open('form')
    desk.open('chat')
    expect(frameOf(desk, 'chat')).toEqual({ ...MIDDLE, x: 1216 })
  })

  it('opens filling when the desk is too small for it and its margin', () => {
    const roomy = make({ stage: () => ({ width: 512, height: 432 }) })
    roomy.open('form')
    expect(frameOf(roomy, 'form')).toEqual({ x: 16, y: 16, width: 480, height: 400 })
    for (const stage of [{ width: 511, height: 432 }, { width: 512, height: 431 }]) {
      const desk = make({ stage: () => stage })
      desk.open('form')
      expect(on(desk, 'form')).toEqual({ id: 'form', mode: 'filled' })
    }
  })

  it('keeps inside the part of the desk windows are laid out in, clear of a dock', () => {
    const desk = make({ stage: () => ({ ...STAGE, area: { x: 100, y: 12, width: 1808, height: 600 } }) })
    desk.open('form')
    // 100 to 1904 across, 16 to 612 down.
    expect(frameOf(desk, 'form')).toEqual({ x: 762, y: 114, width: 480, height: 400 })
  })

  it('steps over a window that fills the desk, which uses all of it', () => {
    const desk = make()
    desk.open('rides')
    desk.open('form')
    desk.open('chat')
    expect(frameOf(desk, 'form')).toEqual({ ...MIDDLE, x: 48, y: 44 })
    expect(frameOf(desk, 'chat')).toEqual({ ...MIDDLE, x: 80, y: 72 })
    expect(on(desk, 'rides')).toEqual({ id: 'rides', mode: 'filled' })
  })

  it('steps from the focused window, not the last one opened', () => {
    const desk = make()
    desk.open('rides')
    desk.open('a', { frame: { x: 500, y: 300, width: 300, height: 200 } })
    desk.open('b', { frame: { x: 900, y: 100, width: 300, height: 200 } })
    desk.focus('a')
    desk.open('form')
    expect(frameOf(desk, 'form')).toEqual({ ...MIDDLE, x: 532, y: 328 })
  })

  it('opens over a minimized window, which uses no space', () => {
    const desk = make()
    desk.open('rides')
    desk.minimize('rides')
    desk.open('chat')
    desk.minimize('chat')
    desk.open('form')
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    expect(desk.getState().minimized).toEqual(['rides', 'chat'])
  })

  it('takes a window as it is drawn: one held to its maximum covers less than its frame', () => {
    const desk = make()
    desk.open('wide', { frame: { x: 0, y: 0, width: 1920, height: 1032 } })
    desk.open('form')
    // Drawn 500 wide, so the middle is free.
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('opens another of its kind in unused space too', () => {
    const desk = make()
    desk.open('form')
    expect(desk.openInstance('form')).toBe('form#2')
    expect(frameOf(desk, 'form#2')).toEqual({ ...MIDDLE, x: 1216 })
  })

  it('opens in the middle again when closed and opened', () => {
    const desk = make()
    desk.open('form')
    desk.float('form', { ...MIDDLE, x: 100 })
    desk.close('form')
    desk.open('form')
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('zooms and comes back to where it opened', () => {
    const desk = make()
    desk.open('form')
    desk.toggleMode('form')
    expect(on(desk, 'form')?.mode).toBe('filled')
    desk.toggleMode('form')
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('comes out of filling the desk at that size, in unused space, when it opened filling', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'filled' })
    const desk = make({ layouts })
    desk.open('form')
    expect(on(desk, 'form')?.mode).toBe('filled')
    desk.toggleMode('form')
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('can be made bigger than it likes to be', () => {
    const desk = make()
    desk.open('form')
    const bigger = { x: 10, y: 10, width: 1500, height: 900 }
    desk.float('form', bigger)
    expect(frameOf(desk, 'form')).toEqual(bigger)
  })

  it('just comes forward when it is open already', () => {
    const desk = make()
    desk.open('form')
    desk.float('form', { ...MIDDLE, x: 100 })
    desk.open('chat')
    desk.open('form')
    expect(frameOf(desk, 'form')).toEqual({ ...MIDDLE, x: 100 })
  })

  it('keeps the route it was opened with', () => {
    const desk = make()
    desk.open('form', { route: 'agents' })
    expect(desk.getState().routes).toEqual({ form: 'agents' })
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })
})

describe('what wins over a preferred size', () => {
  const FRAME = { x: 5, y: 6, width: 700, height: 300 }

  it('a frame given to open', () => {
    const desk = make()
    desk.open('form', { frame: FRAME })
    expect(frameOf(desk, 'form')).toEqual(FRAME)
  })

  it('filling, given to open', () => {
    const desk = make()
    desk.open('form', { mode: 'filled' })
    expect(on(desk, 'form')).toEqual({ id: 'form', mode: 'filled' })
  })

  it('but not being free, which it is: opened free, it has its size and its place', () => {
    const desk = make()
    desk.open('form', { mode: 'floating' })
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('and opened free on a desk too small for it, it is free all the same', () => {
    const desk = make({ stage: () => ({ width: 400, height: 400 }) })
    desk.open('form', { mode: 'floating' })
    expect(frameOf(desk, 'form')).toEqual({ x: 16, y: 16, width: 368, height: 368 })
  })

  it('the place it was left in', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'floating', frame: FRAME })
    const desk = make({ layouts })
    desk.open('form')
    expect(frameOf(desk, 'form')).toEqual(FRAME)
    desk.openInstance('form')
    expect(frameOf(desk, 'form#2')).toEqual({ ...FRAME, x: 37, y: 34 })
  })

  it('having been left filling the desk', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'filled' })
    const desk = make({ layouts })
    desk.open('form')
    expect(on(desk, 'form')).toEqual({ id: 'form', mode: 'filled' })
  })

  it('and opening somewhere is not having been left there', () => {
    const layouts = memory()
    make({ layouts }).open('form')
    expect(layouts.saved.size).toBe(0)
  })
})

describe('a window that declares none', () => {
  it('opens filling, whatever else is said about its size', () => {
    const desk = make()
    desk.open('form')
    desk.open('rides')
    desk.open('wide')
    expect([on(desk, 'rides'), on(desk, 'wide')]).toEqual([{ id: 'rides', mode: 'filled' }, { id: 'wide', mode: 'filled' }])
  })

  it('takes the step of the cascade it always took when opened free', () => {
    const plain = createDesk({ stage: () => STAGE })
    const desk = make()
    plain.open('rides', { mode: 'floating' })
    desk.open('rides', { mode: 'floating' })
    expect(desk.getState()).toEqual(plain.getState())
  })

  it('behaves the same, act for act, whether or not the desk knows any limits', () => {
    const script = (desk: Desk) => {
      const seen: unknown[] = []
      desk.subscribe(s => seen.push(s))
      desk.open('a')
      desk.open('b', { mode: 'floating' })
      desk.open('c', { frame: { x: 900, y: 700, width: 600, height: 300 } })
      desk.minimize('a')
      desk.toggleMode('c')
      desk.toggleMode('c')
      desk.restore(parse(new URLSearchParams('w=a~,b,d~_&f=a'), STAGE, { isKnown: () => true }), { place: true })
      desk.openInstance('a')
      desk.setStage(() => ({ width: 700, height: 400 }))
      desk.fitToStage()
      desk.setStage(() => STAGE)
      desk.fitToStage()
      desk.close('a')
      desk.open('a')
      return seen
    }
    expect(script(make())).toEqual(script(createDesk({ stage: () => STAGE })))
  })
})

describe('opening never moves or resizes another window', () => {
  const seeded = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }

  it('whatever is open, wherever it is', () => {
    for (let run = 0; run < 150; run++) {
      const random = seeded(run)
      const int = (n: number) => Math.floor(random() * n)
      const stage = { width: 400 + int(2200), height: 300 + int(1300) }
      const sizes = Array.from({ length: 12 }, (): WindowLimits | null =>
        random() < 0.7 ? { preferredWidth: 200 + int(900), ...(random() < 0.8 && { preferredHeight: 150 + int(700) }) } : null)
      const layouts = random() < 0.3 ? memory() : undefined
      const desk = createDesk({ stage: () => stage, limits: id => sizes[Number(id.slice(1))] ?? null, ...(layouts && { layouts }) })
      for (let turn = 0; turn < 12; turn++) {
        const before = desk.getState()
        const id = `w${turn}`
        desk.open(id)
        const after = desk.getState()
        expect(after.windows.slice(0, -1)).toEqual(before.windows)
        expect(after.minimized).toEqual(before.minimized)
        expect(after.stack).toEqual([...before.stack, id])
        const frame = frameOf(desk, id)
        if (frame) {
          expect(frame.x >= 16 && frame.y >= 16 && frame.x + frame.width <= stage.width - 16 && frame.y + frame.height <= stage.height - 16).toBe(true)
        }
        const other = `w${int(turn + 1)}`
        const act = int(6)
        if (act === 0) desk.minimize(other)
        if (act === 1) desk.focus(other)
        if (act === 2) desk.toggleMode(other)
        if (act === 3 && !layouts) desk.float(other, { x: int(stage.width) - 100, y: int(stage.height) - 50, width: 240 + int(500), height: 160 + int(400) })
        if (act === 4) desk.placeAll({ [other]: { x: 0, y: 0, width: stage.width / 2, height: stage.height } })
      }
    }
  })

  it('not even one still waiting for the desk to be measured', () => {
    let stage = { width: 0, height: 0 }
    const desk = make({ stage: () => stage })
    desk.open('form')
    stage = { width: 1920, height: 1032 }
    const before = on(desk, 'form')
    desk.open('chat')
    expect(on(desk, 'form')).toBe(before)
  })
})

describe('a desk not yet measured', () => {
  it('opens filling, and places the window once the desk has a size', () => {
    let stage = { width: 0, height: 0 }
    const desk = make({ stage: () => stage })
    desk.open('form')
    expect(on(desk, 'form')?.mode).toBe('filled')
    expect(desk.fitToStage()).toEqual({ moved: [], squeezed: [], restored: [] })
    expect(on(desk, 'form')?.mode).toBe('filled')
    stage = { width: 1920, height: 1032 }
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('takes no stage at all for a desk nobody has measured, rather than a guess at one', () => {
    const desk = createDesk({ limits })
    desk.open('form')
    expect(on(desk, 'form')?.mode).toBe('filled')
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('waits while the stage is only a guess', () => {
    const desk = make({ stage: () => ({ ...STAGE, guess: true }) })
    desk.open('form')
    expect(on(desk, 'form')?.mode).toBe('filled')
  })

  it('places every window where it would have opened, and leaves the rest and the order alone', () => {
    const waiting = createDesk({ limits })
    const measured = make()
    for (const desk of [waiting, measured]) ['form', 'chat', 'rides', 'form#2'].forEach(id => desk.open(id))
    waiting.setStage(() => STAGE)
    expect(waiting.getState()).toEqual(measured.getState())
  })

  it('waits for the limits as it does for the stage', () => {
    const desk = createDesk({ stage: () => STAGE })
    desk.open('form')
    desk.open('rides')
    desk.setLimits(limits)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    expect(on(desk, 'rides')?.mode).toBe('filled')
  })

  it('places a window once: a later change of limits moves nothing', () => {
    const desk = createDesk({ stage: () => STAGE })
    desk.open('form')
    desk.setLimits(() => null)
    desk.setLimits(limits)
    expect(on(desk, 'form')?.mode).toBe('filled')
  })

  it('leaves filling one that was left filling', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'filled' })
    const desk = createDesk({ limits, layouts })
    desk.open('form')
    desk.setStage(() => STAGE)
    expect(on(desk, 'form')?.mode).toBe('filled')
  })

  it('opens it where it was left, on the desk as measured', () => {
    const layouts = memory()
    const far = { x: 1400, y: 600, width: 480, height: 400 }
    layouts.save('form', { mode: 'floating', frame: far })
    const desk = createDesk({ limits, layouts })
    desk.open('form')
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(far)
  })

  it.each<[string, (desk: Desk) => void]>([
    ['filled on purpose', d => d.fill('form')],
    ['freed', d => d.float('form', { x: 1, y: 2, width: 300, height: 300 })],
    ['arranged', d => d.placeAll({ form: { x: 1, y: 2, width: 300, height: 300 } })],
    ['closed', d => d.close('form')],
    ['closed and opened filling', d => (d.close('form'), d.open('form', { mode: 'filled' }))],
    ['restored just as it was', d => d.restore(d.getState())],
    ['restored', d => d.restore({ windows: [{ id: 'form', mode: 'filled' }], stack: ['form'] })],
  ])('leaves alone a window that has since been %s', (_what, act) => {
    const desk = createDesk({ limits })
    desk.open('form')
    act(desk)
    const before = desk.getState()
    desk.setStage(() => STAGE)
    expect(desk.getState()).toBe(before)
  })

  it('places one asked to open free, as it would have opened on a measured desk', () => {
    const desk = createDesk({ limits })
    desk.open('form', { mode: 'floating' })
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('and one asked to open free takes no place it was left in, as it would not have on a measured desk', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'floating', frame: { x: 1400, y: 600, width: 480, height: 400 } })
    const desk = createDesk({ limits, layouts })
    desk.open('form', { mode: 'floating' })
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('nor when a state that holds it is restored before the desk is measured', () => {
    const layouts = memory()
    layouts.save('form', { mode: 'floating', frame: { x: 1400, y: 600, width: 480, height: 400 } })
    const desk = createDesk({ limits, layouts })
    desk.open('form', { mode: 'floating' })
    desk.restore(desk.getState(), { place: true })
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('leaves alone a window opened filling, or where it was told', () => {
    const desk = createDesk({ limits })
    desk.open('form', { mode: 'filled' })
    desk.open('chat', { frame: { x: 1, y: 2, width: 300, height: 300 } })
    const before = desk.getState()
    desk.setStage(() => STAGE)
    expect(desk.getState()).toBe(before)
  })

  it('places a minimized one without bringing it back', () => {
    const desk = createDesk({ limits })
    desk.open('form')
    desk.minimize('form')
    desk.setStage(() => STAGE)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    expect(desk.getState().minimized).toEqual(['form'])
  })

  it('says nothing to anyone when no window has a size it likes', () => {
    const desk = createDesk({ limits })
    desk.open('rides')
    const heard = vi.fn()
    desk.subscribe(heard)
    desk.setStage(() => STAGE)
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('limits', () => {
  it('can be replaced, and put back to those the desk was made with', () => {
    const desk = make()
    desk.setLimits(() => ({ maxWidth: 1 }))
    expect(desk.limits('form')).toEqual({ maxWidth: 1 })
    desk.setLimits()
    expect(desk.limits('form')).toBe(FORM)
    expect(desk.limits('rides')).toBeNull()
  })
})

describe('the desk changing size afterwards', () => {
  it('brings it in, and puts it back where it opened when the room returns', () => {
    let stage = STAGE
    const desk = make({ stage: () => stage })
    desk.open('form')
    stage = { width: 800, height: 600 }
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual({ x: 320, y: 200, width: 480, height: 400 })
    stage = STAGE
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('does not put it back where it was before it was closed', () => {
    let stage = STAGE
    const desk = make({ stage: () => stage })
    desk.open('form', { frame: { ...MIDDLE, x: 1400 } })
    stage = { width: 800, height: 600 }
    desk.fitToStage()
    desk.close('form')
    desk.open('form')
    const opened = frameOf(desk, 'form')
    stage = STAGE
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(opened)
  })

  it('nor where it was before all of them were closed', () => {
    let stage = STAGE
    const desk = make({ stage: () => stage })
    desk.open('form', { frame: { ...MIDDLE, x: 1400 } })
    stage = { width: 800, height: 600 }
    desk.fitToStage()
    desk.closeAll()
    desk.open('form')
    const opened = frameOf(desk, 'form')
    stage = STAGE
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(opened)
  })

  it('nor for a window that declares nothing, opened again where it is told', () => {
    let stage = STAGE
    const desk = make({ stage: () => stage })
    desk.open('rides', { frame: { ...MIDDLE, x: 1400 } })
    stage = { width: 800, height: 600 }
    desk.fitToStage()
    desk.close('rides')
    desk.open('rides', { frame: MIDDLE })
    stage = STAGE
    desk.fitToStage()
    expect(frameOf(desk, 'rides')).toEqual(MIDDLE)
  })

  it('nor does a URL, when it names the window again', () => {
    let stage = STAGE
    const desk = make({ stage: () => stage })
    desk.open('form', { frame: { ...MIDDLE, x: 1400 } })
    stage = { width: 800, height: 600 }
    desk.fitToStage()
    desk.close('form')
    desk.restore(parse(new URLSearchParams('w=form~'), stage, { isKnown: () => true }), { place: true })
    const opened = frameOf(desk, 'form')
    stage = STAGE
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(opened)
  })

  it('leaves one that opened filling as it is when there is room', () => {
    let stage = { width: 400, height: 400 }
    const desk = make({ stage: () => stage })
    desk.open('form')
    stage = { width: 1920, height: 1032 }
    desk.fitToStage()
    expect(on(desk, 'form')?.mode).toBe('filled')
  })
})

describe('windows named by a URL', () => {
  function fakeEnv(hash: string) {
    const entries = [hash]
    let index = 0
    let onPop: (() => void) | null = null
    const go = (by: number) => {
      index += by
      onPop?.()
    }
    const env: LocationEnv = {
      location: { get hash() { return entries[index] ?? '' } } as { hash: string },
      history: {
        pushState: (_d, _u, url) => {
          entries.splice(index + 1, entries.length, url)
          index++
        },
        replaceState: (_d, _u, url) => void (entries[index] = url),
      },
      addEventListener: (_t, listener) => void (onPop = listener),
      removeEventListener: () => void (onPop = null),
    }
    return { env, back: () => go(-1), forward: () => go(1) }
  }
  const options = { isKnown: () => true }

  it('opens a free one at the size it likes, and one that fills, filling', () => {
    const { env } = fakeEnv('#w=form~,chat&f=form')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    expect(on(desk, 'chat')).toEqual({ id: 'chat', mode: 'filled' })
  })

  it('looks the same after a reload', () => {
    const { env } = fakeEnv('')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    ;['form', 'chat', 'form#2'].forEach(id => desk.open(id))
    const reloaded = make()
    syncWithLocation(reloaded, () => STAGE, options, env)
    expect(reloaded.getState()).toEqual(desk.getState())
  })

  it('opens a free one where it was left', () => {
    const layouts = memory()
    const far = { x: 1400, y: 600, width: 480, height: 400 }
    layouts.save('form', { mode: 'floating', frame: far })
    const desk = make({ layouts })
    syncWithLocation(desk, () => STAGE, options, fakeEnv('#w=form~').env)
    expect(frameOf(desk, 'form')).toEqual(far)
  })

  it('steps the cascade for one that says nothing, as ever', () => {
    const params = new URLSearchParams('w=rides~,map~')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, fakeEnv('#w=rides~,map~').env)
    expect(desk.getState()).toEqual(parse(params, STAGE, options))
  })

  it('moves no open window on the way back or forward, and covers none with one that returns', () => {
    const { env, back, forward } = fakeEnv('')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    desk.open('form')
    desk.float('form', { ...MIDDLE, x: 100, y: 50 })
    desk.open('chat')
    const form = frameOf(desk, 'form')
    const chat = frameOf(desk, 'chat')
    back()
    expect(desk.getState().windows.map(w => w.id)).toEqual(['form'])
    expect(frameOf(desk, 'form')).toEqual(form)
    forward()
    expect(frameOf(desk, 'form')).toEqual(form)
    expect(frameOf(desk, 'chat')).toEqual(chat)
    desk.close('form')
    desk.float('chat', MIDDLE)
    back()
    expect(frameOf(desk, 'chat')).toEqual(MIDDLE)
    expect(overlap(frameOf(desk, 'form')!, MIDDLE)).toBe(false)
  })

  it('leaves an open one that says nothing where it is on the way back, and steps the cascade past it for one that returns', () => {
    const { env, back } = fakeEnv('')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    const rides = { x: 900, y: 300, width: 400, height: 300 }
    desk.open('rides', { frame: rides })
    desk.open('map')
    back()
    expect(desk.getState().windows).toEqual([{ id: 'rides', mode: 'floating', frame: rides }])
    const first = parse(new URLSearchParams('w=rides~'), STAGE, options).windows[0]
    const step = first?.mode === 'floating' ? first.frame : null
    desk.open('map', { mode: 'floating' })
    desk.close('rides')
    desk.float('map', step!)
    back()
    expect(frameOf(desk, 'map')).toEqual(step)
    expect(frameOf(desk, 'rides')).toEqual({ ...step!, x: step!.x + 32, y: step!.y + 28 })
  })

  it('places one that likes a size and one that says nothing, coming back together, around the one that stays, telling once', () => {
    const { env, back, forward } = fakeEnv('#w=rides~')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    const rides = frameOf(desk, 'rides')!
    env.history.pushState(null, '', '#w=rides~,form~,map~')
    back()
    const seen: unknown[] = []
    desk.subscribe(s => seen.push(s))
    forward()
    expect(seen).toHaveLength(1)
    expect(frameOf(desk, 'rides')).toEqual(rides)
    const map = frameOf(desk, 'map')!
    expect(map).not.toEqual(rides)
    const opened = make()
    opened.open('rides', { frame: rides })
    opened.open('map', { frame: map })
    opened.open('form')
    expect(frameOf(desk, 'form')).toEqual(frameOf(opened, 'form'))
  })

  it('goes back on Back to where it was free before it filled the desk', () => {
    const { env, back } = fakeEnv('')
    const desk = make()
    syncWithLocation(desk, () => STAGE, options, env)
    const spot = { ...MIDDLE, x: 100 }
    desk.open('form', { frame: spot })
    desk.open('chat')
    desk.fill('form')
    back()
    expect(desk.getState().windows).toEqual([{ id: 'form', mode: 'floating', frame: spot }])
  })

  it('goes back to where it was free before it filled the desk', () => {
    const desk = make()
    const spot = { ...MIDDLE, x: 100 }
    desk.open('form', { frame: spot })
    desk.fill('form')
    desk.restore(parse(new URLSearchParams('w=form~'), STAGE, options), { place: true })
    expect(frameOf(desk, 'form')).toEqual(spot)
  })

  it('places a free one once the desk is measured', () => {
    let stage = { width: 0, height: 0 }
    const desk = make({ stage: () => stage })
    syncWithLocation(desk, () => stage, options, fakeEnv('#w=form~').env)
    stage = { width: 1920, height: 1032 }
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('places one opened before the desk was measured that the URL names too', () => {
    let stage = { width: 0, height: 0 }
    const desk = make({ stage: () => stage })
    desk.open('form', { mode: 'floating' })
    syncWithLocation(desk, () => stage, options, fakeEnv('#w=form~').env)
    stage = { width: 1920, height: 1032 }
    desk.fitToStage()
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('takes a state given to restore exactly, unless it says the frames are a guess', () => {
    const desk = make()
    const frame = { x: 1, y: 2, width: 300, height: 300 }
    const state = { windows: [{ id: 'form', mode: 'floating' as const, frame }], stack: ['form'] }
    desk.restore(state)
    expect(frameOf(desk, 'form')).toEqual(frame)
    const fresh = make()
    fresh.restore(state, { place: true })
    expect(frameOf(fresh, 'form')).toEqual(MIDDLE)
  })
})
