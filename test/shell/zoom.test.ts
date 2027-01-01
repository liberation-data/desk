import { describe, expect, it } from 'vitest'
import { cubicBezier, easeIn, easeOut, OVERVIEW_SCALE, overviewTiles, planZoom, poseAt, ZOOM_IN_MS, ZOOM_SLIDE_MS } from '../../src/shell/index.js'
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

  it('slides a row that fits, then zooms about the chosen workspace (#201): nothing goes on a diagonal', () => {
    for (const count of [2, 3]) {
      const names = (from: OverviewPose, to: OverviewPose) => planZoom(from, to, false, count).phases.map(p => p.name)
      // Into a workspace: along at the overview's scale until it is in the middle, then in.
      expect(names(overview(0), { ...desktop(1), fog: 1 })).toEqual(count === 3 ? ['in'] : ['across', 'in'])
      expect(names(overview(0), { ...desktop(0), fog: 1 })).toEqual(['across', 'in'])
      // Out of one: out about its own centre, then back along to the row's middle; the mirror.
      expect(names(desktop(0), overview(0))).toEqual(['out', 'across'])
      expect(names(desktop(1), overview(1))).toEqual(count === 3 ? ['out'] : ['out', 'across'])
      // From one workspace to another: out, along, in.
      expect(names(desktop(0), { ...desktop(count - 1), fog: 1 })).toEqual(['out', 'across', 'in'])
      // In the overview, the row stays on its middle whatever is centred.
      expect(planZoom(overview(0), overview(1), false, count).phases).toEqual([])
    }
    // A longer row moves across, as before.
    expect(planZoom(overview(0), { ...desktop(1), fog: 1 }, false, 4).phases.map(p => p.name)).toEqual(['across', 'in'])
  })

  it('moves the tiles one way at a time: along at one scale, then in and out with the chosen tile held in the middle', () => {
    const W = 1000
    for (const count of [2, 3]) {
      const target = 0
      const plan = planZoom(overview(count - 1), { ...desktop(target), fog: 1 }, false, count)
      const [across, inward] = plan.phases
      expect(across!.name).toBe('across')
      const at = (ms: number) => overviewTiles(count, poseAt(plan, ms), W)
      // Along: every tile the same size the whole way, only x moving.
      const start = at(0)
      for (const ms of [30, 60, 90, across!.durationMs - 1]) at(ms).forEach((tile, i) => expect(tile.scale).toBeCloseTo(start[i]!.scale, 9))
      // At the boundary the chosen tile is in the middle, still at the overview's scale.
      const boundary = at(across!.durationMs)
      expect(boundary[target]!.x).toBe(0)
      expect(boundary[target]!.scale).toBeCloseTo(start[target]!.scale, 9)
      // In: it stays in the middle as it grows to fill the area.
      for (let ms = across!.durationMs; ms <= plan.durationMs; ms += 20) expect(at(ms)[target]!.x).toBe(0)
      expect(at(plan.durationMs)[target]!.scale).toBe(1)
      expect(inward!.name).toBe('in')
      // The mirror: out with the current tile held in the middle, then along at one scale.
      const back = planZoom(desktop(target), overview(target), false, count)
      const [out, along] = back.phases
      const atBack = (ms: number) => overviewTiles(count, poseAt(back, ms), W)
      for (let ms = 0; ms <= out!.durationMs; ms += 20) expect(atBack(ms)[target]!.x).toBe(0)
      const outScale = atBack(out!.durationMs)[target]!.scale
      for (const ms of [out!.durationMs + 30, out!.durationMs + 90]) expect(atBack(ms)[target]!.scale).toBeCloseTo(outScale, 9)
      expect(along!.name).toBe('across')
      // Home: the row on its own middle, as the overview rests.
      expect(atBack(back.durationMs)).toEqual(overviewTiles(count, overview(target), W))
    }
  })

  it('slides a row that fits one way only, never back first, to the tile chosen far from the current one', () => {
    for (const [count, from, to] of [[3, 0, 2], [3, 2, 0], [2, 0, 1], [3, 1, 0]] as const) {
      const plan = planZoom(overview(from), { ...desktop(to), fog: 1 }, false, count)
      const way = Math.sign(overviewTiles(count, poseAt(plan, ZOOM_SLIDE_MS), 1000)[0]!.x - overviewTiles(count, poseAt(plan, 0), 1000)[0]!.x)
      for (let ms = 0; ms < ZOOM_SLIDE_MS; ms += 5) {
        const step = overviewTiles(count, poseAt(plan, ms + 5), 1000)[0]!.x - overviewTiles(count, poseAt(plan, ms), 1000)[0]!.x
        expect(step * way).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('turns a slide cut short toward another tile one way, from where it stands, never back first', () => {
    const count = 3
    for (const [first, second] of [[0, 2], [0, 1], [2, 0], [2, 1], [0, 0]] as const) {
      const firstPlan = planZoom(overview(1), { ...desktop(first), fog: 1 }, false, count)
      for (const cut of [10, 30, 60, 100]) {
        const mid = poseAt(firstPlan, cut)
        const plan = planZoom(mid, { ...desktop(second), fog: 1 }, false, count)
        const x = (ms: number) => overviewTiles(count, poseAt(plan, ms), 1000)[0]!.x
        expect(x(0)).toBeCloseTo(overviewTiles(count, mid, 1000)[0]!.x, 6)
        const across = plan.phases[0]!
        expect(across.name).toBe('across')
        const way = Math.sign(x(across.durationMs) - x(0))
        for (let ms = 0; ms < across.durationMs; ms += 5) expect((x(ms + 5) - x(ms)) * way).toBeGreaterThanOrEqual(-1e-9)
        // Then in about the chosen tile, held in the middle.
        expect(overviewTiles(count, poseAt(plan, across.durationMs), 1000)[second]!.x).toBeCloseTo(0, 6)
      }
      // Cut short and sent back to the overview, the row goes home to its middle the same way.
      const back = planZoom(poseAt(firstPlan, 30), overview(second), false, count)
      const bx = (ms: number) => overviewTiles(count, poseAt(back, ms), 1000)[0]!.x
      const way = Math.sign(bx(back.durationMs) - bx(0))
      for (let ms = 0; ms < back.durationMs; ms += 5) expect((bx(ms + 5) - bx(ms)) * way).toBeGreaterThanOrEqual(-1e-9)
      expect(overviewTiles(count, poseAt(back, back.durationMs), 1000)).toEqual(overviewTiles(count, overview(second), 1000))
    }
  })

  it('from wherever a move was cut short, slides the chosen tile one way to the middle, and holds it there going in', () => {
    // Seeded, so a failure comes back the same.
    let seed = 201
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const pick = (count: number) => Math.floor(random() * count)
    const W = 1000
    for (let run = 0; run < 400; run++) {
      const count = 1 + pick(3)
      const pose = (i: number) => (random() < 0.5 ? desktop(i) : overview(i))
      const first = planZoom(pose(pick(count)), random() < 0.5 ? { ...desktop(pick(count)), fog: 1 } : overview(pick(count)), false, count)
      const from = poseAt(first, random() * first.durationMs)
      const chosen = pick(count)
      const plan = planZoom(from, { ...desktop(chosen), fog: 1 }, false, count)
      const x = (ms: number) => overviewTiles(count, poseAt(plan, ms), W)[chosen]!.x
      const label = `${count}: ${JSON.stringify(from)} to ${chosen}`
      expect(overviewTiles(count, poseAt(plan, 0), W), label).toEqual(overviewTiles(count, from, W).map((place, i) => ({ ...place, layer: overviewTiles(count, poseAt(plan, 0), W)[i]!.layer })))
      let start = 0
      for (const phase of plan.phases) {
        const end = start + phase.durationMs
        if (phase.name === 'across') {
          const way = Math.sign(x(end) - x(start))
          for (let ms = start; ms < end; ms += 5) expect((x(Math.min(ms + 5, end)) - x(ms)) * way, label).toBeGreaterThanOrEqual(0)
          expect(x(end), label).toBe(0)
        }
        if (phase.name === 'in') for (let ms = start; ms <= end; ms += 10) expect(x(ms), label).toBe(0)
        start = end
      }
      expect(overviewTiles(count, poseAt(plan, plan.durationMs), W)[chosen]!.x, label).toBe(0)
    }
  })

  it('ends the overview opened on a row’s middle workspace at rest, so a pose taken from it with another centred moves nothing', () => {
    const open = planZoom(desktop(1), overview(1), false, 3)
    const rest = poseAt(open, open.durationMs)
    expect(planZoom(rest, { ...rest, centre: 2 }, false, 3).phases).toEqual([])
    expect(overviewTiles(3, rest, 1000)).toEqual(overviewTiles(3, overview(1), 1000))
  })

  it('through any run of opens, switches, clicks, arrows and workspaces coming or going, as HostOverview keeps its pose: no frame jumps, and the overview rests unslid', () => {
    // Seeded, so a failure comes back the same. The pose is kept as HostOverview keeps pose.current.
    let seed = 4201
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const pick = (n: number) => Math.floor(random() * n)
    const W = 1000
    const drawn = (count: number, pose: OverviewPose) => overviewTiles(count, pose, W).map(p => [p.x, p.scale] as const)
    for (let run = 0; run < 60; run++) {
      let count = 1 + pick(5)
      let current = pick(count)
      let pose: OverviewPose = desktop(current)
      let covered = false
      let open = false
      // Cut short, a move is still going: only a new request comes next (a workspace coming or going relays out the move's own frames).
      let moving = false
      const log: string[] = []
      for (let step = 0; step < 25; step++) {
        const choices = moving ? ['open', 'switch'] : open ? ['open', 'switch', 'choose', 'arrow', 'add', 'remove'] : ['open', 'switch', 'add', 'remove']
        const what = choices[pick(choices.length)]!
        log.push(`${what} (${count}, ${JSON.stringify(pose)})`)
        const label = log.join(' > ')
        if (what === 'add' || what === 'remove') {
          if (what === 'remove' && count === 1) continue
          // HostOverview's relayout: the centred one kept in the middle, or the nearest if it went.
          const at = Math.round(pose.centre)
          const gone = what === 'remove' ? pick(count) : -1
          const added = what === 'add' ? pick(count + 1) : -1
          count += what === 'add' ? 1 : -1
          if (current === gone) current = Math.min(current, count - 1)
          else if (gone >= 0 && gone < current) current--
          else if (added >= 0 && added <= current) current++
          if (covered) {
            const now = at === gone ? -1 : gone >= 0 ? (gone < at ? at - 1 : at) : added <= at ? at + 1 : at
            pose = { ...pose, centre: now < 0 ? Math.min(pose.centre, count - 1) : pose.centre + now - at }
          }
        } else {
          let to: OverviewPose
          if (what === 'choose') to = { zoom: 0, centre: pick(count), fog: 1, opacity: 1 }
          else if (what === 'arrow') to = { ...pose, zoom: 1, centre: pick(count) }
          else {
            // A request asked with nothing covered starts on the desktop, hazed, its picture in.
            if (!covered) pose = { zoom: 0, centre: current, fog: random() * 0.6, opacity: 1 }
            covered = true
            to = what === 'open' ? { zoom: 1, centre: current, fog: 1, opacity: 1 } : { zoom: 0, centre: pick(count), fog: 1, opacity: 1 }
          }
          open = false
          const plan = planZoom(pose, to, false, count)
          const frames = (ms: number) => drawn(count, plan.phases.length ? poseAt(plan, ms) : to)
          let before = drawn(count, pose)
          frames(0).forEach(([x, s], i) => (expect(x, label).toBeCloseTo(before[i]![0], 6), expect(s, label).toBeCloseTo(before[i]![1], 9)))
          // Cut short now and then by the next request.
          const cut = random() < 0.3 ? random() * plan.durationMs : plan.durationMs
          for (let ms = 1; ms <= cut; ms++) {
            const frame = frames(ms)
            frame.forEach(([x], i) => expect(Math.abs(x - before[i]![0]), label).toBeLessThan(0.05 * W))
            before = frame
          }
          pose = plan.phases.length ? poseAt(plan, cut) : to
          moving = cut < plan.durationMs
          if (moving) continue
          if (to.zoom === 1) open = true
          else {
            current = to.centre
            // The host clears the request on arrival, or asks the next one at once.
            if (random() < 0.5) (pose = desktop(current)), (covered = false)
          }
        }
        // At rest in the overview, a row that fits is on its own middle, so nothing later slides it.
        if (open && count <= 3) expect(pose.slide ?? 0, label).toBe(0)
      }
    }
  })

  it('rests unslid when sent back out of the middle workspace part way in, so an arrow then moves nothing', () => {
    const into = planZoom(overview(1), { ...desktop(1), fog: 1 }, false, 3)
    const back = planZoom(poseAt(into, into.durationMs / 2), overview(1), false, 3)
    const rest = poseAt(back, back.durationMs)
    expect(rest.slide ?? 0).toBe(0)
    expect(planZoom(rest, { ...rest, centre: 2 }, false, 3).phases).toEqual([])
  })

  it('rests the overview on its own middle, whatever slide the pose asked for carries', () => {
    const plan = planZoom(desktop(0), { ...overview(0), slide: 0.5 }, false, 3)
    expect(poseAt(plan, plan.durationMs).slide ?? 0).toBe(0)
  })

  it('goes in from where a pinch leaves it, part way out: no slide jumps', () => {
    const partWay: OverviewPose = { zoom: 0.4, centre: 0, fog: 0.4, opacity: 1 }
    const plan = planZoom(partWay, { ...desktop(0), fog: 0 }, false, 3)
    expect(plan.phases.map(p => p.name)).toEqual(['in'])
    expect(overviewTiles(3, poseAt(plan, 0), 1000)).toEqual(overviewTiles(3, partWay, 1000))
  })

  it('keeps the whole about as long: 120 ms of slide at most beside the zoom', () => {
    const plan = planZoom(overview(0), { ...desktop(0), fog: 1 }, false, 3)
    expect(plan.durationMs).toBe(ZOOM_SLIDE_MS + ZOOM_IN_MS)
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

// In a page that reads right to left the row mirrors (desk#606), as the switcher above it does: the first workspace at the right.
describe('the row in right to left', () => {
  it('mirrors every tile along the row, the first workspace at the right, and nothing else', () => {
    const W = 1000
    for (const count of [2, 3, 6]) {
      for (const pose of [overview(0), overview(1), desktop(1), poseAt(planZoom(overview(0), { ...desktop(1), fog: 1 }, false, count), 120)]) {
        const ltr = overviewTiles(count, pose, W)
        const rtl = overviewTiles(count, pose, W, true)
        rtl.forEach((place, i) => {
          const where = `${count} tiles, tile ${i}`
          expect(place.x, where).toBe(-ltr[i]!.x || 0)
          expect([place.z, place.scale, place.opacity, place.layer], where).toEqual([ltr[i]!.z, ltr[i]!.scale, ltr[i]!.opacity, ltr[i]!.layer])
        })
      }
      // Whole in the overview, the first workspace is the rightmost tile and the last the leftmost.
      const row = overviewTiles(count, overview(0), W, true).map(p => p.x)
      expect(row[0], `${count} tiles`).toBe(Math.max(...row))
      expect(row.at(-1), `${count} tiles`).toBe(Math.min(...row))
    }
  })

  it('mirrors each title with its tile, so it still keeps to the part that shows', () => {
    // A long row, whose end tiles run off the edges: their titles are the ones kept in.
    const ltr = overviewTiles(6, overview(0), 1000)
    const rtl = overviewTiles(6, overview(0), 1000, true)
    expect(ltr.some(p => p.title === null)).toBe(true)
    expect(ltr.some(p => p.title && Math.abs(p.title.left - p.title.right) > 1)).toBe(true)
    rtl.forEach((place, i) => {
      const t = ltr[i]!.title
      if (!t) return expect(place.title).toBeNull()
      expect(place.title!.left).toBeCloseTo(t.right)
      expect(place.title!.right).toBeCloseTo(t.left)
      expect(place.title!.scale).toBeCloseTo(t.scale)
    })
  })

  it('leaves left to right as it was, with the direction given or not', () => {
    expect(overviewTiles(3, overview(0), 1000, false)).toEqual(overviewTiles(3, overview(0), 1000))
    expect(overviewTiles(3, overview(0), 1000)[0]!.x).toBeLessThan(0)
  })
})
