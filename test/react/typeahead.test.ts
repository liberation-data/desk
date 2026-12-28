import { describe, expect, it } from 'vitest'
import { NOTHING_TYPED, TYPED_MS, typeahead } from '../../src/react/typeahead.js'
import type { Typed } from '../../src/react/typeahead.js'

/** Each key typed [gap] ms after the one before, from row [from]: the rows the keys land on. */
const typing = (labels: readonly (string | null)[], from: number, keys: string, gap: number) => {
  let at = from
  let typed: Typed = NOTHING_TYPED
  let now = 10_000
  return [...keys].map(key => {
    now += gap
    const found = typeahead(labels, at, typed, key, now)
    typed = found.typed
    if (found.index >= 0) at = found.index
    return found.index
  })
}

describe('typeahead (desk#474)', () => {
  const MODELS = ['Gemma', 'Granite', 'Llama', 'Qwen', 'Gpt-oss']

  it('moves on to the next row a letter starts each time it is typed again, quickly or slowly, wrapping', () => {
    expect(typing(MODELS, -1, 'gggg', 50)).toEqual([0, 1, 4, 0])
    expect(typing(MODELS, -1, 'gggg', TYPED_MS + 1)).toEqual([0, 1, 4, 0])
  })

  it('narrows to a word typed quickly, from the row it is on, and starts again after a pause', () => {
    expect(typing(MODELS, -1, 'gr', 50)).toEqual([0, 1])
    // On Gemma already, "ge" stays there rather than moving past it.
    expect(typing(MODELS, 0, 'ge', 50)).toEqual([1, 0])
    expect(typing(MODELS, -1, 'gq', TYPED_MS + 1)).toEqual([0, 3])
  })

  it('passes over a row that cannot be chosen, and finds nothing when nothing starts so', () => {
    expect(typing(['Gemma', null, 'Granite'], 0, 'g', 50)).toEqual([2])
    expect(typing(MODELS, 0, 'z', 50)).toEqual([-1])
    expect(typing([null, null], -1, 'g', 50)).toEqual([-1])
    expect(typing([], -1, 'g', 50)).toEqual([-1])
  })

  it('reads letters in any case', () => {
    expect(typing(MODELS, -1, 'Q', 50)).toEqual([3])
  })

  it('cycles a letter whose lower case is two characters, as İ is, like any other', () => {
    expect(typing(['İzmir', 'Ankara', 'İstanbul'], -1, 'İİİ', 50)).toEqual([0, 2, 0])
  })

  it('looks for the whole word once another letter follows repeated ones', () => {
    expect(typing(['Gemma', 'Granite', 'Ggr'], -1, 'ggr', 50)).toEqual([0, 1, 2])
    expect(typing(MODELS, -1, 'ggr', 50)).toEqual([0, 1, -1])
  })
})
