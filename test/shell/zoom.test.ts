import { describe, expect, it } from 'vitest'
import { cubicBezier, easeIn, easeOut, OVERVIEW_SCALE, overviewTiles, planZoom, poseAt } from '../../src/shell/index.js'
import type { OverviewPose } from '../../src/shell/index.js'

const desktop = (centre: number): OverviewPose => ({ zoom: 0, centre, fog: 0, opacity: 1 })
const overview = (centre: number): OverviewPose => ({ zoom: 1, centre, fog: 1, opacity: 1 })

describe('the easings', () => {
  it('are CSS’s: ease-out fast first, ease-in slow first, both from 0 to 1', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.25)).toBeGreaterThan(0.25)
    expect(easeIn(0.25)).toBeLessThan(0.25)
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 3)
  })
})

describe('planZoom', () => {
  it('goes out, across and in for a click on another workspace: 650 ms', () => {
    const plan = planZoom(desktop(0), { ...desktop(2), fog: 1 })
    expect(plan.phases.map(p => [p.name, p.durationMs])).toEqual([['out', 200], ['across', 250], ['in', 200]])
    expect(plan.durationMs).toBe(650)
  })

  it('only goes out to open the overview, and only in to close it: 200 ms each way', () => {
    expect(planZoom(desktop(1), overview(1)).phases.map(p => p.name)).toEqual(['out'])
    expect(planZoom(overview(1), { ...desktop(1), fog: 1 }).phases.map(p => p.name)).toEqual(['in'])
    expect(planZoom(overview(1), { ...desktop(1), fog: 1 }).durationMs).toBe(200)
  })

  it('moves across and in from the overview to another tile', () => {
    expect(planZoom(overview(0), { ...desktop(1), fog: 1 }).phases.map(p => p.name)).toEqual(['across', 'in'])
  })

  it('is one 120 ms fade at the goal under reduced motion', () => {
    const plan = planZoom(desktop(0), overview(2), true)
    expect(plan.phases).toHaveLength(1)
    expect(plan.durationMs).toBe(120)
    expect(poseAt(plan, 0)).toEqual({ ...overview(2), opacity: 0 })
    expect(poseAt(plan, 60).opacity).toBeCloseTo(0.5)
    expect(poseAt(plan, 60).zoom).toBe(1)
  })
})

describe('poseAt', () => {
  it('walks the phases: zoomed out after the first, centred on the target after the second, home at the end', () => {
    const plan = planZoom(desktop(0), { ...desktop(2), fog: 1 })
    expect(poseAt(plan, 0)).toEqual(desktop(0))
    expect(poseAt(plan, 100).zoom).toBeGreaterThan(0.5)
    expect(poseAt(plan, 200)).toMatchObject({ zoom: 1, centre: 0 })
    expect(poseAt(plan, 325).centre).toBeCloseTo(1, 1)
    expect(poseAt(plan, 450)).toMatchObject({ zoom: 1, centre: 2 })
    expect(poseAt(plan, 650)).toEqual({ ...desktop(2), fog: 1 })
    expect(poseAt(plan, 9999)).toEqual({ ...desktop(2), fog: 1 })
  })

  it('has a pose for a plan with nothing to do', () => {
    expect(planZoom(desktop(1), desktop(1)).phases).toEqual([])
    expect(poseAt(planZoom(desktop(1), desktop(1)), 0)).toEqual(desktop(1))
  })
})

describe('overviewTiles', () => {
  it('at full size, fills the area with the centred tile and puts the others just beside it, as the slide does', () => {
    const [a, b, c] = overviewTiles(3, desktop(1), 1000)
    expect(b).toMatchObject({ x: 0, z: -0, scale: 1, opacity: 1 })
    expect(a!.x).toBe(-1000)
    expect(c!.x).toBe(1000)
  })

  it('in the overview, puts neighbours further back, smaller and fainter, the centre on top', () => {
    const [a, b, c, d] = overviewTiles(4, overview(1), 1000)
    expect(b!.scale).toBeCloseTo(OVERVIEW_SCALE)
    expect(b!.z).toBe(-0)
    for (const side of [a!, c!]) {
      expect(side.z).toBeLessThan(0)
      expect(side.scale).toBeLessThan(b!.scale)
      expect(side.opacity).toBeLessThan(1)
    }
    expect(d!.z).toBeLessThan(c!.z)
    expect(d!.opacity).toBeLessThan(c!.opacity)
    expect(b!.layer).toBeGreaterThan(a!.layer)
    expect(b!.layer).toBeGreaterThan(d!.layer)
    // The row is evenly spaced, with a gap between tiles.
    expect(c!.x - b!.x).toBe(b!.x - a!.x)
    expect(c!.x - b!.x).toBeGreaterThan(1000 * OVERVIEW_SCALE)
  })

  it('moves smoothly while the row moves across', () => {
    const half = overviewTiles(2, { ...overview(0), centre: 0.5 }, 1000)
    expect(half[0]!.x).toBe(-half[1]!.x)
    expect(half[0]!.scale).toBeCloseTo(half[1]!.scale)
  })
})
