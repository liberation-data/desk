import { describe, expect, it } from 'vitest'
import { activeIn, CLOSED, next, returnIn, shownIn } from '../../src/references/list.js'
import type { ListEvent, ListState, ReferenceChoice } from '../../src/references/list.js'
import type { Sought } from '../../src/references/text.js'

const seek = (words: string, at = 0): Sought => ({ sign: '@', words, at, end: at + words.length + 1, rest: 0 })
const choice = (name: string): ReferenceChoice => ({ id: name, name, insert: `@${name}` })
const typed = (words: string, at?: number): ListEvent => ({ on: 'typed', sought: seek(words, at) })
const answer = (names: string[], more = false): ListEvent => ({ on: 'answer', answer: { choices: names.map(choice), more } })
const after = (...events: ListEvent[]) => events.reduce<ListState>(next, CLOSED)
const active = (state: ListState) => activeIn(state)?.name

describe('the list', () => {
  it('starts on the first choice, and the arrows go round', () => {
    const open = after(typed('a'), answer(['Ada', 'Alan']))
    expect(active(open)).toBe('Ada')
    expect(active(next(open, { on: 'step', by: -1 }))).toBe('Alan')
    expect(active(next(next(open, { on: 'step', by: 1 }), { on: 'step', by: 1 }))).toBe('Ada')
  })

  it('shows the last choices while the next words are looked for, and takes none of them', () => {
    const looking = after(typed('a'), answer(['Ada', 'Alan']), typed('al'))
    expect(shownIn(looking).map(({ name }) => name)).toEqual(['Ada', 'Alan'])
    expect([active(looking), returnIn(looking, 'Enter')]).toEqual([undefined, 'wait'])
    expect(returnIn(next(looking, answer(['Alan'])), 'Enter')).toBe('take')
  })

  it('leaves Return to the field with nothing to choose, or a choice typed in full', () => {
    expect(returnIn(after(typed('zz'), answer([])), 'Enter')).toBe('pass')
    expect(returnIn(after(typed('Ada'), answer(['Ada', 'Adam'])), 'Enter')).toBe('pass')
    expect(returnIn(after(typed('Ada'), answer(['Ada', 'Adam']), { on: 'step', by: 1 }), 'Enter')).toBe('take')
  })

  it('keeps Return while what the words name isn’t known yet, and never Tab', () => {
    for (const early of [after(typed('a')), after(typed('a'), answer([], true))])
      expect([returnIn(early, 'Enter'), returnIn(early, 'Tab')]).toEqual(['wait', 'pass'])
    expect(returnIn(after(typed('a'), answer(['Ada']), typed('al')), 'Tab')).toBe('pass')
  })

  it('keeps the choice the person moved to as more arrive, and the first while they have not', () => {
    const moved = after(typed('a'), answer(['Ada', 'Alan'], true), { on: 'step', by: 1 })
    expect(active(next(moved, answer(['Abe', 'Ada', 'Alan'])))).toBe('Alan')
    expect(active(next(moved, answer(['Abe', 'Ada'])))).toBe('Abe')
    expect(active(after(typed('a'), answer(['Ada'], true), answer(['Abe', 'Ada'])))).toBe('Abe')
  })

  it('stays away from a sign once put away, and opens for another', () => {
    const away = after(typed('a'), answer(['Ada']), { on: 'dismiss' })
    expect(next(away, typed('ad')).is).toBe('put away')
    expect(next(away, answer(['Ada'])).is).toBe('put away')
    expect(next(away, typed('', 9)).is).toBe('looking')
    expect(next(next(away, { on: 'typed', sought: null }), typed('')).is).toBe('looking')
  })

  it('goes away by itself once nothing has the name and the sentence goes on', () => {
    expect(after(typed('Ada said'), answer([])).is).toBe('put away')
    expect(after(typed('Ada said'), answer([], true)).is).toBe('answered')
    expect(after(typed('zz'), answer([])).is).toBe('answered')
  })

  it('looks again as they go back on the words nothing had, and keeps what an answer says of them', () => {
    const away = after(typed('Plan B'), answer([]))
    expect([next(away, typed('Plan Bee')).is, next(away, typed('Plan')).is]).toEqual(['put away', 'looking'])
    expect(after(typed('Plan B'), { on: 'answer', answer: { choices: [], note: 'You are offline.' } }).is).toBe('answered')
  })

  it('hears nothing once closed', () => {
    for (const event of [answer(['Ada']), { on: 'step', by: 1 }, { on: 'dismiss' }] as const) expect(next(CLOSED, event)).toBe(CLOSED)
  })
})
