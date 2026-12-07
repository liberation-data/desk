import { describe, expect, it } from 'vitest'
import { createDesk, parse, WINDOW_SIZES } from '../../src/core/index.js'
import type { Desk, Stage, WindowLimits } from '../../src/core/index.js'

/* A large desk: 2560 × 1440 less a menu bar. */
const STAGE: Stage = { width: 2560, height: 1400 }
const LIMITS: Record<string, WindowLimits> = {
  chat: { preferredWidth: 480, preferredHeight: 400 },
  about: { maxWidth: 560, maxHeight: 560 },
}
const limits = (id: string) => LIMITS[id] ?? null

const make = (stage: Stage = STAGE) => createDesk({ stage: () => stage, limits })
const on = (desk: Desk, id: string) => desk.getState().windows.find(w => w.id === id)
const sizeOf = (desk: Desk, id: string) => {
  const w = on(desk, id)
  return w?.mode === 'floating' ? [w.frame.width, w.frame.height] : w?.mode
}

describe('the limits a window gets when it declares none', () => {
  it('open a window that declares nothing free, at the default size, in the middle of the desk', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.workspace)
    desk.open('notes')
    expect(on(desk, 'notes')).toEqual({ id: 'notes', mode: 'floating', frame: { x: 640, y: 250, width: 1280, height: 900 } })
    expect(desk.limits('notes')).toBe(WINDOW_SIZES.workspace)
  })

  it('give way to a window’s own preferred size', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.workspace)
    desk.open('chat')
    expect(sizeOf(desk, 'chat')).toEqual([480, 400])
    expect(desk.limits('chat')).toBe(LIMITS.chat)
  })

  it('give way to own limits that say no preferred size at all, which open filling as they always did', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.workspace)
    desk.open('about')
    expect(sizeOf(desk, 'about')).toBe('filled')
    expect(desk.limits('about')).toBe(LIMITS.about)
  })

  it('may leave some windows out, which open as though there were no defaults', () => {
    const desk = make()
    desk.setDefaultLimits(id => (id === 'log' ? null : WINDOW_SIZES.document))
    desk.open('log')
    desk.open('notes')
    expect(sizeOf(desk, 'log')).toBe('filled')
    expect(sizeOf(desk, 'notes')).toEqual([960, 820])
    expect(desk.limits('log')).toBeNull()
  })

  it('still open filling on a desk too small for them and their margin, as on a laptop', () => {
    const desk = make({ width: 1280, height: 760 })
    desk.setDefaultLimits(() => WINDOW_SIZES.workspace)
    desk.open('notes')
    expect(sizeOf(desk, 'notes')).toBe('filled')
  })

  it('change nothing until they are given, and nothing once they are taken away', () => {
    const desk = make()
    desk.open('notes')
    expect(sizeOf(desk, 'notes')).toBe('filled')
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    desk.setDefaultLimits()
    desk.open('other')
    expect(sizeOf(desk, 'other')).toBe('filled')
    expect(desk.limits('other')).toBeNull()
  })

  it('move nothing already open when they are given', () => {
    const desk = make()
    desk.open('notes')
    const before = desk.getState()
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    expect(desk.getState()).toBe(before)
  })

  it('free a window that opened filling to the default size when it is zoomed out', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    desk.open('notes', { mode: 'filled' })
    desk.toggleMode('notes')
    expect(sizeOf(desk, 'notes')).toEqual([720, 640])
  })

  it('place a window opened before the desk was measured, once it is', () => {
    let stage: Stage = { width: 1024, height: 768, guess: true }
    const desk = createDesk({ stage: () => stage })
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    desk.open('notes')
    expect(sizeOf(desk, 'notes')).toBe('filled')
    stage = STAGE
    desk.setStage(() => stage)
    expect(sizeOf(desk, 'notes')).toEqual([720, 640])
  })

  it('go in with a window’s own limits in one step, so neither places a waiting window before the other is known, as <Desktop> does', () => {
    const desk = createDesk({ stage: () => STAGE })
    desk.open('chat')
    desk.open('notes')
    desk.setLimits(limits, { defaults: () => WINDOW_SIZES.workspace })
    expect(sizeOf(desk, 'chat')).toEqual([480, 400])
    expect(sizeOf(desk, 'notes')).toEqual([1280, 900])
    expect(desk.limits('notes')).toBe(WINDOW_SIZES.workspace)
  })

  it('place windows waiting on a measured desk at once when given alone, without React and without setLimits', () => {
    const desk = createDesk({ stage: () => STAGE })
    desk.open('notes')
    expect(sizeOf(desk, 'notes')).toBe('filled')
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    expect(sizeOf(desk, 'notes')).toEqual([720, 640])
  })

  it('are kept by setLimits given without them, and cleared by setLimits given them as nothing', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    desk.setLimits(limits)
    expect(desk.limits('notes')).toBe(WINDOW_SIZES.form)
    desk.setLimits(limits, {})
    expect(desk.limits('notes')).toBeNull()
  })

  it('count as the window’s own when a URL is restored: one placed by them stays where it is, one new is placed', () => {
    const desk = make()
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    desk.open('notes')
    const placed = on(desk, 'notes')
    desk.restore(parse(new URLSearchParams('w=notes~,other~'), STAGE, { isKnown: () => true }), { place: true })
    expect(on(desk, 'notes')).toEqual(placed)
    expect(sizeOf(desk, 'other')).toEqual([720, 640])
  })
})

describe('the size scale', () => {
  it('is three preferred sizes: a form, a document and a workspace', () => {
    expect(WINDOW_SIZES).toEqual({
      form: { preferredWidth: 720, preferredHeight: 640 },
      document: { preferredWidth: 960, preferredHeight: 820 },
      workspace: { preferredWidth: 1280, preferredHeight: 900 },
    })
  })

  it('cannot be changed by an app, since every app shares it', () => {
    expect(Object.isFrozen(WINDOW_SIZES)).toBe(true)
    for (const size of Object.values(WINDOW_SIZES)) expect(Object.isFrozen(size)).toBe(true)
  })

  it('limits nothing: each is only a size to open at', () => {
    for (const size of Object.values(WINDOW_SIZES)) expect(Object.keys(size).sort()).toEqual(['preferredHeight', 'preferredWidth'])
  })
})
