// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import { createFrameViews, FRAME_SANDBOX, WorkspaceSwitcher } from '../../src/host/index.js'
import type { SlideMotion, SwitchGestures } from '../../src/host/index.js'
import { fakeViews, workspaceHostSpecs } from '../../src/host/specs.js'
import type { SpecAssert, SpecViews } from '../../src/host/specs.js'

const assert: SpecAssert = {
  equal: (actual, expected, message) => expect(actual, message).toBe(expected),
  deepEqual: (actual, expected, message) => expect(actual, message).toEqual(expected),
}

/** The browser host's adapter over [ids]: frames of another origin than the page's (jsdom's), each in the area. */
function frameViews(ids: readonly string[]): SpecViews {
  const container = document.createElement('div')
  // jsdom lays nothing out: the area is given a size, so the specs can tell where each frame stands.
  Object.defineProperty(container, 'clientWidth', { value: 800 })
  Object.defineProperty(container, 'clientHeight', { value: 500 })
  document.body.append(container)
  const views = createFrameViews({
    container,
    workspaces: ids.map((id) => ({ id, title: id, url: `http://127.0.0.1:5190/${id}` })),
    onMessage: () => {},
  })
  // Where each frame stands as drawn, read off the page rather than from the adapter's own record.
  const placement = (id: string): number | null => {
    const box = views.frame(id)?.parentElement
    if (!box || box.hidden) return null
    const moved = /translateX\((-?\d+)px\)/.exec(box.style.transform)
    return moved ? Number(moved[1]) : 0
  }
  return { views, placement, close: () => { views.close(); container.remove() } }
}

// One suite, two adapters: a difference between them is a failing spec here.
describe('fake views', () => workspaceHostSpecs({ describe, it }, assert, fakeViews))
describe('browser frames', () => workspaceHostSpecs({ describe, it }, assert, frameViews))

describe('the browser host’s frames', () => {
  const setup = () => {
    const container = document.createElement('div')
    document.body.append(container)
    const heard: [string, unknown][] = []
    const views = createFrameViews({
      container,
      workspaces: [
        { id: 'console', title: 'Worlds', url: '/ui/', allow: 'microphone' },
        { id: 'studio', title: 'Studio', url: 'http://127.0.0.1:5190/' },
      ],
      onMessage: (id, message) => heard.push([id, message]),
    })
    views.open('console')
    views.open('studio')
    return { views, heard, container }
  }

  it('sandboxes a frame of another origin, and gives the page’s own origin only what it is allowed', () => {
    const { views } = setup()
    expect(views.frame('studio')?.getAttribute('sandbox')).toBe(FRAME_SANDBOX)
    expect(views.frame('studio')?.referrerPolicy).toBe('no-referrer')
    expect(views.frame('console')?.hasAttribute('sandbox')).toBe(false)
    expect(views.frame('console')?.allow).toBe('microphone')
    expect(views.frame('studio')?.title).toBe('Studio')
    views.close()
  })

  it('hears a frame only from its own window at its own origin', () => {
    const { views, heard } = setup()
    const studio = views.frame('studio')?.contentWindow
    const hello = { desk: DESK_PROTOCOL, kind: 'hello' }
    window.dispatchEvent(new MessageEvent('message', { data: hello, origin: 'http://127.0.0.1:5190', source: studio ?? null }))
    window.dispatchEvent(new MessageEvent('message', { data: hello, origin: 'https://evil.example', source: studio ?? null }))
    window.dispatchEvent(new MessageEvent('message', { data: hello, origin: 'http://127.0.0.1:5190', source: views.frame('console')?.contentWindow ?? null }))
    window.dispatchEvent(new MessageEvent('message', { data: hello, origin: 'http://127.0.0.1:5190', source: window }))
    expect(heard).toEqual([['studio', hello]])
    views.close()
    window.dispatchEvent(new MessageEvent('message', { data: hello, origin: 'http://127.0.0.1:5190', source: studio ?? null }))
    expect(heard).toHaveLength(1)
  })

  it('posts to a frame at its own origin, never to *', () => {
    const { views } = setup()
    const studio = views.frame('studio')?.contentWindow
    if (!studio) throw new Error('the frame has no window')
    const targets: string[] = []
    const original = studio.postMessage.bind(studio)
    studio.postMessage = ((message: unknown, origin: string) => {
      targets.push(origin)
      return original(message, origin)
    }) as typeof studio.postMessage
    views.post('studio', { desk: DESK_PROTOCOL, kind: 'role', primary: false })
    expect(targets).toEqual(['http://127.0.0.1:5190'])
    views.close()
  })

  it('opens a frame only when asked, and hides it until shown', () => {
    const container = document.createElement('div')
    const views = createFrameViews({ container, workspaces: [{ id: 'a', title: 'A', url: '/a' }], onMessage: () => {} })
    expect(container.children).toHaveLength(0)
    const view = views.open('a')
    expect(views.placement('a')).toBeNull()
    view.setVisible(true)
    view.setBounds({ x: 120, y: 0, width: 800, height: 600 })
    expect(views.placement('a')).toBe(120)
    expect((container.firstElementChild as HTMLElement).style.transform).toBe('translateX(120px)')
    views.close()
  })

  it('refuses a workspace at an address that is not http(s): its origin would be opaque', () => {
    const container = document.createElement('div')
    for (const url of ['javascript:void(0)', 'data:text/html,hi', 'about:blank']) {
      expect(() => createFrameViews({ container, workspaces: [{ id: 'a', title: 'A', url }], onMessage: () => {} })).toThrow(/http\(s\)/)
    }
  })
})

describe('the switcher, beyond what every adapter is held to', () => {
  /** A motion whose slides each wait for the test to land or fail them. */
  const motion = () => {
    const slides: { land: () => void; fail: () => void }[] = []
    const m: SlideMotion = {
      animate: () => ({ done: new Promise<string>((resolve, reject) => slides.push({ land: () => resolve('done'), fail: () => reject(new Error('the view went')) })) }),
      spring: () => () => 1,
      slideOffsets: (progress, direction, width) => ({ leaving: -direction * progress * width, arriving: direction * (1 - progress) * width }),
      slidePlan: () => ({ kind: 'slide', durationMs: 10 }),
    }
    const sliding = async (count: number) => {
      for (let i = 0; i < 200 && slides.length < count; i++) await new Promise((r) => setTimeout(r, 5))
      expect(slides).toHaveLength(count)
      return slides[count - 1]!
    }
    return { motion: m, sliding }
  }
  const switcher = (m: SlideMotion, gestures?: SwitchGestures) => {
    const under = fakeViews(['a', 'b', 'c'])
    return { under, switcher: new WorkspaceSwitcher({ order: () => ['a', 'b', 'c'], front: 'a', views: under.views, motion: m, ...(gestures ? { gestures } : {}) }) }
  }

  // The host tells the switcher which way its page reads (desk#606), read as each slide begins.
  it('slides mirrored where the host reads right to left, as each slide begins', async () => {
    let rtl = true
    const m = motion()
    const under = fakeViews(['a', 'b', 'c'])
    const s = new WorkspaceSwitcher({ order: () => ['a', 'b', 'c'], front: 'a', views: under.views, motion: m.motion, rightToLeft: () => rtl })
    const first = s.switchTo('b')
    // Placed beside the desktop before anything moves: on its left, where the next one is.
    await m.sliding(1)
    expect(under.placement('b')).toBe(-800)
    ;(await m.sliding(1)).land()
    await first
    rtl = false
    const second = s.switchTo('c')
    await m.sliding(2)
    expect(under.placement('c')).toBe(800)
    ;(await m.sliding(2)).land()
    await second
  })

  it('puts a swipe under the fingers back, and gives a switch to a swipe settling', async () => {
    const calls: string[] = []
    let busy = false
    const gestures: SwitchGestures = { cancel: () => calls.push('cancel'), busy: () => busy, slideTo: (id) => calls.push(`slide to ${id}`), rest: () => calls.push('rest') }
    const m = motion()
    const { switcher: s } = switcher(m.motion, gestures)
    busy = true
    expect(s.inFront('a')).toBe(false)
    expect(s.hold()).toBe(false)
    expect(await s.switchTo('c')).toBe('given to the swipe')
    expect(calls).toEqual(['cancel', 'slide to c'])
    s.cancelGesture()
    expect(calls.slice(2)).toEqual(['cancel', 'rest'])
    busy = false
    const outcome = s.switchTo('b')
    ;(await m.sliding(1)).land()
    expect(await outcome).toBe('switched')
    expect(calls.at(-1)).toBe('cancel')
  })

  it('a failed slide takes the switch asked for meanwhile with it, and the next switch runs', async () => {
    const m = motion()
    const { under, switcher: s } = switcher(m.motion)
    const first = s.switchTo('b')
    const failing = await m.sliding(1)
    const meanwhile = s.switchTo('c')
    failing.fail()
    await expect(first).rejects.toThrow('the view went')
    await expect(meanwhile).rejects.toThrow('the view went')
    expect(s.sliding).toBe(false)
    expect(s.front).toBe('a')
    expect(under.views.opened('c')).toBe(false)
    const again = s.switchTo('c')
    ;(await m.sliding(2)).land()
    expect(await again).toBe('switched')
  })

  it('once closed, does not follow a slide with the switch asked for meanwhile', async () => {
    const m = motion()
    const { under, switcher: s } = switcher(m.motion)
    const first = s.switchTo('b')
    const sliding = await m.sliding(1)
    const meanwhile = s.switchTo('c')
    s.close()
    sliding.land()
    expect(await first).toBe('switched')
    expect(await meanwhile).toBe('replaced by a later switch')
    expect(s.front).toBe('b')
    expect(under.views.opened('c')).toBe(false)
  })
})

