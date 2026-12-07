// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, WINDOW_SIZES } from '../../src/core/index.js'
import type { Desk, DeskOptions, WindowLimits } from '../../src/core/index.js'
import { Desktop, DeskProvider, openAbout, PANEL_LIMITS, SIDEBAR_SIZE } from '../../src/react/index.js'
import type { DeskApp, DesktopProps } from '../../src/react/index.js'

/* jsdom has no layout, so the stage says how big it is: a large desk. */
let stage = { width: 2560, height: 1400 }

beforeEach(() => {
  stage = { width: 2560, height: 1400 }
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.width : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.height : 0 } })
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
})

const CHAT: WindowLimits = { preferredWidth: 480, preferredHeight: 400 }
const limits = (id: string): WindowLimits | null => (id === 'chat' ? CHAT : null)
const APP: DeskApp = { name: 'Garage', settings: { layout: 'sidebar', sections: [{ id: 'units', title: 'Units', content: <p>Kilometres</p> }] } }

function mount(props: Partial<DesktopProps>, options: DeskOptions = {}, app?: DeskApp): Desk {
  const desk = createDesk(options)
  render(
    <DeskProvider desk={desk} {...(app ? { app } : {})}>
      <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} {...props} />
    </DeskProvider>,
  )
  return desk
}
const sizeOf = (desk: Desk, id: string) => {
  const w = desk.getState().windows.find(w => w.id === id)
  return w?.mode === 'floating' ? [w.frame.width, w.frame.height] : w?.mode
}

describe('defaultLimits on <Desktop>', () => {
  it('opens a window whose app declares nothing at that size, free, in the middle', () => {
    const desk = mount({ defaultLimits: WINDOW_SIZES.workspace })
    act(() => desk.open('notes'))
    expect(desk.getState().windows[0]).toEqual({ id: 'notes', mode: 'floating', frame: { x: 640, y: 250, width: 1280, height: 900 } })
  })

  it('applies only where limits gives null: the app’s own limits win', () => {
    const desk = mount({ limits, defaultLimits: WINDOW_SIZES.workspace })
    act(() => {
      desk.open('chat')
      desk.open('notes')
    })
    expect(sizeOf(desk, 'chat')).toEqual([480, 400])
    expect(sizeOf(desk, 'notes')).toEqual([1280, 900])
  })

  it('places windows open before it mounts, on a desk already measured, by their own limits first', () => {
    const desk = createDesk({ stage: () => ({ width: 2560, height: 1400 }) })
    desk.open('chat')
    desk.open('notes')
    render(
      <DeskProvider desk={desk}>
        <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} limits={limits} defaultLimits={WINDOW_SIZES.workspace} />
      </DeskProvider>,
    )
    expect(sizeOf(desk, 'chat')).toEqual([480, 400])
    expect(sizeOf(desk, 'notes')).toEqual([1280, 900])
  })

  it('gives way to limits the desk was made with, too', () => {
    const desk = mount({ defaultLimits: WINDOW_SIZES.form }, { limits })
    act(() => {
      desk.open('chat')
      desk.open('notes')
    })
    expect(sizeOf(desk, 'chat')).toEqual([480, 400])
    expect(sizeOf(desk, 'notes')).toEqual([720, 640])
  })

  it('changes nothing when it is not given: a window that declares nothing fills the desk, as before', () => {
    const desk = mount({ limits })
    act(() => desk.open('notes'))
    expect(sizeOf(desk, 'notes')).toBe('filled')
    expect(document.querySelector<HTMLElement>('[data-desk-window="notes"]')?.style.maxWidth).toBe('')
  })

  it('clears, when it is not given, defaults set earlier with desk.setDefaultLimits, as its limits replace the desk’s', () => {
    const desk = createDesk()
    desk.setDefaultLimits(() => WINDOW_SIZES.form)
    render(
      <DeskProvider desk={desk}>
        <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} limits={limits} />
      </DeskProvider>,
    )
    act(() => desk.open('notes'))
    expect(sizeOf(desk, 'notes')).toBe('filled')
    expect(desk.limits('notes')).toBeNull()
  })

  it('still fills a desk too small for it, as a laptop’s is', () => {
    stage = { width: 1280, height: 760 }
    const desk = mount({ defaultLimits: WINDOW_SIZES.workspace })
    act(() => desk.open('notes'))
    expect(sizeOf(desk, 'notes')).toBe('filled')
  })

  it('leaves About a centred panel and Settings at its own size: Desk declares theirs', () => {
    const desk = mount({ defaultLimits: WINDOW_SIZES.workspace }, {}, APP)
    act(() => openAbout(desk))
    expect(sizeOf(desk, 'about')).toBe('filled')
    expect(document.querySelector<HTMLElement>('[data-desk-window="about"]')?.style.maxWidth).toBe(`${PANEL_LIMITS.maxWidth}px`)
    act(() => desk.toggleMode('about'))
    expect(sizeOf(desk, 'about')).not.toEqual([1280, 900])
    act(() => desk.open('settings', { size: SIDEBAR_SIZE }))
    expect(sizeOf(desk, 'settings')).toEqual([SIDEBAR_SIZE.width, SIDEBAR_SIZE.height])
    expect(desk.limits('about')).toBeNull()
  })
})
