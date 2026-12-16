import { describe, expect, it } from 'vitest'
import { parsePlain, quote } from '../../src/editor/plain.js'

describe('parsePlain', () => {
  it('splits paragraphs on blank lines and keeps line breaks within one', () => {
    expect(parsePlain('Hi Sam,\n\nLine one\nLine two\n\n\nBye')).toEqual([
      { kind: 'para', text: 'Hi Sam,' },
      { kind: 'para', text: 'Line one\nLine two' },
      { kind: 'para', text: 'Bye' },
    ])
  })

  it('gathers a reply’s quoted lines into one quote, with runs of empty quoted lines gone', () => {
    const body = 'No worries!\r\n\r\nOn 1/2/26, Sam wrote:\r\n> Hi,\r\n>\r\n> It was an accident.\r\n>\r\n>\r\n>\r\n> Regards,\r\n> Sam\r\n>\r\n'
    expect(parsePlain(body)).toEqual([
      { kind: 'para', text: 'No worries!' },
      { kind: 'para', text: 'On 1/2/26, Sam wrote:' },
      {
        kind: 'quote',
        blocks: [
          { kind: 'para', text: 'Hi,' },
          { kind: 'para', text: 'It was an accident.' },
          { kind: 'para', text: 'Regards,\nSam' },
        ],
      },
    ])
  })

  it('nests quotes of quotes, written ">>" or "> >"', () => {
    for (const body of ['> outer\n>> inner', '> outer\n> > inner']) {
      expect(parsePlain(body)).toEqual([
        { kind: 'quote', blocks: [{ kind: 'para', text: 'outer' }, { kind: 'quote', blocks: [{ kind: 'para', text: 'inner' }] }] },
      ])
    }
  })

  it('keeps a quote open over a blank line inside it', () => {
    expect(parsePlain('> a\n\n> b\n\nMine')).toEqual([
      { kind: 'quote', blocks: [{ kind: 'para', text: 'a' }, { kind: 'para', text: 'b' }] },
      { kind: 'para', text: 'Mine' },
    ])
  })

  it('draws a quote of only empty lines as nothing', () => {
    expect(parsePlain('Hi\n>\n>\n')).toEqual([{ kind: 'para', text: 'Hi' }])
  })

  it('reads bullets and numbers as lists, with text before and after', () => {
    expect(parsePlain('Bring:\n- tea\n* cake\n• chairs\nThanks\n\n1. first\n2) second')).toEqual([
      { kind: 'para', text: 'Bring:' },
      { kind: 'list', ordered: false, start: 1, items: ['tea', 'cake', 'chairs'] },
      { kind: 'para', text: 'Thanks' },
      { kind: 'list', ordered: true, start: 1, items: ['first', 'second'] },
    ])
  })

  it('runs an item on over indented lines', () => {
    expect(parsePlain('- one that\n  wraps\n- two')).toEqual([{ kind: 'list', ordered: false, start: 1, items: ['one that wraps', 'two'] }])
  })

  it('starts a numbered list where the writer did', () => {
    expect(parsePlain('3. third\n4. fourth')).toEqual([{ kind: 'list', ordered: true, start: 3, items: ['third', 'fourth'] }])
  })

  it('keeps a lone number that isn’t 1 as text, as written', () => {
    expect(parsePlain('2026) was a year')).toEqual([{ kind: 'para', text: '2026) was a year' }])
    expect(parsePlain('12) the twelfth')).toEqual([{ kind: 'para', text: '12) the twelfth' }])
  })

  it('starts a new list when bullets turn to numbers', () => {
    expect(parsePlain('- a\n1. b')).toEqual([
      { kind: 'list', ordered: false, start: 1, items: ['a'] },
      { kind: 'list', ordered: true, start: 1, items: ['b'] },
    ])
  })

  it('leaves a dash without a space, or a lone "-----Original Message-----", as text', () => {
    expect(parsePlain('-----Original Message-----\n-x')).toEqual([{ kind: 'para', text: '-----Original Message-----\n-x' }])
  })

  it('finds lists inside quotes', () => {
    expect(parsePlain('> - a\n> - b')).toEqual([{ kind: 'quote', blocks: [{ kind: 'list', ordered: false, start: 1, items: ['a', 'b'] }] }])
  })
})

describe('quote', () => {
  it('quotes each line, deepens quoted ones, and marks blank ones', () => {
    expect(quote('Hi\r\n\r\n> earlier\n')).toBe('> Hi\n>\n>> earlier')
  })

  it('reads back as a quote of the same text', () => {
    const text = 'Hi,\n\n- a\n- b\n\n> before'
    expect(parsePlain(quote(text))).toEqual([{ kind: 'quote', blocks: parsePlain(text) }])
  })
})
