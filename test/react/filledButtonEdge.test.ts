import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, oklch, type Rgb } from '../contrast.js'
import { parse } from '../stylesheet.js'

/*
 * A filled button's boundary against what it sits on (#458), at rest, hovered and pressed. Hover and pressed move the
 * fill away from its words (#243), toward black under Desk's white words: in dark that took the fill closer to the
 * ground, and with its edge gone the fill was its only boundary, as low as 1.8:1 on a dark ground. HIG §2 wants 3:1
 * for a control's boundary in both themes and every state. The boundary is the edge when the button has one, else
 * its fill. Worked out from the controls' own rules and the tokens, by WCAG's arithmetic, on each ground Desk puts a
 * button on: the ground, a window's surface, the titlebar, the page with its accent tint, light's recess, and GNOME's
 * dark scopes (its bar, dash and widgets in front), which are dark in either theme.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const looks = parse([{ part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') }])
const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])

const token = (name: string, dark: boolean) =>
  tokens
    .filter(rule => rule.decls.has(name) && (dark ? rule.opened.some(s => s.includes('dark')) : rule.opened.includes(':root') && rule.at.length === 0))
    .at(-1)
    ?.decls.get(name)

/**
 * What a state of an intent ends with, as the cascade picks it: the state's own rule outranks the intent's, and of two
 * the later wins. With `supports`, a browser with relative colour, which also reads the @supports rules.
 */
const declared = (intent: string, state: string, name: string, supports: boolean) => {
  const base = `.desk-button[data-intent="${intent}"]`
  const last = (selector: string) =>
    controls
      .filter(rule => rule.decls.has(name) && rule.opened.includes(selector) && rule.at.every(at => supports && at.startsWith('@supports')))
      .at(-1)
      ?.decls.get(name)
  return (state === 'rest' ? undefined : last(`${base}:${state}:not(:disabled)`)) ?? last(base)
}

type Scope = { ink: Rgb; accent: Rgb; badFill: Rgb; onAccent: Rgb; onBad: Rgb }

/** A colour the rules write, in a scope: a token, #hex, transparent (null), color-mix in srgb, or #243's opposite of the words. */
function resolve(value: string, scope: Scope): Rgb | null {
  value = value.trim()
  if (value === 'transparent') return null
  if (value.startsWith('#')) return hex(value.length === 4 ? `#${[...value.slice(1)].map(c => c + c).join('')}` : value)
  const vars: Record<string, Rgb> = {
    '--desk-ink': scope.ink,
    '--desk-accent-filled': scope.accent,
    '--desk-bad-fill': scope.badFill,
    '--desk-on-accent': scope.onAccent,
    '--desk-on-bad-fill': scope.onBad,
  }
  const plainVar = value.match(/^var\((--[\w-]+)\)$/)
  if (plainVar) return vars[plainVar[1]!] ?? (() => { throw new Error(`no value for ${value}`) })()
  const opposite = value.match(/^oklch\(from var\((--[\w-]+)\) round\(1 - l\) 0 h\)$/)
  if (opposite) return oklch(vars[opposite[1]!]!)[0] > 0.5 ? [0, 0, 0] : [255, 255, 255]
  const mixed = value.match(/^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/)
  if (mixed) return mix(resolve(mixed[1]!, scope)!, resolve(mixed[3]!, scope)!, Number(mixed[2]) / 100)
  throw new Error(`can't read ${value}`)
}

/** --desk-accent-filled (tokens.css): the accent held at OKLCH lightness 0.53, or as it is where relative colour is missing. */
const accentFilled = (accent: string, supports: boolean) => {
  if (!supports) return hex(accent)
  const [l, c, h] = oklch(hex(accent))
  return fromOklch(Math.min(l, 0.53), c, h)
}

/** The grounds a button is on in a theme, and its scope there. */
function grounds(dark: boolean, supports: boolean): { scope: Scope; on: [string, Rgb][] }[] {
  const value = (name: string) => token(name, dark) ?? token(name, false) ?? ''
  const scope: Scope = {
    ink: hex(value('--desk-ink')),
    accent: accentFilled(value('--desk-accent'), supports),
    badFill: hex(value('--desk-bad-fill')),
    onAccent: hex(value('--desk-on-accent')),
    onBad: hex(value('--desk-on-bad-fill')),
  }
  const page = mix(hex(value('--desk-accent')), hex(value('--desk-page')), parseFloat(value('--desk-page-tint')) / 100)
  const on: [string, Rgb][] = [
    ['ground', hex(value('--desk-ground'))],
    ['surface', hex(value('--desk-surface'))],
    ['titlebar', hex(value('--desk-titlebar'))],
    ['page', page],
  ]
  // Light's recess; dark's is see-through, over the surface.
  if (value('--desk-recess').startsWith('#')) on.push(['recess', hex(value('--desk-recess'))])
  // GNOME's dark scopes take the whole dark set (tokens.css), with their own ink and surface (looks.css).
  const gnome = (name: string) => looks.find(rule => rule.opened.includes('[data-look="gnome"] .desk-dock') && rule.decls.has(name))!.decls.get(name)!
  const darkValue = (name: string) => token(name, true) ?? token(name, false) ?? ''
  const shell: Scope = {
    ink: hex(gnome('--desk-ink')),
    accent: accentFilled(darkValue('--desk-accent'), supports),
    badFill: hex(darkValue('--desk-bad-fill')),
    onAccent: hex(darkValue('--desk-on-accent')),
    onBad: hex(darkValue('--desk-on-bad-fill')),
  }
  return [{ scope, on }, { scope: shell, on: [['GNOME shell surface', hex(gnome('--desk-surface'))]] }]
}

describe("a filled button's boundary, at rest, hovered and pressed (#458)", () => {
  for (const dark of [false, true]) {
    for (const supports of [false, true]) {
      it(`is 3:1 or more on every ground in ${dark ? 'dark' : 'light'}${supports ? '' : ', where relative colour is missing'}`, () => {
        for (const { scope, on } of grounds(dark, supports)) {
          for (const intent of ['default', 'destructive']) {
            for (const state of ['rest', 'hover', 'active']) {
              const fill = resolve(declared(intent, state, 'background', supports)!, scope)!
              const edge = resolve(declared(intent, state, 'border-color', supports)!, scope)
              const boundary = edge ?? fill
              for (const [name, ground] of on) {
                expect(contrast(boundary, ground), `${intent} ${state} on ${name}`).toBeGreaterThanOrEqual(3)
              }
            }
          }
        }
      })
    }

    it(`keeps the words at 4.5:1 and moves hover and pressed visibly from rest in ${dark ? 'dark' : 'light'}`, () => {
      for (const { scope } of grounds(dark, true)) {
        for (const intent of ['default', 'destructive']) {
          const words = intent === 'default' ? scope.onAccent : scope.onBad
          const fills = ['rest', 'hover', 'active'].map(state => resolve(declared(intent, state, 'background', true)!, scope)!)
          for (const fill of fills) expect(contrast(words, fill), intent).toBeGreaterThanOrEqual(4.5)
          // #243: further from the words on hover, and further still pressed.
          expect(contrast(words, fills[1]!)).toBeGreaterThan(contrast(words, fills[0]!))
          expect(contrast(words, fills[2]!)).toBeGreaterThan(contrast(words, fills[1]!))
        }
      }
    })
  }
})
