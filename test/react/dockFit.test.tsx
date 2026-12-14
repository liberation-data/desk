import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { foldInto, MORE_STACK } from '../../src/react/Dock.js'
import { dockFit } from '../../src/react/dockFit.js'
import { dockItem, dockSeparator } from '../../src/react/index.js'
import type { DockEntry } from '../../src/react/index.js'

// A column dock's length as the host draws it: 9 px padding at each end, two rules (1 px with 4 px either side), a 6 px gap.
const lengthOf = (buttons: number, size: number, gap = 6, rules = 2) => 18 + rules * 9 + buttons * size + (buttons + rules - 1) * gap

describe('dockFit (desk#274)', () => {
  const limits = { largest: 56, least: 48, foldable: 12 }

  it('keeps the largest size while everything fits', () => {
    const length = lengthOf(8, 56)
    expect(dockFit({ room: length + 40, length, buttons: 8, size: 56, gap: 6, folded: 0 }, limits)).toEqual({ size: 56, folded: 0 })
  })

  it('grows smaller as the dock fills, but never below the least size', () => {
    // 12 buttons at 56 run 96 px past a room that holds them at 48.
    const room = lengthOf(12, 48) + 30
    const fit = dockFit({ room, length: lengthOf(12, 56), buttons: 12, size: 56, gap: 6, folded: 0 }, limits)
    expect(fit.folded).toBe(0)
    expect(fit.size).toBeGreaterThanOrEqual(48)
    expect(fit.size).toBeLessThan(56)
    expect(lengthOf(12, fit.size)).toBeLessThanOrEqual(room)
  })

  it('at the least size, folds just enough into More for the rest and More to fit', () => {
    const room = lengthOf(10, 48)
    const fit = dockFit({ room, length: lengthOf(16, 56), buttons: 16, size: 56, gap: 6, folded: 0 }, limits)
    expect(fit.size).toBe(48)
    // 16 buttons, room for 10: 7 fold, and 9 stay beside More.
    expect(fit.folded).toBe(7)
    expect(lengthOf(16 - fit.folded + 1, 48)).toBeLessThanOrEqual(room)
  })

  it('reads the same answer from a dock drawn folded or smaller already, so it settles rather than flips', () => {
    const room = lengthOf(10, 48)
    const first = dockFit({ room, length: lengthOf(16, 56), buttons: 16, size: 56, gap: 6, folded: 0 }, limits)
    const drawn = 16 - first.folded + 1
    expect(dockFit({ room, length: lengthOf(drawn, 48), buttons: drawn, size: 48, gap: 6, folded: first.folded }, limits)).toEqual(first)
  })

  it('grows back, and unfolds, when the room comes back', () => {
    const drawn = 10
    const fit = dockFit({ room: lengthOf(16, 56) + 10, length: lengthOf(drawn, 48), buttons: drawn, size: 48, gap: 6, folded: 7 }, limits)
    expect(fit).toEqual({ size: 56, folded: 0 })
  })

  it('folds no fewer than two, and no more than may fold', () => {
    const tight = lengthOf(12, 48) - 10
    expect(dockFit({ room: tight, length: lengthOf(12, 56), buttons: 12, size: 56, gap: 6, folded: 0 }, limits).folded).toBe(2)
    expect(dockFit({ room: lengthOf(4, 48), length: lengthOf(16, 56), buttons: 16, size: 56, gap: 6, folded: 0 }, { ...limits, foldable: 5 }).folded).toBe(5)
    // With one entry that may fold, folding it would save nothing: the dock keeps its least size.
    expect(dockFit({ room: tight, length: lengthOf(12, 56), buttons: 12, size: 56, gap: 6, folded: 0 }, { ...limits, foldable: 1 })).toEqual({ size: 48, folded: 0 })
  })

  it('never grows past its largest, nor shrinks where the least is the largest (an app dock)', () => {
    const length = lengthOf(20, 48)
    expect(dockFit({ room: length - 100, length, buttons: 20, size: 48, gap: 6, folded: 0 }, { largest: 48, least: 48, foldable: 0 })).toEqual({ size: 48, folded: 0 })
  })
})

describe('foldInto', () => {
  const icon = <svg />
  const entries: DockEntry[] = [
    dockItem({ id: 'host', label: 'Chat', icon }),
    dockSeparator('a'),
    dockItem({ id: 'w1', label: 'Studio', icon }),
    dockSeparator('b'),
    ...['Images', 'Song', 'Speech', 'Video', 'Logs'].map(label => dockItem({ id: label, label, icon })),
  ]
  const foldable = ['Images', 'Song', 'Speech', 'Video', 'Logs']

  it('puts the last of the foldable entries in one More stack, where the first of them was, and keeps the rest', () => {
    const folded = foldInto(entries, foldable, 3)
    expect(folded.map(e => e.id)).toEqual(['host', 'a', 'w1', 'b', 'Images', 'Song', JSON.stringify([MORE_STACK, 'Logs'])])
    const more = folded.at(-1)
    expect(more?.type).toBe('stack')
    if (more?.type !== 'stack') return
    expect(more.items.map(i => i.id)).toEqual(['Speech', 'Video', 'Logs'])
    // The count said in words, as the HIG has a count said (§2).
    expect(more.label).toBe('More, 3 windows')
  })

  it('folds nothing for fewer than two, and only items it was given', () => {
    expect(foldInto(entries, foldable, 1)).toBe(entries)
    expect(foldInto(entries, ['w1', 'host'], 2).map(e => e.id)).toEqual([JSON.stringify([MORE_STACK, 'w1']), 'a', 'b', 'Images', 'Song', 'Speech', 'Video', 'Logs'])
    expect(foldInto(entries, [], 4)).toBe(entries)
  })
})

describe('the dock sizes a host asks for (desk#274)', () => {
  const tokens = readFileSync('src/css/tokens.css', 'utf8')
  const shell = readFileSync('src/css/shell.css', 'utf8')

  it('an app dock never shrinks: its least size is its size', () => {
    expect(tokens).toMatch(/--desk-dock-size: 48px;/)
    expect(tokens).toMatch(/--desk-dock-size-min: 48px;/)
  })

  it("a host's dock starts a little larger and grows smaller only back to an app dock's size", () => {
    expect(shell).toMatch(/\.desk-shell \{[^}]*--desk-dock-size: 56px;[^}]*--desk-dock-size-min: 48px;/)
  })
})
