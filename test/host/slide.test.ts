import { describe, expect, it } from 'vitest'
import { slide, type SlideMotion, type SlideView } from '../../src/host/index.js'
import { animate, slideOffsets, slidePlan, spring, timerClock } from '../../src/shell/motion.js'

/** Desk's real shell motion, as a host passes it. */
const motion: SlideMotion = {
  animate: (o) => animate({ ...o, clock: timerClock(1) }),
  spring,
  slideOffsets,
  slidePlan,
}

const instant = async () => {}

function view(name: string, log: unknown[], capture: () => Promise<string> = async () => `${name}-picture`): SlideView<string> {
  return {
    setBounds: (b) => log.push([name, 'bounds', b.x, b.y, b.width, b.height]),
    setVisible: (v) => log.push([name, 'visible', v]),
    capture: () => { log.push([name, 'capture']); return capture() },
  }
}

describe('slide', () => {
  it('shows the incoming view beside the desktop and captures it before anything moves', async () => {
    const log: unknown[] = []
    const result = await slide({ from: view('a', log), to: view('b', log), direction: 1, width: 1000, height: 600, visible: true, motion, wait: instant })
    expect(log.slice(0, 3)).toEqual([['b', 'bounds', 1000, 0, 1000, 600], ['b', 'visible', true], ['b', 'capture']])
    expect(result.picture).toBe('b-picture')
    expect(result.how).toBe('slid')
  })

  it("keeps the two views a desktop apart on Desk's curve, and ends with the incoming one in place", async () => {
    const log: unknown[] = []
    await slide({ from: view('a', log), to: view('b', log), direction: 1, width: 1000, height: 600, visible: true, motion, wait: instant })
    const moves = log.filter((e) => Array.isArray(e) && e[1] === 'bounds').slice(1, -2) as [string, string, number][]
    expect(moves.length).toBeGreaterThanOrEqual(4)
    for (let i = 0; i < moves.length; i += 2) {
      const [a, b] = [moves[i]!, moves[i + 1]!]
      expect([a[0], b[0]]).toEqual(['a', 'b'])
      expect(b[2] - a[2]).toBe(1000)
    }
    expect(log.slice(-4)).toEqual([['b', 'bounds', 0, 0, 1000, 600], ['b', 'visible', true], ['a', 'visible', false], ['a', 'bounds', 0, 0, 1000, 600]])
  })

  it('brings the incoming view from the left going back', async () => {
    const log: unknown[] = []
    await slide({ from: view('a', log), to: view('b', log), direction: -1, width: 1000, height: 600, visible: true, motion, wait: instant })
    expect(log[0]).toEqual(['b', 'bounds', -1000, 0, 1000, 600])
  })

  // Right to left the next workspace is on the left (desk#606): the host says so, and the slide mirrors.
  it('mirrors in right to left: the next comes in from the left and the one left goes out to the right', async () => {
    const log: unknown[] = []
    await slide({ from: view('a', log), to: view('b', log), direction: 1, rightToLeft: true, width: 1000, height: 600, visible: true, motion, wait: instant })
    expect(log[0]).toEqual(['b', 'bounds', -1000, 0, 1000, 600])
    const moves = log.filter((e) => Array.isArray(e) && e[1] === 'bounds').slice(1, -2) as [string, string, number][]
    expect(moves.length).toBeGreaterThanOrEqual(4)
    for (let i = 0; i < moves.length; i += 2) {
      expect(moves[i]![2]).toBeGreaterThanOrEqual(0)
      expect(moves[i]![2] - moves[i + 1]![2]).toBe(1000)
    }
    const back: unknown[] = []
    await slide({ from: view('a', back), to: view('b', back), direction: -1, rightToLeft: true, width: 1000, height: 600, visible: true, motion, wait: instant })
    expect(back[0]).toEqual(['b', 'bounds', 1000, 0, 1000, 600])
  })

  it('leaves left to right as it was when the host says so', async () => {
    const given: unknown[] = []
    const left: unknown[] = []
    await slide({ from: view('a', given), to: view('b', given), direction: 1, rightToLeft: false, width: 1000, height: 600, visible: true, motion, wait: instant })
    await slide({ from: view('a', left), to: view('b', left), direction: 1, width: 1000, height: 600, visible: true, motion, wait: instant })
    expect(given[0]).toEqual(['b', 'bounds', 1000, 0, 1000, 600])
    expect(given.filter((e) => Array.isArray(e) && e[1] === 'bounds').every((e) => Array.isArray(e) && (e[0] === 'a' ? e[2] <= 0 : e[2] >= 0))).toBe(true)
    expect(left[0]).toEqual(given[0])
  })

  it('jumps with no capture for a host nobody can see, or a person who asked for less motion', async () => {
    for (const options of [{ visible: false }, { visible: true, reducedMotion: true }]) {
      const log: unknown[] = []
      const result = await slide({ from: view('a', log), to: view('b', log), direction: 1, width: 1000, height: 600, motion, ...options })
      expect(result.how).toBe('jumped')
      expect(log.some((e) => Array.isArray(e) && e[1] === 'capture')).toBe(false)
      expect(log.at(-2)).toEqual(['a', 'visible', false])
    }
  })

  it('waits on a capture that never comes, or fails, only until its timeout', async () => {
    const never = await slide({ from: view('a', []), to: view('b', [], () => new Promise(() => {})), direction: 1, width: 10, height: 10, visible: true, motion, wait: instant })
    expect(never.picture).toBeUndefined()
    expect(never.how).toBe('slid')
    const failed = await slide({ from: view('a', []), to: view('b', [], async () => { throw new Error('gone') }), direction: 1, width: 10, height: 10, visible: true, motion })
    expect(failed.picture).toBeUndefined()
  })
})
