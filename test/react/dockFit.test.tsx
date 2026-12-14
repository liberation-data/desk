import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { foldInto, MORE_STACK } from '../../src/react/Dock.js'
import { dockFit, dockLength } from '../../src/react/dockFit.js'
import { dockItem, dockSeparator } from '../../src/react/index.js'
import type { DockEntry } from '../../src/react/index.js'


// A column dock as the host draws it: 9 px padding at each end, a 6 px gap, rules 9 px long with their margins.
const costs = (room: number) => ({ room, padding: 18, gap: 6, rule: 9 })
// A dock of [all] buttons in two groups parted by two rules; folding n of them leaves all - n + 1 (More) buttons.
const shape = (all: number, rules = 2) => (folded: number) => ({ buttons: folded >= 2 ? all - folded + 1 : all, rules })

describe('dockFit (desk#274)', () => {
  const limits = { largest: 56, least: 48, foldable: 12 }

  it('keeps the largest size while everything fits', () => {
    const room = dockLength(costs(0), shape(8)(0), 56) + 40
    expect(dockFit(costs(room), limits, shape(8))).toEqual({ size: 56, folded: 0 })
  })

  it('grows smaller as the dock fills, but never below the least size', () => {
    const room = dockLength(costs(0), shape(12)(0), 48) + 30
    const fit = dockFit(costs(room), limits, shape(12))
    expect(fit.folded).toBe(0)
    expect(fit.size).toBeGreaterThanOrEqual(48)
    expect(fit.size).toBeLessThan(56)
    expect(dockLength(costs(0), shape(12)(0), fit.size)).toBeLessThanOrEqual(room)
  })

  it('then folds the fewest into More for the rest and More to fit', () => {
    const room = dockLength(costs(0), { buttons: 10, rules: 2 }, 48)
    const fit = dockFit(costs(room), limits, shape(16))
    // 16 buttons, room for 10: 7 fold, and 9 stay beside More.
    expect(fit).toEqual({ size: 48, folded: 7 })
  })

  it('answers from the room and the entries alone, so the same room gives the same answer however it was drawn', () => {
    const room = dockLength(costs(0), { buttons: 10, rules: 2 }, 48)
    expect(dockFit(costs(room), limits, shape(16))).toEqual(dockFit(costs(room), limits, shape(16)))
    // The room back: everything unfolds at the largest size.
    expect(dockFit(costs(dockLength(costs(0), shape(16)(0), 56) + 10), limits, shape(16))).toEqual({ size: 56, folded: 0 })
  })

  it('counts a rule that folding tidies away, so it settles on the fold that fits', () => {
    // Folding 3 or more takes the whole trailing group, and its rule with it.
    const tidied = (folded: number) => ({ buttons: folded >= 2 ? 6 - folded + 1 : 6, rules: folded >= 3 ? 1 : 2 })
    const room = dockLength(costs(0), { buttons: 4, rules: 1 }, 48)
    expect(dockFit(costs(room), limits, tidied)).toEqual({ size: 48, folded: 3 })
  })

  it('folds no fewer than two, and no more than may fold', () => {
    const tight = dockLength(costs(0), shape(12)(0), 48) - 10
    expect(dockFit(costs(tight), limits, shape(12)).folded).toBe(2)
    expect(dockFit(costs(dockLength(costs(0), { buttons: 4, rules: 2 }, 48)), { ...limits, foldable: 5 }, shape(16)).folded).toBe(5)
    // With one entry that may fold, folding it would save nothing: the dock keeps its least size.
    expect(dockFit(costs(tight), { ...limits, foldable: 1 }, shape(12))).toEqual({ size: 48, folded: 0 })
  })

  it('while the fold is held, fits the size alone', () => {
    const room = dockLength(costs(0), { buttons: 10, rules: 2 }, 48)
    expect(dockFit(costs(room), limits, shape(16), 0)).toEqual({ size: 48, folded: 0 })
    expect(dockFit(costs(room + 200), limits, shape(16), 7)).toEqual({ size: 56, folded: 7 })
  })

  it('never grows past its largest, nor shrinks where the least is the largest (an app dock)', () => {
    const room = dockLength(costs(0), shape(20)(0), 48) - 100
    expect(dockFit(costs(room), { largest: 48, least: 48, foldable: 0 }, shape(20))).toEqual({ size: 48, folded: 0 })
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
    expect(folded.map(e => e.id)).toEqual(['host', 'a', 'w1', 'b', 'Images', 'Song', JSON.stringify([MORE_STACK, ''])])
    const more = folded.at(-1)
    expect(more?.type).toBe('stack')
    if (more?.type !== 'stack') return
    expect(more.items.map(i => i.id)).toEqual(['Speech', 'Video', 'Logs'])
    // The count said in words, as the HIG has a count said (§2).
    expect(more.label).toBe('More, 3 items')
  })

  it('says in its name how many of its windows need attention, and nothing when none do', () => {
    const badged = (ids: readonly string[]) => entries.map(e => (e.type === 'item' && ids.includes(e.id) ? { ...e, badge: 4 } : e))
    const label = (from: readonly DockEntry[]) => {
      const more = foldInto(from, foldable, 3).at(-1)
      return more?.type === 'stack' ? more.label : undefined
    }
    expect(label(badged(['Logs']))).toBe('More, 3 items, 1 needs attention')
    expect(label(badged(['Video', 'Logs', 'Images']))).toBe('More, 3 items, 2 need attention')
    expect(label(entries)).toBe('More, 3 items')
  })

  it('folds nothing for fewer than two, and only items it was given', () => {
    expect(foldInto(entries, foldable, 1)).toBe(entries)
    expect(foldInto(entries, ['w1', 'host'], 2).map(e => e.id)).toEqual([JSON.stringify([MORE_STACK, '']), 'a', 'b', 'Images', 'Song', 'Speech', 'Video', 'Logs'])
    expect(foldInto(entries, [], 4)).toBe(entries)
  })
})

describe('the dock sizes a host asks for (desk#274)', () => {
  const tokens = readFileSync('src/css/tokens.css', 'utf8')
  const shell = readFileSync('src/css/shell.css', 'utf8')

  it('an app dock never shrinks: its least size is its size', () => {
    expect(tokens).toMatch(/--desk-dock-size: 48px;/)
    // The size itself, not a copy of its number: an app that sets a larger size does not shrink unasked.
    expect(tokens).toMatch(/--desk-dock-size-min: var\(--desk-dock-size\);/)
  })

  it("a host's dock starts a little larger and grows smaller only back to an app dock's size", () => {
    expect(shell).toMatch(/\.desk-shell \{[^}]*--desk-dock-size: 56px;[^}]*--desk-dock-size-min: 48px;/)
  })
})
