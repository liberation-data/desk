import { describe, expect, it } from 'vitest'
import { cubicBezier, easeIn, easeOut, OVERVIEW_SCALE, overviewTiles, planZoom, poseAt } from '../../src/shell/index.js'
import type { OverviewPose, TilePlace } from '../../src/shell/index.js'
import { OVERVIEW_PERSPECTIVE } from '../../src/shell/zoom.js'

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

  it('has no across for a row that fits, where the centre shows only as the row zooms: out and in, or in alone', () => {
    for (const count of [2, 3]) {
      expect(planZoom(desktop(0), { ...desktop(2), fog: 1 }, false, count).phases.map(p => p.name)).toEqual(['out', 'in'])
      expect(planZoom(overview(0), { ...desktop(1), fog: 1 }, false, count).phases.map(p => p.name)).toEqual(['in'])
      expect(planZoom(overview(0), overview(1), false, count).phases).toEqual([])
      // Out ends and in starts on the same row, though the centre between them is another.
      const [out, inward] = planZoom(desktop(0), { ...desktop(1), fog: 1 }, false, count).phases
      expect(overviewTiles(count, inward!.from, 1000)).toEqual(overviewTiles(count, out!.to, 1000).map((place, i) => ({ ...place, layer: overviewTiles(count, inward!.from, 1000)[i]!.layer })))
    }
    // A longer row moves across.
    expect(planZoom(overview(0), { ...desktop(1), fog: 1 }, false, 4).phases.map(p => p.name)).toEqual(['across', 'in'])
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

describe('the overview’s titles', () => {
  /** Where a tile runs on screen, left to right, in the layer's pixels: its translate and scale, under the layer's perspective. */
  const tileOnScreen = (place: TilePlace, width: number) => {
    const f = OVERVIEW_PERSPECTIVE / (OVERVIEW_PERSPECTIVE - place.z)
    const unit = place.scale * f
    const left = width / 2 + place.x * f - (width / 2) * unit
    return { left, right: left + width * unit, unit }
  }
  /** Where its title runs on screen: under the whole tile unless the place says otherwise; null when it is hidden. */
  const titleOnScreen = (place: TilePlace, width: number) => {
    const tile = tileOnScreen(place, width)
    if (place.title === null) return null
    const title = place.title ?? { left: 0, right: 0, scale: 1 }
    const box = width - title.left - title.right
    const centre = title.left + box / 2
    return { left: tile.left + tile.unit * (centre - (box * title.scale) / 2), right: tile.left + tile.unit * (centre + (box * title.scale) / 2), size: tile.unit * title.scale }
  }
  // A 1200 px window less a 76 px dock, and a narrow one.
  const WIDTHS = [1124, 1200, 360]

  it('lie inside the layer, for any count and any workspace in the centre', () => {
    for (const width of WIDTHS) {
      for (const count of [1, 2, 3, 4, 6, 9]) {
        for (let centre = 0; centre < count; centre++) {
          overviewTiles(count, overview(centre), width).forEach((place, i) => {
            const title = titleOnScreen(place, width)
            const where = `${count} at ${width} px, centre ${centre}, tile ${i}`
            // The current one's title always shows.
            if (i === centre) expect(title, where).not.toBeNull()
            if (!title) return
            expect(title.left, where).toBeGreaterThanOrEqual(-0.5)
            expect(title.right, where).toBeLessThanOrEqual(width + 0.5)
            // Still readable: never under half its size at full scale.
            expect(title.size, where).toBeGreaterThanOrEqual(0.5 - 1e-9)
          })
        }
      }
    }
  })

  it('come with the whole row inside the layer when it fits, as GNOME’s do', () => {
    for (const width of WIDTHS) {
      for (const count of [2, 3]) {
        for (let centre = 0; centre < count; centre++) {
          for (const place of overviewTiles(count, overview(centre), width)) {
            const tile = tileOnScreen(place, width)
            expect(tile.left).toBeGreaterThanOrEqual(0)
            expect(tile.right).toBeLessThanOrEqual(width)
          }
        }
      }
    }
  })

  it('lay a row that fits out as GNOME’s overview does: one size, one depth, one line, centred', () => {
    for (const width of WIDTHS) {
      for (const count of [2, 3]) {
        for (let centre = 0; centre < count; centre++) {
          const row = overviewTiles(count, overview(centre), width)
          const where = `${count} at ${width} px, centre ${centre}`
          const tiles = row.map(place => tileOnScreen(place, width))
          for (const place of row) {
            expect(place.scale, where).toBeCloseTo(row[0]!.scale, 9)
            expect(place.z, where).toBeCloseTo(row[0]!.z, 9)
            expect(place.opacity, where).toBeCloseTo(row[0]!.opacity, 9)
          }
          // Scaled about its middle, a tile's top on screen is where its height and depth put it: one line for all.
          for (const tile of tiles) expect(tile.unit, where).toBeCloseTo(tiles[0]!.unit, 9)
          // As much space left of the row as right of it.
          expect(Math.abs(tiles[0]!.left - (width - tiles.at(-1)!.right)), where).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('keep the row centred on the current workspace when it can’t fit', () => {
    const row = overviewTiles(6, overview(4), 1124)
    expect(row[4]!.x).toBe(0)
    expect(row[4]!.scale).toBeCloseTo(OVERVIEW_SCALE)
  })
})
