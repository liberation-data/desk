import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, mixOklab, oklch, type Rgb } from '../contrast.js'
import { parse, splitTop } from '../stylesheet.js'

/*
 * The tinted button (#610), a phone's secondary action: the accent's words on a pale fill of the accent, drawn from the
 * accent and the surface by the controls' own rules. Measured here from those rules and the tokens, by WCAG's arithmetic,
 * in every scope a button is drawn in: light and dark at the root (the Mac and Windows looks, and GNOME's windows, which
 * share them), and GNOME's shell (its bar, dash and widgets in front), dark in either theme with its own ink and surface.
 * For Desk's own accent and the strongest and weakest besides: bright yellows, greens and cyans, deep blues and violets.
 *
 * - The words are 4.5:1 or more on the fill, at rest, hovered and pressed.
 * - Its boundary is 3:1 or more on every ground it stands on: the fill is pale, under 3:1, so it carries an edge.
 * - The focus ring, 2px out on the ground, is 3:1 or more there.
 *
 * Both with relative colour and without it, where the ring is the accent with the white alone, uncapped (tokens.css).
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const looks = parse([{ part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') }])
const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])

const TINTED = '.desk-button[data-intent="tinted"]'
const ACCENTS = [
  '#5b57f5', '#2f7ff0', '#0a84ff', '#007aff', '#34c47a', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#84cc16', '#f0b429', '#ffcc00',
  '#ef6b63', '#e11d48', '#8b5cf6', '#ec4899', '#ffd60a', '#a3e635', '#22d3ee', '#7c3aed', '#3730a3', '#0000ff', '#3b00ff',
  // The edges of the accent space: white and the palest yellows, which the ring caps in light, and the sRGB primaries,
  // whose capped lightness falls outside sRGB (lime's edge in light is the least, about 3.1:1).
  '#ffffff', '#ffffee', '#fff9c4', '#ff0000', '#00ff00', '#00ffff', '#ff00ff',
]
/* Near-black, a monochrome brand's: on dark the focus ring itself is under 3:1 for these (tokens.css), so the words and edge
   lift it. */
const NEAR_BLACK = ['#000000', '#111111', '#18181b', '#0f172a']

type Tokens = Map<string, string>
const root = tokens.find(rule => rule.opened.join() === ':root' && rule.at.length === 0)!
const darkSet = tokens.find(rule => rule.at.length === 0 && rule.opened.includes(':root[data-theme="dark"]'))!
const shell = looks.find(rule => rule.at.length === 0 && rule.opened.includes('[data-look="gnome"] .desk-dock') && rule.decls.has('--desk-surface'))!
const merge = (...maps: Tokens[]) => maps.reduce((all, map) => new Map([...all, ...map]), new Map() as Tokens)
const value = (t: Tokens, name: string): string => { const v = t.get(name) ?? ''; const to = /^var\((--[\w-]+)\)$/.exec(v)?.[1]; return to ? value(t, to) : v }

/** The scopes, with the grounds a button stands on in each. Dark's band and recess are see-through: the surface shows. */
const SCOPES = [
  { name: 'light', t: merge(root.decls), grounds: ['--desk-ground', '--desk-surface', '--desk-titlebar', '--desk-recess', 'page'] },
  { name: 'dark', t: merge(root.decls, darkSet.decls), grounds: ['--desk-ground', '--desk-surface', '--desk-titlebar', 'page'] },
  { name: 'GNOME shell', t: merge(root.decls, darkSet.decls, shell.decls), grounds: ['--desk-surface'] },
]
const ground = (t: Tokens, name: string, accent: Rgb) =>
  name === 'page' ? mix(accent, hex(value(t, '--desk-page')), parseFloat(value(t, '--desk-page-tint')) / 100) : hex(value(t, name))

/** The focus ring (tokens.css): the accent held at the link's OKLCH lightness cap, with the scope's white mixed in; without relative colour, not held. */
const ring = (t: Tokens, accent: string, supports = true): Rgb => {
  const [l, c, h] = oklch(hex(accent))
  const cap = supports ? Number(value(t, '--desk-link-cap')) : 1
  return mixOklab(fromOklch(Math.min(l, cap), c, h), hex('#ffffff'), 1 - parseFloat(value(t, '--desk-link-white')) / 100)
}

/** A colour the rules write, in a scope, for an accent: a token, or a color-mix in srgb of two (nested ones too). */
function resolve(text: string, t: Tokens, accent: string, supports = true): Rgb | null {
  text = text.trim()
  if (text === 'transparent') return null
  const named: Record<string, () => Rgb> = {
    '--desk-accent': () => hex(accent),
    '--desk-focus-ring': () => ring(t, accent, supports),
    '--desk-surface': () => hex(value(t, '--desk-surface')),
    '--desk-ink': () => hex(value(t, '--desk-ink')),
  }
  // The ring with its lightness held up off a dark ground: the scope's mark floor and a step.
  if (text === 'oklch(from var(--desk-focus-ring) max(l, calc(var(--desk-mark-floor) + .08)) c h)') {
    const [l, c, h] = oklch(ring(t, accent, supports))
    return fromOklch(Math.max(l, Number(value(t, '--desk-mark-floor')) + 0.08), c, h)
  }
  const token = /^var\((--[\w-]+)\)$/.exec(text)?.[1]
  if (token) return named[token]?.() ?? (() => { throw new Error(`no value for ${text}`) })()
  // An app's input Desk never sets (--desk-control-edge): its fallback.
  const input = /^var\((--[\w-]+), ([\s\S]+)\)$/.exec(text)
  if (input) return named[input[1]!]?.() ?? resolve(input[2]!, t, accent, supports)
  const mixed = /^color-mix\(in srgb, ([\s\S]+)\)$/.exec(text)
  if (mixed) {
    const [a, b] = splitTop(mixed[1]!).map(arg => { const m = /^([\s\S]+?)(?: (\d+)%)?$/.exec(arg)!; return { colour: m[1]!, share: m[2] ? Number(m[2]) / 100 : undefined } })
    const share = a!.share ?? (b!.share === undefined ? 0.5 : 1 - b!.share)
    return mix(resolve(a!.colour, t, accent, supports)!, resolve(b!.colour, t, accent, supports)!, share)
  }
  throw new Error(`can't read ${text}`)
}

/** The last rule for exactly this selector that declares `name`; with `supports`, the @supports rules read too. */
const last = (selector: string, name: string, supports: boolean) =>
  controls.filter(rule => rule.at.every(at => supports && at.startsWith('@supports')) && rule.opened.includes(selector) && rule.decls.has(name)).at(-1)?.decls.get(name)

/** What the tinted button itself declares for a state: the state's own rule, else the intent's. */
const declared = (state: string, name: string, supports = true) =>
  (state === 'rest' ? undefined : last(`${TINTED}:${state}:not(:disabled)`, name, supports)) ?? last(TINTED, name, supports)

/** What a state ends with, as the cascade picks it by specificity: the tinted state, the plain button's state, the
    tinted button's, the plain button's. So where it declares no words or edge (without relative colour), the plain
    button's own rules, hover's deeper edge included, are what is measured. */
const computed = (state: string, name: string, supports = true) =>
  (state === 'rest' ? undefined : last(`${TINTED}:${state}:not(:disabled)`, name, supports) ?? last(`.desk-button:${state}:not(:disabled)`, name, supports))
  ?? last(TINTED, name, supports) ?? last('.desk-button', name, supports)

const STATES = ['rest', 'hover', 'active']
const rows = [true, false].flatMap(supports => SCOPES.flatMap(({ name, t, grounds }) => [...ACCENTS, ...NEAR_BLACK].flatMap(accent => STATES.map(state => {
  const fill = resolve(computed(state, 'background', supports)!, t, accent, supports)
  const words = resolve(computed(state, 'color', supports)!, t, accent, supports)!
  const edge = resolve(computed(state, 'border-color', supports) ?? /^\S+ \S+ (.+)$/.exec(computed(state, 'border', supports)!)![1]!, t, accent, supports)
  const under = grounds.map(g => ground(t, g, hex(accent)))
  return {
    accent,
    at: `${name}, ${accent}, ${state}${supports ? '' : ', without relative colour'}`,
    words: fill ? contrast(words, fill) : 0,
    boundary: Math.min(...under.map(g => contrast(edge ?? fill ?? g, g))),
    ring: Math.min(...under.map(g => contrast(ring(t, accent, supports), g))),
    fillAlone: fill ? Math.min(...under.map(g => contrast(fill, g))) : 1,
    supports,
  }
}))))

describe('the tinted button (#610)', () => {
  it('is an intent of its own, filled from the accent and the surface, with no literal colour', () => {
    for (const name of ['background', 'color', 'border-color']) {
      expect(declared('rest', name), name).toBeDefined()
      expect(declared('rest', name), name).not.toMatch(/#|rgb\(|oklch\(\d/)
    }
    expect(declared('rest', 'background')).toContain('var(--desk-accent)')
    expect(declared('rest', 'background')).toContain('var(--desk-surface)')
    // Without relative colour it keeps the plain button's words and edge: the bare accent is too light for either.
    expect([declared('rest', 'color', false), declared('rest', 'border-color', false)]).toEqual([undefined, undefined])
  })

  it('keeps its words 4.5:1 or more on its fill, at rest, hovered and pressed, in every scope and for any accent', () => {
    expect(rows.length).toBe(2 * SCOPES.length * (ACCENTS.length + NEAR_BLACK.length) * STATES.length)
    expect(rows.filter(row => row.words < 4.5).map(row => `${row.at}: ${row.words.toFixed(2)}`)).toEqual([])
  })

  it('draws an edge 3:1 or more on every ground, as its pale fill alone is not', () => {
    // The fill is pale: alone it is no boundary, which is why it has an edge.
    expect(rows.every(row => row.fillAlone < 3)).toBe(true)
    expect(rows.filter(row => row.boundary < 3).map(row => `${row.at}: ${row.boundary.toFixed(2)}`)).toEqual([])
  })

  it('keeps the focus ring 3:1 or more on every ground it is drawn on', () => {
    // Without relative colour the ring is the bare accent, a bright one under 3:1 on light: tokens.css's fallback, not this button's.
    // A near-black accent's ring on dark is under 3:1 too, on every control: tokens.css's, not this button's.
    expect(rows.filter(row => row.supports && !NEAR_BLACK.includes(row.accent) && row.ring < 3).map(row => `${row.at}: ${row.ring.toFixed(2)}`)).toEqual([])
  })

  it('deepens its tint on hover and more pressed, and keeps its edge as at rest', () => {
    const t = SCOPES[0]!.t
    const surface = hex(value(t, '--desk-surface'))
    const away = (state: string) => contrast(resolve(declared(state, 'background')!, t, '#5b57f5')!, surface)
    expect(away('hover')).toBeGreaterThan(away('rest'))
    expect(away('active')).toBeGreaterThan(away('hover'))
    for (const state of ['hover', 'active']) expect(declared(state, 'border-color'), state).toBe(declared('rest', 'border-color'))
  })

  it('is flat and secondary: no raised shadow, not the default\'s weight', () => {
    expect(computed('rest', 'box-shadow')).toBe('none')
    expect(declared('rest', 'font-weight')).toBeUndefined()
    expect(computed('rest', 'font-weight')).toBe('500')
  })

  it('keeps its own edge when disabled, dimmed as every button is', () => {
    const disabled = controls.filter(rule => rule.opened.includes('.desk-button:disabled') && rule.decls.has('border-color')).at(-1)!
    const tinted = controls.find(rule => rule.opened.includes(TINTED) && rule.decls.has('border-color'))!
    expect(tinted.order).toBeGreaterThan(disabled.order)
  })

  it('is drawn as a normal button under forced colours: the palette takes its fill and words, and keeps its edge', () => {
    const all = controls.filter(rule => rule.opened.some(selector => selector.includes('data-intent="tinted"')))
    for (const rule of all) expect(rule.decls.get('forced-color-adjust'), rule.opened.join()).toBeUndefined()
    expect(declared('rest', 'border-color')).not.toBe('transparent')
  })
})

describe('the tinted button\'s states (#610)', () => {
  /** OKLab distance, the perceptual step between two colours. */
  const lab = (rgb: Rgb) => { const [L, C, H] = oklch(rgb); return [L, C * Math.cos(H), C * Math.sin(H)] }
  const step = (a: Rgb, b: Rgb) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!))
  const edgeOf = (text: string) => /^\S+ \S+ (.+)$/.exec(text)?.[1] ?? text
  /** A state as drawn: pressed is hovered too, so it takes hover's rules beneath its own. */
  const drawn = (selector: string, state: string, name: string, supports: boolean) =>
    (state === 'active' ? last(`${selector}:active:not(:disabled)`, name, supports) : undefined)
    ?? (state !== 'rest' ? last(`${selector}:hover:not(:disabled)`, name, supports) : undefined)
    ?? last(selector, name, supports)
  /** A state's fill and edge: the tinted button's own rules where it has them, else the plain button's. */
  const paint = (intent: string, state: string, t: Tokens, accent: string, supports: boolean) => {
    const own = (name: string) => (intent === 'tinted' ? drawn(TINTED, state, name, supports) : undefined) ?? drawn('.desk-button', state, name, supports)
    return {
      fill: resolve(own('background')!, t, accent, supports)!,
      edge: resolve(own('border-color') ?? edgeOf(own('border')!), t, accent, supports)!,
    }
  }
  /** The visible change from one state to the next: the larger of the fill's step and the edge's. */
  const change = (intent: string, from: string, to: string, t: Tokens, accent: string, supports: boolean) => {
    const [a, b] = [paint(intent, from, t, accent, supports), paint(intent, to, t, accent, supports)]
    return Math.max(step(a.fill, b.fill), step(a.edge, b.edge))
  }
  const MOVES = [['rest', 'hover'], ['hover', 'active']] as const

  /* A step of 0.02 in OKLab is about twice the least change an eye tells apart, side by side: small, but seen. The plain
     button's own states step 0.054 or more in every scope, so the bar is well inside what Desk already draws. */
  const SEEN = 0.02

  it('the plain button\'s own states step more than that, in every scope', () => {
    for (const { t } of SCOPES) for (const [from, to] of MOVES) expect(change('normal', from, to, t, '#5b57f5', true)).toBeGreaterThan(SEEN)
  })

  it('shows hover and pressed as a visible step each, for every accent, in every scope', () => {
    const faint = [true, false].flatMap(supports => SCOPES.flatMap(({ name, t }) => [...ACCENTS, ...NEAR_BLACK].flatMap(accent =>
      MOVES.map(([from, to]) => ({ at: `${name}, ${accent}, ${from} to ${to}${supports ? '' : ', without relative colour'}`, by: change('tinted', from, to, t, accent, supports) })))))
    expect(faint.filter(move => move.by < SEEN).map(move => `${move.at}: ${move.by.toFixed(4)}`)).toEqual([])
  })
})
