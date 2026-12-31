import { describe, expect, it } from 'vitest'
import type { DeskWindow, Frame } from '../../src/core/index.js'
import { nextKeyed } from '../../src/react/keyedWindow.js'
import type { Keyed, KeyedEvent, KeyedNext } from '../../src/react/keyedWindow.js'

/*
 * Every way the keyboard mode goes on or ends (#158), in one table: the mode owns only the arrow keys, Return and
 * Escape while the keyboard is in the moving window, and anything else ends it, keeping what is shown unless the
 * desk changed the window.
 */

const FROM: Frame = { x: 100, y: 100, width: 400, height: 300 }
const MOVED: Frame = { ...FROM, x: 110 }
const was = { id: 'b', mode: 'floating', frame: FROM } as unknown as DeskWindow
const replaced = { ...was } as DeskWindow

const keyed = (frame: Frame = MOVED): Keyed => ({ id: 'b', gesture: 'move', origin: FROM, frame, from: FROM, was })
const desk = (over: Partial<Extract<KeyedEvent, { type: 'desk' }>> = {}): KeyedEvent => ({ type: 'desk', window: was, key: 'b', desktop: true, ...over })
const key = (k: string, over: Partial<Extract<KeyedEvent, { type: 'key' }>> = {}): KeyedEvent => ({ type: 'key', key: k, shift: false, plain: true, inside: true, ...over })

const PASS: KeyedNext = { kind: 'pass' }
const end = (how: 'keep' | 'back' | 'quiet', apply: 'float' | 'place' | null = null): KeyedNext => ({ kind: 'end', how, apply })

describe('the keyboard mode, every event', () => {
  const rows: [string, KeyedEvent, KeyedNext, Frame?][] = [
    // The desk, first.
    ['the desk as it was goes on', desk(), PASS],
    ['the window replaced (snap, Arrange, zoom, restore) ends quietly', desk({ window: replaced }), end('quiet')],
    ['the window closed ends quietly', desk({ window: undefined }), end('quiet')],
    ['replaced while another became key: the desk still wins', desk({ window: replaced, key: 'a' }), end('quiet')],
    ['another key window keeps what is shown, in place', desk({ key: 'a' }), end('keep', 'place')],
    ['no key window (minimized) keeps it, in place', desk({ key: null }), end('keep', 'place')],
    ['another key window with nothing stepped changes nothing', desk({ key: 'a' }), end('keep'), FROM],
    ['one window at a time puts it back', desk({ desktop: false }), end('back')],
    // The pointer and the focus.
    ['a pointer pressed anywhere keeps it', { type: 'pointer' }, end('keep', 'float')],
    ['a pointer with nothing stepped changes nothing', { type: 'pointer' }, end('keep'), FROM],
    ['a sheet attached to the window keeps it', { type: 'sheet' }, end('keep', 'float')],
    ['focus moving within the window goes on', { type: 'focus', inside: true }, PASS],
    ['focus leaving the window keeps it', { type: 'focus', inside: false }, end('keep', 'float')],
    ['the page losing the focus puts it back', { type: 'blur' }, end('back')],
    // The keys.
    ['an arrow steps 10', key('ArrowRight'), { kind: 'step', dx: 10, dy: 0 }],
    ['an arrow with Shift steps 50', key('ArrowUp', { shift: true }), { kind: 'step', dx: 0, dy: -50 }],
    ['Return keeps it', key('Enter'), end('keep', 'float')],
    ['Return with nothing stepped changes nothing', key('Enter'), end('keep'), FROM],
    ['Escape puts it back', key('Escape'), end('back')],
    ['another key is the window’s', key('a'), PASS],
    ['Tab is the window’s', key('Tab'), PASS],
    ['an arrow with Ctrl, Alt or ⌘ is the window’s', key('ArrowLeft', { plain: false }), PASS],
    ['Return while composing text is the window’s', key('Enter', { plain: false }), PASS],
    ['Escape from outside the window is not the mode’s', key('Escape', { inside: false }), PASS],
    ['an arrow from outside the window is not the mode’s', key('ArrowLeft', { inside: false }), PASS],
  ]
  it.each(rows)('%s', (_, event, expected, frame) => {
    expect(nextKeyed(keyed(frame), event)).toEqual(expected)
  })

  it('treats a step taken and taken back as no step at all', () => {
    expect(nextKeyed(keyed({ ...FROM }), key('Enter'))).toEqual(end('keep'))
  })

  it('names every arrow', () => {
    const steps = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map(k => nextKeyed(keyed(), key(k)))
    expect(steps).toEqual([
      { kind: 'step', dx: -10, dy: 0 },
      { kind: 'step', dx: 10, dy: 0 },
      { kind: 'step', dx: 0, dy: -10 },
      { kind: 'step', dx: 0, dy: 10 },
    ])
  })
})
