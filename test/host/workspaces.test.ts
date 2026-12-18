// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import { createFrameViews, FRAME_SANDBOX } from '../../src/host/index.js'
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
})
