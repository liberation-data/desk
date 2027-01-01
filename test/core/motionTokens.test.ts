import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse, PARTS, SEPARATE, splitTop } from '../stylesheet.js'

/*
 * Desk's motion reads its duration tokens (desk#611), so an app that asks for "feedback" or "appearing" moves as Desk does.
 * HIG §2 Motion names the numbers: 120 ms for small feedback, 180–240 ms for appearing, 300 ms at most for a window.
 */

// Every stylesheet Desk ships, the editor's and references' too (scripts/css.mjs), which ../stylesheet.js's SEPARATE leaves out.
const sources = [...new Set([...PARTS, ...SEPARATE, 'editor', 'references'])].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))
const RULES = parse(sources)

const ms = (value: string) => {
  const [, n, unit] = /^(\d*\.?\d+)(ms|s)$/.exec(value) ?? []
  return Number(n) * (unit === 's' ? 1000 : 1)
}

describe('the duration tokens', () => {
  const root = RULES.find(rule => rule.part === 'tokens' && rule.decls.has('--desk-ease'))
  const token = (name: string) => root?.decls.get(name) ?? ''

  it('sit beside --desk-ease, in milliseconds', () => {
    for (const name of ['--desk-duration-feedback', '--desk-duration-appear', '--desk-duration-screen']) expect(token(name)).toMatch(/^\d+ms$/)
  })

  it('hold the HIG’s values: feedback 120 ms, appearing within 180–240 ms, a window at most 300 ms', () => {
    expect(ms(token('--desk-duration-feedback'))).toBe(120)
    expect(ms(token('--desk-duration-appear'))).toBeGreaterThanOrEqual(180)
    expect(ms(token('--desk-duration-appear'))).toBeLessThanOrEqual(240)
    // The values Desk's own parts used before the tokens, so nothing anyone sees changed (desk#611).
    expect(token('--desk-duration-appear')).toBe('200ms')
    expect(token('--desk-duration-screen')).toBe('300ms')
  })
})

/**
 * Durations written as numbers, each with why it is not a token. Keyed by part, selectors and property. A duration none
 * of the tokens gives stays as it was: changing it would change what people see.
 */
const INLINE: Record<string, string> = {
  // Between feedback and appearing: no token gives them.
  'windows .desk-window transition': '.15s: the key window’s edge and shadow, between feedback and appearing',
  'windows .desk-stage[data-layout="fullscreen"]:has(> .desk-window[data-bare]:not([data-hidden]) > .desk-sheet-scrim:not([data-level="desk"])) animation': '.16s: the fullscreen stage dimming under a sheet, between feedback and appearing',
  'windows .desk-stage[data-layout="fullscreen"]:has(> .desk-window[data-bare]:not([data-hidden]) > .desk-sheet-scrim:not([data-level="desk"]) ~ .desk-sheet-scrim:not([data-level="desk"])) animation': '.16s: between feedback and appearing',
  'overlays .desk-popover animation': '.14s: between feedback and appearing',
  'overlays .desk-action-sheet animation': '.14s: between feedback and appearing',
  'overlays .desk-sheet-scrim, .desk-alert-scrim animation': '.16s: between feedback and appearing',
  'overlays .desk-alert animation': '.16s: between feedback and appearing',
  'search .desk-search-scrim animation': '.14s: between feedback and appearing',
  'search .desk-search animation': '.16s: between feedback and appearing',
  'conversation .desk-inputbar-scrim animation': '.14s: between feedback and appearing',
  'conversation .desk-inputbar[data-mode="summoned"] animation': '.16s: between feedback and appearing',
  'controls .desk-toggle transition': '.16s: between feedback and appearing',
  'controls .desk-toggle-knob transition': '.16s: between feedback and appearing',
  // Appearing, at a value in the HIG's range that isn't the token's.
  'dock .desk-dock-item transition': '.18s: the dock magnifying, 180 ms where the appearing token is 200 ms',
  'dock .desk-stack animation': '.18s: a stack fanning out, 180 ms where the appearing token is 200 ms',
  'windows .desk-assist-sign animation': '180ms: the assistant’s sign, 180 ms where the appearing token is 200 ms',
  'windows .desk-assist-frame animation': '180ms: the assistant’s frame, 180 ms where the appearing token is 200 ms',
  'overlays .desk-sheet animation': '.22s: a sheet, 220 ms where the appearing token is 200 ms',
  'controls .desk-segment-thumb transition': '.22s: the chosen segment sliding, 220 ms where the appearing token is 200 ms',
  'controls .desk-tab-indicator transition': '.22s: the tab indicator sliding, 220 ms where the appearing token is 200 ms',
  'setup .desk-wizard-dot transition': '.25s: a wizard step’s dot, longer than appearing, not a window',
  // A step of the setup wizard, past the HIG's 300 ms for a window.
  'setup .desk-wizard-content animation': '.32s: a wizard step coming in, past the screen token’s 300 ms',
  // Progress catching up to its value: paced by the work, not a kind of motion, and the fills differ (.3s, .4s).
  'setup .desk-tour-progress i transition': '.3s: progress catching up to its value, not a window',
  'windows .desk-window-progress-fill transition': '.3s: progress catching up to its value, not a window',
  'controls .desk-progress i transition': '.4s: progress catching up to its value',
  // Loops and timers: a rhythm or a wait, not a change of place or state.
  'setup [data-desk-tour-pointed] animation': '1.6s, twice: the tour’s pulse on what it points at, a rhythm',
  'controls .desk-spinner-ring animation': '.8s: a spinner’s turn, a rhythm',
  'controls .desk-task[data-state="working"] .desk-task-mark animation': '900ms: a working task’s mark turning, a rhythm',
  'controls .desk-spinner-ring reduced animation': '1.8s: the spinner’s slow pulse under reduced motion (HIG §2 Motion)',
  'controls [data-desk-assisted] animation': '1200ms: how long the assistant’s highlight shows, in step with ASSIST_HIGHLIGHT_MS (src/core/assist.ts)',
  'controls [data-desk-assisted] reduced animation': '1200ms: the same highlight, still, under reduced motion, in step with ASSIST_HIGHLIGHT_MS',
  'conversation .desk-message[data-state="sending"] .desk-bubble animation': '3s: how long a message sends before it is dimmed, a wait',
  'conversation .desk-typing-dots i animation': '1.2s: the typing dots, a rhythm',
  'conversation .desk-typing-dots i:nth-child(2) animation-delay': '.15s: the second typing dot, an offset within the 1.2s rhythm',
  'conversation .desk-typing-dots i:nth-child(3) animation-delay': '.3s: the third typing dot, an offset within the 1.2s rhythm',
  'windows [data-desk-pull="held"], [data-desk-pull="closing"] transition': '200ms: the pull closing, in step with CLOSE_MS (src/react/pull.tsx), a timer that drops the transition at rest; a token set longer would cut it short',
  // Under reduced motion: the HIG's fades of 120 ms or less. A cap, so it must not follow a feedback token set longer.
  'windows .desk-pull-mark[data-desk-pull="closing"] > .desk-spinner reduced transition': '120ms: a reduced-motion fade, held at the HIG’s cap',
  'windows .desk-assist-frame, .desk-assist-sign reduced animation': '120ms: a reduced-motion fade, held at the HIG’s cap',
  'windows .desk-control-glyph reduced transition-duration': 'min(feedback, 120ms): a fade kept under reduced motion, held at the HIG’s cap whatever an app sets the token to',
  'windows button.desk-widget reduced transition-duration': 'min(feedback, 120ms): a fade kept under reduced motion, held at the HIG’s cap whatever an app sets the token to',
  'controls .desk-tab reduced transition-duration': 'min(feedback, 120ms): a fade kept under reduced motion, held at the HIG’s cap whatever an app sets the token to',
  'controls .desk-tab-bar-item reduced transition-duration': 'min(feedback, 120ms): a fade kept under reduced motion, held at the HIG’s cap whatever an app sets the token to',
  'controls .desk-list-row reduced transition-duration': 'min(feedback, 120ms): a fade kept under reduced motion, held at the HIG’s cap whatever an app sets the token to',
  'overlays .desk-sheet[data-placement="bottom"] reduced animation-duration': 'min(feedback, 120ms): a bottom sheet’s fade in place of its rise under reduced motion, held at the HIG’s cap whatever an app sets the token to (desk#612)',
}

describe('the durations of Desk’s own motion', () => {
  const inline = RULES.flatMap(rule => {
    if (rule.at.some(at => at.startsWith('@keyframes'))) return []
    const reduced = rule.at.some(at => at.includes('prefers-reduced-motion: reduce')) ? ' reduced' : ''
    return [...rule.decls]
      .filter(([property]) => /^(transition|animation)(-duration|-delay)?$/.test(property))
      .filter(([, value]) => /(^|[\s,(])\d*\.?\d+m?s\b/.test(value.replace(/var\([^)]*\)/g, '')))
      .map(([property]) => `${rule.part} ${rule.selectors.join(', ')}${reduced} ${property}`)
  })

  it('read a --desk-duration-* token, or are listed with why not', () => {
    expect(inline.filter(key => !(key in INLINE))).toEqual([])
  })

  it('list nothing that is no longer written as a number', () => {
    expect(Object.keys(INLINE).filter(key => !inline.includes(key))).toEqual([])
  })

  // A token's value is a time, so in a shorthand it is the first time of its item, the duration, never the delay.
  // Reduced motion's cap on a fade (below) reads the token too, and is not itself motion.
  const CAP = 'min(var(--desk-duration-feedback), 120ms)'
  const tokened = RULES.filter(rule => !rule.at.some(at => at.startsWith('@keyframes')))
    .flatMap(rule => [...rule.decls].filter(([, value]) => value.includes('var(--desk-duration-') && value !== CAP).map(([property, value]) => ({ rule, property, value })))

  it('read the tokens in the duration’s place', () => {
    expect(tokened.length).toBeGreaterThan(0)
    const misplaced = tokened.flatMap(({ rule, property, value }) => splitTop(value)
      .filter(item => item.includes('var(--desk-duration-') && !/^(?:[a-z-]+ )?var\(--desk-duration-(feedback|appear|screen)\)( var\(--desk-ease\))?( [a-z-]+)?$/.test(item))
      .map(item => `${rule.selectors.join(', ')} ${property}: ${item}`))
    expect(misplaced).toEqual([])
  })

  // An app may set a token longer. Under reduced motion only fades of 120 ms or less stay (HIG §2 Motion), so each
  // rule that reads a token is stopped there, or held at 120 ms at most: by a later rule in the same part, as an equal
  // selector earlier loses to it, and an app may import only the parts it draws (README).
  it('stop, or hold to the HIG’s 120 ms, under reduced motion whatever an app sets the tokens to', () => {
    const reduced = RULES.filter(rule => rule.at.some(at => at.includes('prefers-reduced-motion: reduce')))
    const held = (moving: (typeof RULES)[number], selector: string, property: string) => reduced.some(rule =>
      rule.part === moving.part && rule.order > moving.order && rule.selectors.includes(selector) && (
        rule.decls.get(property) === 'none' || rule.decls.get(`${property}-duration`) === CAP))
    const loose = tokened.flatMap(({ rule, property }) => rule.selectors.filter(selector => !held(rule, selector, property)).map(selector => `${rule.part} ${selector} ${property}`))
    expect(loose).toEqual([])
  })

  // Pull to refresh's content drops its transition at rest, on a timer (CLOSE_MS): a token an app set longer would cut
  // the move short. So the two are numbers, the same one.
  it('keep the pull’s closing move, which a timer ends, in step with CLOSE_MS', () => {
    const close = /const CLOSE_MS = (\d+)/.exec(readFileSync('src/react/pull.tsx', 'utf8'))?.[1]
    const rule = RULES.find(rule => rule.part === 'windows' && rule.at.length === 0 && rule.selectors.includes('[data-desk-pull="closing"]'))
    const items = splitTop(rule?.decls.get('transition') ?? '')
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) expect(item.split(' ')[1]).toBe(`${close}ms`)
  })
})
