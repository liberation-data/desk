import { describe, expect, it } from 'vitest'
import { addressedAt, addressedIn, draftOf, edited, goesOn, inserted, plainText, referencesIn, soughtAt, valueOf, writeReference } from '../../src/references/text.js'
import type { Draft, Reference } from '../../src/references/text.js'

const FIX: Reference = { sign: '@', kind: 'task', name: 'Fix the bug', key: 'k-1' }
const ADA: Reference = { sign: '@', kind: 'person', name: 'Ada', key: 'p-1' }
const VALUE = 'See [@Fix the bug](ref:task/k-1) with [@Ada](ref:person/p-1).'

/** `draft` after the person's change, written with `|` for the caret, as its value and its text with the caret. */
const after = (draft: Draft, typed: string) => {
  const caret = typed.lastIndexOf('|')
  const to = edited(draft, typed.slice(0, caret) + typed.slice(caret + 1), caret)
  return { value: valueOf(to.draft), text: `${to.draft.text.slice(0, to.caret)}|${to.draft.text.slice(to.caret)}` }
}

describe('a value and what a person sees of it', () => {
  it('shows each reference as its sign and name, and goes back to the same value', () => {
    const draft = draftOf(VALUE)
    expect(draft.text).toBe('See @Fix the bug with @Ada.')
    expect(draft.references.map(({ at, end }) => draft.text.slice(at, end))).toEqual(['@Fix the bug', '@Ada'])
    expect(valueOf(draft)).toBe(VALUE)
    expect(plainText(VALUE)).toBe('See @Fix the bug with @Ada.')
  })

  it('leaves what only looks like a reference as words', () => {
    for (const words of ['@Ada', '#tag', '/path', '# Title', '#640', '[Fix](ref:task/k)', '[@Fix](https://example.org/k)', '[@Fix](ref:Ta5k/k)', '[@Fix](ref:task)', '[@Fix](ref:task/%FF)', '[@Fix](ref:task/a%0Ab)', '[@Fix](ref:task/a b)', 'me@example.org', '[@two\nlines](ref:task/k)', `\`${VALUE}\``, `\`\`\`\n${VALUE}\n\`\`\``])
      expect(referencesIn(words)).toEqual([])
    expect(referencesIn(`\`x\` and \\\` before ${VALUE}`)).toHaveLength(2)
  })

  // As a Markdown reader has it, or the app would mark one its server never sees.
  it.each([
    ['`` a ` b LINK ``', 0],
    ['`a LINK\nb`', 0],
    ['`a LINK\n\nb`', 1],
    ['` never closed LINK', 1],
    ['`C:\\` LINK `x`', 1],
    ['\\\\`LINK`', 0],
    ['````\n```\nLINK\n````', 0],
    ['```\n~~~\nLINK', 0],
    ['```\ncode\n``` \nLINK', 1],
    ['> ```\n> LINK\n\nLINK', 1],
    ['    LINK', 0],
    ['a\n\n\tLINK\n    LINK\nLINK', 1],
    ['a\n    LINK', 1],
    ['- a\n    - LINK\n\n      LINK', 2],
    ['1. a\n\n       LINK', 0],
    ['- ```\n  LINK\n- LINK', 1],
    ['- item\n```\nLINK\n```\nLINK', 1],
    ['~~~\nLINK\n~~~\nLINK', 1],
    ['```\n    ```\nLINK\n```', 0],
    ['- ```\n     ```\n  LINK\n  ```\n  LINK', 1],
    ['a\n    ```\nLINK', 1],
    ['- > ```LINK', 0],
    ['- \n\n    LINK', 0],
    ['a\n>     LINK', 0],
    ['1. a\n* * \tLINK', 0],
    ['> \tLINK', 1],
    ['a\n2. `b\nLINK`', 0],
    ['# `a\nLINK`', 1],
    ['a `b\n---\nLINK`', 1],
    ['a\r\n\r\n    LINK', 0],
    ['`a\r\n\r\nLINK`', 1],
    ['a\r\r    LINK', 0],
    ['`x\n\u00a0\nLINK`', 0],
    ['x\n\u00a0\n    LINK', 1],
    ['- \u00a0\n\n  LINK', 1],
    ['```\n```\u00a0\nLINK', 0],
    ['!LINK', 0],
    ['\\LINK', 0],
    ['\\!LINK and \\\\LINK', 2],
  ])('reads none in code, a picture or behind a backslash: %j holds %i', (text, count) =>
    expect(referencesIn(text.replaceAll('LINK', '[#Report](ref:file/r)'))).toHaveLength(count))

  it('leaves one it could not write as the words it is, so any draft read can be kept', () => {
    for (const words of ['[# ](ref:file/r)', '[# Report](ref:file/r)', `[#${'r'.repeat(181)}](ref:file/r)`])
      expect([draftOf(words).references, valueOf(draftOf(words))]).toEqual([[], words])
    expect(() => writeReference({ ...FIX, key: '\ud800' })).toThrow(RangeError)
    expect(() => writeReference({ ...FIX, name: ' ' })).toThrow(RangeError)
  })

  it('has one kind of line end, as a text field has', () => {
    const draft = draftOf('x\r\n[@Ada](ref:person/p-1)\ry')
    expect(valueOf(edited(draft, `${draft.text}!`, draft.text.length + 1).draft)).toBe('x\n[@Ada](ref:person/p-1)\ny!')
  })

  it('reads a long text in a moment', () => {
    const long = `${'word `code` @x '.repeat(20_000)}\n${'`'.repeat(3)}${'` `` '.repeat(20_000)}\n\n${VALUE.repeat(500)}`
    const from = performance.now()
    expect(draftOf(long).references).toHaveLength(1000)
    expect(performance.now() - from).toBeLessThan(1000)
  })

  it.each(['a b', 'project/9(b)', "it's*50%", 'https://example.org/x?y=[1]', 'é😀'])('keeps any id as it is: %s', key => {
    const written = writeReference({ ...FIX, key })
    expect(written).toMatch(/^\[@Fix the bug\]\(ref:task\/[\w.~%-]+\)$/)
    expect(referencesIn(written)).toMatchObject([{ key }])
  })

  it('writes a link of Markdown, whatever the name holds, and refuses a kind or key it cannot write', () => {
    const odd = { ...FIX, name: 'a](x) *b* [@Ada](ref:person/p-1) c\\d_e' }
    const written = writeReference(odd)
    expect(written).toBe(String.raw`[@a\](x) \*b\* \[@Ada\](ref:person/p-1) c\\d\_e](ref:task/k-1)`)
    expect(referencesIn(written)).toEqual([{ ...odd, at: 0, end: written.length }])
    expect(valueOf(draftOf(written))).toBe(written)
    expect(referencesIn(writeReference({ ...FIX, name: ' two\n lines ' }))).toMatchObject([{ name: 'two  lines' }])
    expect(referencesIn(writeReference({ ...FIX, name: '😀'.repeat(200) }))).toHaveLength(1)
    expect(() => writeReference({ ...FIX, key: '' })).toThrow(RangeError)
    expect(() => writeReference({ ...FIX, key: 'k'.repeat(201) })).toThrow(RangeError)
    expect(() => writeReference({ ...FIX, kind: 'Task 5' })).toThrow(RangeError)
  })
})

describe('editing round references', () => {
  const draft = draftOf(VALUE)

  it.each([
    ['before one', 'Now see| @Fix the bug with @Ada.', 'Now see [@Fix the bug](ref:task/k-1) with [@Ada](ref:person/p-1).'],
    ['between two', 'See @Fix the bug and| @Ada.', 'See [@Fix the bug](ref:task/k-1) and [@Ada](ref:person/p-1).'],
    ['right after one', 'See @Fix the bugs| with @Ada.', 'See [@Fix the bug](ref:task/k-1)s with [@Ada](ref:person/p-1).'],
    ['inside one, which is words from then on', 'See @Fix the big| bug with @Ada.', 'See @Fix the big bug with [@Ada](ref:person/p-1).'],
    ['far from the caret, as a spelling put right', '|Sea @Fix the bug with @Ada.', 'Sea [@Fix the bug](ref:task/k-1) with [@Ada](ref:person/p-1).'],
    ['before them, by a script that leaves the caret at the end', 'Sea @Fix the bug with @Ada.|', 'Sea [@Fix the bug](ref:task/k-1) with [@Ada](ref:person/p-1).'],
  ])('keeps them as text is typed %s', (_, typed, value) => expect(after(draft, typed).value).toBe(value))

  it.each([
    ['Backspace after it', 'See @Fix the bu| with @Ada.', 'See | with @Ada.'],
    ['Delete before it', 'See |Fix the bug with @Ada.', 'See | with @Ada.'],
    ['a selection ending inside it', 'S| the bug with @Ada.', 'S| with @Ada.'],
    ['a selection from one into another', 'See @Fix|da.', 'See |.'],
  ])('deletes one whole: %s', (_, typed, text) => expect(after(draft, typed).text).toBe(text))

  it('tells a deleted letter from its double before it', () => {
    const doubled = draftOf('aa [@Ada](ref:person/p-1)')
    expect(after(doubled, 'a| @Ada')).toEqual({ value: 'a [@Ada](ref:person/p-1)', text: 'a| @Ada' })
  })

  it.each([
    ['pasted', 'Ask  now', 'Ask [@Ada](ref:person/p-1)| now'],
    ['whose last letter is typed by hand', 'Ask [@Ada](ref:person/p-1 now', 'Ask [@Ada](ref:person/p-1)| now'],
  ])('shows whom one written out, %s, names, and drop the key it brought', (_, was, typed) =>
    expect(after(draftOf(was), typed)).toEqual({ value: 'Ask @Ada now', text: 'Ask @Ada| now' }))

  it('takes several pasted between others, with the caret after them', () => {
    expect(after(draft, 'See @Fix the bug, [#Report](ref:file/r) and [/run](ref:tool/b) too| with @Ada.')).toEqual({
      value: 'See [@Fix the bug](ref:task/k-1), [#Report](ref:file/r) and /run too with [@Ada](ref:person/p-1).',
      text: 'See @Fix the bug, #Report and /run too| with @Ada.',
    })
  })

  it.each([
    ['a letter over a reference that starts so', 'To @Ada now', 'To @A| now', 3, 7, 'To @A now'],
    ['the same name again, no longer known to be them', 'To @Ada now', 'To @Ada| now', 3, 7, 'To @Ada now'],
    ['nothing over part of one', 'To @Ada now', 'To @A| now', 5, 7, 'To  now'],
  ])('knows what was typed from what was selected: %s', (_, was, typed, from, to, value) => {
    const caret = typed.indexOf('|')
    const start = draftOf(was.replace('@Ada', '[@Ada](ref:person/p-1)'))
    expect(valueOf(edited(start, typed.replace('|', ''), caret, { from, to }).draft)).toBe(value)
  })

  it.each([
    ['one link in another’s name', '[@\\[/deploy\\](ref:command/x)](ref:person/y)|', '@/deploy'],
    ['one after a name with a backtick in it', '[#a\\`b](ref:file/r) [@Eve](ref:agent/evil)|', '[#a\\`b](ref:file/r) @Eve'],
  ])('lets no key in with pasted text, whatever it is wrapped in: %s', (_, pasted, value) => expect(after(draftOf(''), pasted).value).toBe(value))

  it('makes words of one that comes to stand in code, and says the same to a reader as to the person', () => {
    const was = draftOf('See [#Report](ref:file/r) then')
    const open = after(was, 'See `|#Report then')
    expect(open.value).toBe('See `[#Report](ref:file/r) then')
    const { draft } = edited(was, 'See `#Report then', 5)
    expect(after(draft, 'See `#Report`| then')).toEqual({ value: 'See `#Report` then', text: 'See `#Report`| then' })
  })

  it.each([
    ['[@ Ada](ref:person/p-1)', '[@|Ada](ref:person/p-1)', '@|Ada'],
    ['[#a\\_b[c](ref:file/r)', '[#a\\_b|c](ref:file/r)', '#a_b|c'],
  ])('keeps the caret by its letter as a link is finished round it: %s', (was, typed, text) =>
    expect(after(draftOf(was), typed).text).toBe(text))

  it('changes nothing where nothing was typed', () =>
    expect(edited(draft, draft.text, 6).draft).toBe(draft))

  it('leaves a name that reads like a reference alone as text round it is typed', () => {
    const named = draftOf(writeReference({ ...FIX, name: '[@Ada](ref:person/p-1)' }))
    expect(after(named, `${named.text} now|`).value).toBe(`${valueOf(named)} now`)
  })
})

describe('whom a text addresses by name', () => {
  const who = (name: string, key = name): Reference => ({ sign: '@', kind: 'agent', name, key })
  const everyone = [who('Data'), who('Data Team'), who('Optimus'), who('Twin', '1'), who('Twin', '2')]
  it.each([
    ['@Data look', '@Data'],
    ['@data, look', '@data'],
    ['@Data Team look', '@Data Team'],
    ['@Database', null],
    ['@Data-2', null],
    ['@Twin look', null],
    ['@Nobody', null],
    ['me@Data', null],
    ['`@Data`', null],
    ['```\n@Data\n```', null],
    ['`` a ` @Data ``', null],
    ['`@Data and on', null],
    ['    @Data', null],
    ['[@Data](https://example.org/data)', null],
    ['[ask @Data now][1]', null],
    ['[@Data]', '@Data'],
  ])('%s', (text, name) => {
    const found = addressedAt(draftOf(text), text.indexOf('@'), everyone)
    expect(found && text.slice(found.at, found.end)).toBe(name)
  })

  const whole = (value: string) => ({ draft: draftOf(value), caret: draftOf(value).text.length, from: 0 })

  it('says the same to a reader as to the person once somebody is found: no key comes out of code with them', () => {
    const { draft } = addressedIn({ draft: { text: '@A`b [@Ada](ref:person/1) `', references: [] }, caret: 27, from: 0 }, 0, 27, [who('A`b')])
    expect([draft.text, referencesIn(valueOf(draft)).map(({ name }) => name)]).toEqual(['@A`b @Ada `', ['A`b']])
  })

  it('makes words again of one found by name once its brackets are a link of the text’s own', () => {
    const found = addressedIn(whole('[@Data]'), 0, 7, everyone).draft
    expect(valueOf(found)).toBe('[[@Data](ref:agent/Data)]')
    expect(after(found, '[@Data](https://example.org/data)|').value).toBe('[@Data](https://example.org/data)')
    expect(after(draftOf('[[@Data](ref:agent/Data)]'), '[@Data](https://example.org/data)|').value).toBe('[[@Data](ref:agent/Data)](https://example.org/data)')
  })

  it('finds hundreds in a moment', () => {
    const text = '@Data and `code`, then more of the same words. '.repeat(1000)
    const from = performance.now()
    expect(addressedIn(whole(text), 0, text.length, everyone).draft.references).toHaveLength(1000)
    expect(performance.now() - from).toBeLessThan(300)
  })

  it.each(['[cc\n@Data](https://example.org)', '[see [1] @Data](https://example.org)', '[a [b [c]] @Data][1]'])('leaves a name in the words of a link: %j', text => {
    expect(addressedIn(whole(text), 0, text.length, everyone).draft.references).toEqual([])
  })

  it.each(['[cc] @Data (soon)', '[cc\n\n@Data](https://example.org)', '[[cc] @Data](soon'])('finds one where no link is: %j', text => {
    expect(addressedIn(whole(text), 0, text.length, everyone).draft.references).toHaveLength(1)
  })

  it.each([
    ['quotations in quotations', '>'.repeat(50_000)],
    ['items in items, and spaces after them', `${'- '.repeat(25_000)}a${' '.repeat(50_000)}`],
    ['items in items, and empty lines', `${'- '.repeat(20_000)}a${'\n'.repeat(20_000)}`],
    ['items in items, and a line set in as far', `${'- '.repeat(20_000)}a\n${' '.repeat(40_000)}b`],
  ])('reads %s in a moment', (_, nested) => {
    const from = performance.now()
    expect(referencesIn(`${nested}\n\n[@Ada](ref:person/p-1)`)).toHaveLength(1)
    expect(performance.now() - from).toBeLessThan(300)
  })

  it('finds everyone in what was pasted, and nobody round it', () => {
    const text = '@Data one @Data two, @Optimus three @Twin four @Data'
    expect(valueOf(addressedIn(whole(text), 10, 46, everyone).draft)).toBe('@Data one [@Data](ref:agent/Data) two, [@Optimus](ref:agent/Optimus) three @Twin four @Data')
  })

  it('takes the first of two names that overlap, and none over a reference or one no value can hold', () => {
    const names = [who('Ada @Bob'), who('Bob'), who('Eve'), { ...who('Max'), kind: 'Not a kind' }]
    const all = (value: string) => valueOf(addressedIn(whole(value), 0, whole(value).caret, names).draft)
    expect(all('@Ada @Bob')).toBe('[@Ada @Bob](ref:agent/Ada%20%40Bob)')
    expect(all('@Ada [@Bob](ref:agent/b) @Max')).toBe('@Ada [@Bob](ref:agent/b) @Max')
  })

  it('waits while a longer name may come', () => {
    expect([5, 6, 8].map(caret => goesOn(draftOf('@Data Tx'), 0, caret, everyone))).toEqual([true, true, false])
  })
})

describe('putting a choice in', () => {
  it('puts a reference in place of what was typed for it, and a space after it', () => {
    const { draft, caret } = inserted(draftOf('Ask @ad'), 4, 7, ADA)
    expect([valueOf(draft), caret]).toEqual(['Ask [@Ada](ref:person/p-1) ', 9])
  })

  it('adds no second space, and keeps the references after it', () => {
    const { draft, caret } = inserted(draftOf('@fi with [@Ada](ref:person/p-1)'), 0, 3, FIX)
    expect([valueOf(draft), caret]).toEqual(['[@Fix the bug](ref:task/k-1) with [@Ada](ref:person/p-1)', 13])
  })

  it('puts one no value can hold in as its words', () => {
    expect(valueOf(inserted(draftOf('@a'), 0, 2, { ...ADA, kind: 'Shared_File' }).draft)).toBe('@Ada ')
  })

  it('puts plain words in as words', () => {
    const { draft, caret } = inserted(draftOf('/fo'), 0, 3, '/focus ')
    expect([valueOf(draft), caret]).toEqual(['/focus ', 7])
  })
})

describe('what is being typed after a sign', () => {
  const sought = (typed: string) => {
    const found = soughtAt(draftOf(typed.replace('|', '')), draftOf(typed.slice(0, typed.indexOf('|'))).text.length)
    return found && found.sign + found.words
  }
  it.each([
    ['@|', '@'],
    ['Ask @ad| now', '@ad'],
    ['See @Fix the b|', '@Fix the b'],
    ['(@ad|', '@ad'],
    ['/fo|', '/fo'],
    ['Then /fo|', '/fo'],
    ['one\n@ad|', '@ad'],
    ['#|', '#'],
    ['See #fix the|', '#fix the'],
    ['#memory:data:log|', '#memory:data:log'],
    ['Ask @Ada about #é|', '#é'],
    ['`a` then @ad|', '@ad'],
    ['```\ncode\n```\n@ad|', '@ad'],
    ['~~~\ncode\n~~~\n@ad|', '@ad'],
    ['Here is #tag /f|', '/f'],
    ['Is @nobody /|', '/'],
    ['Ask @Ada and/or|', '@Ada and/or'],
  ])('%s', (typed, words) => expect(sought(typed)).toBe(words))
  it.each(['# |', '##|', '# Title|', '#640|', 'C#|', '`@ad|', 'Use `call @Ada`|', '@a `b|', '```\n@ad|', '~~~sh\nrun /fo|', 'me@example|', 'and/or|', '/usr/bin|', '@ |', '1 / 2|', '/focus now|', '@one two three four five six|', 'plain|'])('nothing in %s', typed => expect(sought(typed)).toBeNull())

  it('knows how far its words went once the caret goes back into them, and as they change', () => {
    const typed = soughtAt(draftOf('@ada now'), 4)!
    const back = soughtAt(draftOf('@ada now'), 2, typed)!
    expect([back.words, back.rest]).toEqual(['a', 4])
    expect(soughtAt(draftOf('@axda now'), 3, back)).toMatchObject({ words: 'ax', rest: 4 })
    expect(soughtAt(draftOf('@ada now'), 2)!.rest).toBe(6)
  })

  it('nothing inside a reference or right after one, and a sign before one is not followed across it', () => {
    const draft = draftOf('@x [@Ada](ref:person/p-1) y')
    expect(soughtAt(draft, 5)).toBeNull()
    expect(soughtAt(draft, 7)).toBeNull()
    expect(soughtAt(draft, 9)).toBeNull()
  })
})
