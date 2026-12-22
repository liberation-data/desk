import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, oklch, type Rgb } from '../contrast.js'
import { parse, splitTop, type Rule } from '../stylesheet.js'

/*
 * Light in layers (desk#391): white content (the surface) on a tinted recessed ground (--desk-recess: sidebars, the
 * space behind cards), with a header band (--desk-band: title bars, toolbars, a pane's title) between the two. Secondary
 * text is dark enough to read on every one of them, and white words sit on an accent fill deep enough to carry them.
 * Dark keeps its own look: there the band and the recess show what is under them.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const parts = parse(['controls', 'conversation', 'menus', 'search', 'windows'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))

const raw = (name: string) =>
  tokens.filter(rule => rule.decls.has(name) && rule.selectors.includes(':root') && rule.at.length === 0).at(-1)?.decls.get(name) ?? ''
/** A light token, a plain var() of another followed. */
const light = (name: string): string => { const value = raw(name); const to = /^var\((--[\w-]+)\)$/.exec(value)?.[1]; return to ? light(to) : value }
const darkRules = tokens.filter(rule => rule.decls.has('--desk-titlebar') && (rule.selectors.some(s => s.includes('dark')) || rule.at.some(at => at.includes('dark'))))
const all = parse(readdirSync('src/css', { recursive: true }).filter(file => file.endsWith('.css')).map(file => ({ part: file.slice(0, -4), css: readFileSync(`src/css/${file}`, 'utf8') })))
const decl = (selector: string, name: string) => parts.filter(rule => rule.selectors.includes(selector)).map(rule => rule.decls.get(name)).find(Boolean)

describe('the light layers (desk#391)', () => {
  const surface = hex(light('--desk-surface'))
  const band = hex(light('--desk-band'))
  const recess = hex(light('--desk-recess'))
  const accent = hex(light('--desk-accent'))
  const muted = hex(light('--desk-muted'))
  const ink = hex(light('--desk-ink'))

  it('steps down from the white surface to the band to the recess', () => {
    expect(contrast(surface, band)).toBeGreaterThan(1.1)
    expect(contrast(surface, recess)).toBeGreaterThan(contrast(surface, band))
    expect(contrast(band, recess)).toBeGreaterThan(1.05)
  })

  it('draws the band in the title bar\'s colour, so a window and its toolbar read as one header, a named theme\'s too', () => {
    expect(raw('--desk-band')).toBe('var(--desk-titlebar)')
    expect(light('--desk-band')).toBe('#edf0f4')
  })

  it('keeps muted text at 4.5:1 or more on every light layer, and on a selected or hovered row over the recess', () => {
    const grounds = {
      surface,
      band,
      recess,
      ground: hex(light('--desk-ground')),
      'selected on the surface': mix(accent, surface, 0.18),
      'selected on the recess': mix(accent, recess, 0.18),
      'hovered on the recess': mix(ink, recess, 0.07),
    }
    for (const [name, ground] of Object.entries(grounds)) expect(contrast(muted, ground), name).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the focus ring and a control edge 3:1 or more on the band and the recess', () => {
    const edge = mix(ink, surface, 0.55)
    const [l, c, h] = oklch(accent)
    for (const ground of [band, recess]) {
      expect(contrast(fromOklch(Math.min(l, Number(light('--desk-link-cap'))), c, h), ground)).toBeGreaterThanOrEqual(3)
      expect(contrast(edge, ground)).toBeGreaterThanOrEqual(3)
    }
  })

  it('leaves dark as it was: the band and the recess are see-through, and nothing is lifted by a shadow', () => {
    expect(darkRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of darkRules) {
      expect(rule.decls.get('--desk-band')).toBe('transparent')
      expect(rule.decls.get('--desk-recess')).toBe('transparent')
      expect(rule.decls.get('--desk-shadow-raised')).toBe('none')
    }
  })

  it('puts the sidebar on the recess, toolbars and pane titles on the band, and a recessed pane body on the recess', () => {
    expect(decl('.desk-sidebar', 'background')).toBe('var(--desk-recess)')
    expect(decl('.desk-toolbar', 'background')).toBe('var(--desk-band)')
    expect(decl('.desk-pane-title', 'background')).toBe('var(--desk-band)')
    expect(decl('.desk-pane-body[data-recessed]', 'background')).toBe('var(--desk-recess)')
    expect(decl('.desk-recessed', 'background')).toBe('var(--desk-recess)')
  })

  it('lifts a plain button with the raised shadow, and not a quiet or pressed one', () => {
    expect(decl('.desk-button', 'box-shadow')).toBe('var(--desk-shadow-raised)')
    expect(decl('.desk-button[data-intent="quiet"]', 'box-shadow')).toBe('none')
    expect(decl('.desk-button:active:not(:disabled)', 'box-shadow')).toBe('none')
  })
})

/** The accents people pick: Desk's own, bright blues, greens, yellows, reds, purples and pinks. */
const ACCENTS = ['#5b57f5', '#2f7ff0', '#0a84ff', '#007aff', '#34c47a', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#84cc16', '#f0b429', '#ffcc00', '#ef6b63', '#e11d48', '#8b5cf6', '#ec4899']

describe('the accent fill under white words (desk#391)', () => {
  const FILLED = 'var(--desk-accent-filled)'
  const sites = [
    ['.desk-button[data-intent="default"]', '.desk-button'],
    ['.desk-popup-option[data-active]', '.desk-popup-option'],
    ['.desk-icon-badge', '.desk-icon-badge'],
    ['.desk-icon-cell[aria-selected="true"] .desk-icon-label', '.desk-icon-label'],
    ['.desk-message[data-mine] .desk-bubble', '.desk-bubble'],
    ['.desk-menu-item[data-active]', '.desk-menu-item'],
    ['.desk-search-row[data-active]', '.desk-search-row'],
  ] as const

  it('fills every part that puts white words on the accent, and resolves the fill on that part', () => {
    const defined = tokens.filter(rule => rule.decls.has('--desk-accent-filled')).map(rule => rule.selectors.join(','))
    expect(defined).toHaveLength(2)
    for (const [selector, part] of sites) {
      expect(decl(selector, 'background'), selector).toBe(FILLED)
      for (const where of defined) expect(where, part).toContain(part)
    }
  })

  it('gives an app\'s own part the same fill through .desk-accent-filled, resolved there, so an accent set on an ancestor reaches it', () => {
    const defining = tokens.filter(rule => rule.decls.has('--desk-accent-filled'))
    expect(defining).toHaveLength(2)
    // Declared on the class itself, not only on :root: a value worked out at the root alone would keep the root's accent.
    for (const rule of defining) expect(splitTop(rule.selectors.join(',').slice(4, -1)), rule.at.join(' ')).toContain('.desk-accent-filled')
    // The fill reads --desk-accent where the class is, which an app sets on any ancestor or on the part itself.
    expect(defining.every(rule => rule.decls.get('--desk-accent-filled')!.includes('var(--desk-accent)'))).toBe(true)
  })

  it('takes an app\'s --desk-accent-fill first, else the accent with its lightness held at 0.53, else the accent', () => {
    const values = tokens.filter(rule => rule.decls.has('--desk-accent-filled')).map(rule => rule.decls.get('--desk-accent-filled'))
    expect(values).toEqual([
      'var(--desk-accent-fill, var(--desk-accent))',
      'var(--desk-accent-fill, oklch(from var(--desk-accent) min(l, 0.53) c h))',
    ])
    expect(tokens.filter(rule => rule.decls.has('--desk-accent-fill'))).toEqual([])
  })

  it('carries white words at 4.5:1 or more on the accents people pick, bright blues, greens and yellows included', () => {
    const white = hex('#ffffff')
    for (const accent of ACCENTS) {
      const [l, c, h] = oklch(hex(accent))
      expect(contrast(white, fromOklch(Math.min(l, 0.53), c, h)), accent).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps a default button\'s hover and pressed fills a step apart from its rest, and from each other, on the capped fill', () => {
    const [l, c, h] = oklch(hex(light('--desk-accent')))
    const rest = fromOklch(Math.min(l, 0.53), c, h)
    const black = hex('#000000')
    const hover = mix(black, rest, 0.12)
    const pressed = mix(black, rest, 0.2)
    expect(contrast(rest, hover)).toBeGreaterThan(1.2)
    expect(contrast(hover, pressed)).toBeGreaterThan(1.1)
  })

  it('leaves a deep accent as it is', () => {
    const [l] = oklch(hex('#3730a3'))
    expect(l).toBeLessThan(0.53)
  })
})

describe('the accent as words: links and the accent drawn as text (desk#391)', () => {
  const surface = hex(light('--desk-surface'))
  const band = hex(light('--desk-band'))
  const recess = hex(light('--desk-recess'))
  const defining = tokens.filter(rule => rule.decls.has('--desk-focus-ring'))
  const values = defining.map(rule => rule.decls.get('--desk-focus-ring')!)
  /** The OKLCH lightness light's link is held at, read from the stylesheet itself. */
  const cap = Number(raw('--desk-link-cap'))
  const link = (accent: string) => {
    const [l, c, h] = oklch(hex(accent))
    return fromOklch(Math.min(l, cap), c, h)
  }
  /** Where Desk paints the accent as words or a mark, each resolving --desk-link on itself. */
  const PARTS = ['.desk-editor-text a', '.desk-about-links a', '.desk-about-fact-note a', '.desk-window-back', '.desk-action-sheet-item', '.desk-sidebar-item[data-current] .desk-sidebar-icon']
  /** The element each of them paints, where the link is worked out. */
  const SUBJECTS = ['.desk-editor-text a', '.desk-about-links a', '.desk-about-fact-note a', '.desk-window-back', '.desk-action-sheet-item', '.desk-sidebar-icon']

  it('takes an app\'s --desk-link-ink first, else the ring: the accent held at the scope\'s cap with its white, else the accent with its white', () => {
    expect(values).toEqual([
      'color-mix(in oklab, var(--desk-accent), white var(--desk-link-white))',
      'color-mix(in oklab, oklch(from var(--desk-accent) min(l, var(--desk-link-cap)) c h), white var(--desk-link-white))',
    ])
    // Declared once, beside the plain ring, and resolved there against whichever ring the element has.
    expect(tokens.filter(rule => rule.decls.has('--desk-link')).map(rule => [rule.decls.get('--desk-link'), rule.decls.get('--desk-focus-ring')])).toEqual([['var(--desk-link-ink, var(--desk-focus-ring))', values[0]]])
    expect(defining[1]!.at.join(' ')).toMatch(/^@supports/)
    expect(defining[0]!.at).toEqual([])
    expect([raw('--desk-link-cap'), raw('--desk-link-white')]).toEqual(['.48', '0%'])
  })

  it('works the link out on the root, for an app\'s own var(--desk-link), and again on .desk-link and each of Desk\'s parts, so an accent set below the root reaches it', () => {
    expect(defining).toHaveLength(2)
    for (const rule of defining) {
      const where = rule.selectors.join(',')
      expect(where).toMatch(/^:is\(:root, /)
      for (const subject of [...SUBJECTS, '.desk-link']) expect(splitTop(where.slice(4, -1)), subject).toContain(subject)
    }
    // Nothing else sets it: a theme or a look that did would be worked out where it is, and keep that accent.
    expect(all.filter(rule => rule.part !== 'tokens' && rule.decls.has('--desk-link'))).toEqual([])
  })

  it('paints every part that draws the accent as words with --desk-link, never the accent itself', () => {
    for (const part of PARTS) expect(all.find(rule => rule.selectors.includes(part) && rule.decls.has('color'))?.decls.get('color'), part).toBe('var(--desk-link)')
    // The one accent left as a colour: the setup wizard's large glyph on the surface, a mark, not words.
    expect(all.filter(rule => rule.decls.get('color') === 'var(--desk-accent)').flatMap(rule => rule.selectors)).toEqual(['.desk-wizard-glyph'])
    // Every part Desk paints with --desk-link is one of these, and so one the link is worked out on.
    expect(all.filter(rule => rule.decls.get('color') === 'var(--desk-link)').flatMap(rule => rule.selectors).sort()).toEqual([...PARTS].sort())
  })

  it('holds links 4.5:1 or more on the white surface, the band and the recess, for the accents people pick', () => {
    const grounds = { surface, band, recess, ground: hex(light('--desk-ground')), page: hex(light('--desk-page')) }
    for (const accent of ACCENTS) {
      for (const [name, ground] of Object.entries(grounds)) expect(contrast(link(accent), ground), `${accent} on the ${name}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('holds a title bar\'s way back 4.5:1 on its hover tint, and a sidebar\'s current icon 3:1 on the selected tint over the recess', () => {
    for (const accent of ACCENTS) {
      expect(contrast(link(accent), mix(hex(accent), band, 0.12)), `${accent} back`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(link(accent), mix(hex(accent), recess, 0.18)), `${accent} icon`).toBeGreaterThanOrEqual(3)
    }
  })

  it('leaves a deep accent as it is', () => {
    expect(oklch(hex('#3730a3'))[0]).toBeLessThan(cap)
  })

  it('reproduces dark\'s link from its inputs: no cap and 45% white is the accent mixed 55% with white', () => {
    const dark = tokens.filter(rule => rule.decls.has('--desk-link-cap') && rule !== tokens.find(r => r.selectors.join() === ':root' && r.at.length === 0))
    expect(dark.length).toBe(2)
    for (const rule of dark) expect([rule.decls.get('--desk-link-cap'), rule.decls.get('--desk-link-white')]).toEqual(['1', '45%'])
    for (const accent of ACCENTS) {
      const [l, c, h] = oklch(hex(accent))
      const now = mixOklab(fromOklch(Math.min(l, 1), c, h), hex('#ffffff'), 0.55)
      const before = mixOklab(hex(accent), hex('#ffffff'), 0.55)
      for (let i = 0; i < 3; i++) expect(Math.abs(now[i]! - before[i]!), accent).toBeLessThan(0.01)
    }
  })

  it('lets a forced palette draw links in its own colours: no link part leaves the palette', () => {
    const left = all.filter(rule => rule.decls.get('forced-color-adjust') === 'none' && rule.selectors.some(s => PARTS.includes(s) || SUBJECTS.includes(s) || s === '.desk-link'))
    expect(left.flatMap(rule => rule.selectors)).toEqual([])
  })
})

describe('a segment\'s thumb from the scheme\'s inputs (desk#391)', () => {
  const thumb = parts.filter(rule => rule.selectors.includes('.desk-segment-thumb') && rule.decls.has('background'))
  const inputs = (rule: Rule) => ['--desk-thumb-white', '--desk-thumb-raise', '--desk-thumb-accent'].map(name => rule.decls.get(name))

  it('is the whiter surface where relative colour is missing, and reads the scope\'s inputs where it is, with no rule gated on the scheme', () => {
    expect(thumb.map(rule => [rule.at.join(' '), rule.decls.get('background')])).toEqual([
      ['', 'var(--desk-segment-thumb, color-mix(in srgb, var(--desk-surface), white 24%))'],
      ['@supports (color: oklch(from white l c h))', 'var(--desk-segment-thumb, color-mix(in oklab, oklch(from color-mix(in srgb, var(--desk-surface), white var(--desk-thumb-white)) calc(l + var(--desk-thumb-raise)) c h), var(--desk-accent) var(--desk-thumb-accent)))'],
    ])
  })

  it('gives light the same whiter surface as the fallback, and every dark set the lighter surface with a trace of the accent it had', () => {
    expect(inputs(tokens.find(rule => rule.selectors.join() === ':root' && rule.at.length === 0)!)).toEqual(['24%', '0', '0%'])
    const dark = tokens.filter(rule => rule.decls.has('--desk-thumb-raise') && rule.selectors.join() !== ':root')
    expect(dark).toHaveLength(2)
    for (const rule of dark) expect(inputs(rule), rule.selectors.join()).toEqual(['0%', '.09', '14%'])
  })
})

describe('other words on the new grounds (desk#391)', () => {
  const grounds = { surface: hex(light('--desk-surface')), band: hex(light('--desk-band')), recess: hex(light('--desk-recess')) }

  it('holds error text (--desk-bad) 4.5:1 or more on the surface, the band and the recess', () => {
    for (const [name, ground] of Object.entries(grounds)) expect(contrast(hex(light('--desk-bad')), ground), name).toBeGreaterThanOrEqual(4.5)
  })

  it('draws an accent-filled row\'s secondary words in full --desk-on-accent, as a paler white is under 4.5:1 on the fill', () => {
    for (const selector of ['.desk-popup-option[data-active] .desk-help', '.desk-menu-item[data-active] .desk-menu-detail', '.desk-menu-item[data-active] .desk-menu-shortcut', '.desk-search-row[data-active] .desk-search-subtitle', '.desk-search-row[data-active] .desk-search-kind']) {
      expect(decl(selector, 'color'), selector).toBe('var(--desk-on-accent)')
    }
    const white = hex('#ffffff')
    const [l, c, h] = oklch(hex(light('--desk-accent')))
    expect(contrast(mix(white, fromOklch(Math.min(l, 0.53), c, h), 0.8), fromOklch(Math.min(l, 0.53), c, h))).toBeLessThan(4.5)
  })

  it('draws the GNOME bar\'s own words (its clock) in ink, as muted is under 4.5:1 on its frost over a light desk', () => {
    const white = hex('#ffffff')
    // The frost where relative colour is (looks.css): light's glass held at the bar's lightness cap, at its alpha, over white,
    // under the bar's white sheen.
    const glass = mix(fromOklch(Number(light('--desk-menubar-lightness-max')), 0, 0), white, Number(light('--desk-menubar-alpha')))
    const frost = mix(white, glass, Number(/([\d.]+)%/.exec(light('--desk-menubar-sheen'))?.[1]) / 100)
    expect(contrast(white, frost)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(mix(white, frost, 0.68), frost)).toBeLessThan(4.5)
    expect(all.filter(rule => rule.selectors.includes('[data-look="gnome"] .desk-menubar-trailing')).at(-1)?.decls.get('color')).toBe('var(--desk-ink)')
  })
})

/** color-mix(in oklab, a share%, b). */
function mixOklab(a: Rgb, b: Rgb, share: number): Rgb {
  const lab = (rgb: Rgb) => { const [L, C, H] = oklch(rgb); return [L, C * Math.cos(H), C * Math.sin(H)] }
  const [x, y] = [lab(a), lab(b)]
  const [L, A, B] = x.map((v, i) => v * share + y[i]! * (1 - share)) as [number, number, number]
  return fromOklch(L, Math.hypot(A, B), Math.atan2(B, A))
}

/*
 * Every dark scope, and every part, reads its own tokens (desk#391): the fill and the link are worked out on one selector
 * that names the root, every dark scope and every part that paints either; and each scope's words hold their contrast
 * on that scope's grounds, from the tokens it resolves.
 */
const darkSet = tokens.find(rule => rule.at.length === 0 && rule.selectors.includes(':root[data-theme="dark"]'))!
const DARK_SCOPES = darkSet.selectors.filter(selector => selector !== ':root[data-theme="dark"]')

/** A selector's last compound without its pseudo-classes and attributes, and what comes before it; and whether that
 *  compound is itself :focus-visible (not within a :has() or a :not()). */
function subject(selector: string): { base: string; before: string; focused: boolean } {
  let depth = 0
  let cut = 0
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]!
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && /[\s>+~]/.test(ch)) cut = i + 1
  }
  const strip = (compound: string) => compound.replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, '')
  const compound = selector.slice(cut)
  return { base: strip(compound), before: selector.slice(0, cut).trim(), focused: compound.replace(/\((?:[^()]|\([^()]*\))*\)/g, '').includes(':focus-visible') }
}

describe('one derivation for the fill, the focus ring and the link, on every scope and part that reads them (desk#391)', () => {
  const derivations = tokens.filter(rule => ['--desk-link', '--desk-accent-filled', '--desk-focus-ring'].some(name => rule.decls.has(name)))
  const list = splitTop((derivations[0]?.selectors.join(',') ?? '').replace(/^:is\(([\s\S]*)\)$/, '$1'))

  it('declares them in two rules, plain and for relative colour, on the same selector, the link once, from the ring', () => {
    expect(derivations).toHaveLength(2)
    for (const rule of derivations) expect([rule.decls.has('--desk-accent-filled'), rule.decls.has('--desk-focus-ring')]).toEqual([true, true])
    expect(derivations.map(rule => rule.decls.has('--desk-link'))).toEqual([true, false])
    expect(derivations[0]!.selectors).toEqual(derivations[1]!.selectors)
    expect(derivations[0]!.at).toEqual([])
    expect(derivations[1]!.at.join(' ')).toMatch(/^@supports/)
  })

  it('works them out on the root and on every dark scope, so a scope\'s own link inputs reach its links', () => {
    expect(DARK_SCOPES.length).toBeGreaterThan(0)
    for (const scope of [':root', ...DARK_SCOPES]) expect(list, scope).toContain(scope)
    expect(list).not.toContain('*')
  })

  it('works them out on every part that reads any of them, so an accent set on or round it is the one it takes', () => {
    const reads = all.filter(rule => !derivations.includes(rule) && [...rule.decls.values()].some(value => /var\(--desk-(link|accent-filled|focus-ring)\)/.test(value)))
    expect(reads.length).toBeGreaterThan(40)
    const entries = list.map(subject)
    // Whatever has focus works them out itself (:focus-visible is on the list): a ring drawn on a focused part needs no entry.
    expect(list).toContain(':focus-visible')
    const missed = reads.flatMap(rule => rule.selectors).filter(selector => {
      const { base, before, focused } = subject(selector)
      return !focused && !entries.some(entry => entry.base === base && (entry.before === '' || before.includes(entry.before)))
    })
    expect(missed).toEqual([])
  })

  it('draws every focus ring, and a field\'s focused edge, in --desk-focus-ring, never the accent itself', () => {
    const focus = (selector: string) => /:focus-visible|:focus-within/.test(selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))
    const rings = all.filter(rule => rule.selectors.some(focus) && ['outline', 'outline-color', 'border-color', 'box-shadow', 'background'].some(name => /var\(--desk-accent\)/.test(rule.decls.get(name) ?? '')))
    expect(rings.flatMap(rule => rule.selectors)).toEqual([])
    expect(all.filter(rule => /var\(--desk-focus-ring\)/.test(rule.decls.get('outline') ?? '')).length).toBeGreaterThan(20)
  })

  it('leaves --desk-link-ink to apps: no stylesheet sets it, so dark\'s link follows the accent where it is', () => {
    expect(all.filter(rule => rule.decls.has('--desk-link-ink')).flatMap(rule => rule.selectors)).toEqual([])
  })
})

describe('each scope\'s words on each of its grounds, from the tokens it resolves (desk#391)', () => {
  type Tokens = Map<string, string>
  const merge = (...rules: Rule[]) => rules.reduce((map, rule) => new Map([...map, ...rule.decls]), new Map() as Tokens)
  const root = tokens.find(rule => rule.selectors.join() === ':root' && rule.at.length === 0)!
  /** The scopes a look redraws dark, found in the looks themselves, not in the dark set: one the set left out still counts. */
  const SHELL = all.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.decls.has('--desk-surface')).flatMap(rule => rule.selectors)
  const looks = all.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.selectors.length > 0 && rule.selectors.every(s => SHELL.includes(s)))
  const value = (map: Tokens, name: string): string => {
    const v = map.get(name) ?? ''
    const to = /^var\((--[\w-]+)\)$/.exec(v)?.[1]
    return to ? value(map, to) : v
  }
  /** A colour over what is under it: #rrggbb, or rgb(r g b / a%). */
  const over = (colour: string, under: Rgb): Rgb => {
    if (colour.startsWith('#')) return hex(colour)
    const m = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/.exec(colour)
    if (!m) throw new Error(`not a colour: ${colour}`)
    return mix([+m[1]!, +m[2]!, +m[3]!], under, +m[4]! / 100)
  }
  const WHITE = hex('#ffffff')
  /** The scopes: light and dark at the root, and each of GNOME's (light's set, the dark set, then GNOME's own). */
  const scopes: { name: string; tokens: Tokens; grounds: Record<string, Rgb> }[] = [
    { name: 'light', tokens: merge(root), grounds: {} },
    { name: 'dark', tokens: merge(root, darkSet), grounds: {} },
    ...SHELL.map(scope => ({ name: scope, tokens: merge(root, ...(darkSet.selectors.includes(scope) ? [darkSet] : []), ...looks.filter(rule => rule.selectors.includes(scope))), grounds: {} })),
  ]
  for (const scope of scopes) {
    const ground = (name: string) => over(value(scope.tokens, name), WHITE)
    if (scope.name === 'light') scope.grounds = { surface: ground('--desk-surface'), band: ground('--desk-band'), recess: ground('--desk-recess') }
    else if (scope.name === 'dark') scope.grounds = { surface: ground('--desk-surface'), titlebar: ground('--desk-titlebar') }
    else {
      // And the bar's own fill, which its words sit on, over the brightest wallpaper. The dash's and a front widget's glass
      // carry no words: those stand on the surface (HIG §2 Materials).
      const bar = looks.filter(rule => rule.selectors.includes(scope.name) && rule.decls.has('background')).at(-1)?.decls.get('background')
      scope.grounds = { surface: ground('--desk-surface'), ...(bar ? { 'the bar on white': over(bar, WHITE) } : {}) }
    }
  }
  /** Light's ok and warn are under 4.5:1 even on white: desk#407, out of desk#391's reach. Dark's must pass. */
  const LIGHT_UNDER = ['--desk-ok', '--desk-warn']
  const TEXT = ['--desk-bad', '--desk-ok', '--desk-warn', '--desk-assisted', '--desk-muted', '--desk-code-comment', '--desk-code-string', '--desk-code-keyword', '--desk-code-number', '--desk-code-key']

  const table = scopes.flatMap(scope => Object.entries(scope.grounds).map(([ground, under]) => {
    const t = scope.tokens
    const [cap, white] = [Number(value(t, '--desk-link-cap')), parseFloat(value(t, '--desk-link-white')) / 100]
    const link = Math.min(...ACCENTS.map(accent => { const [l, c, h] = oklch(hex(accent)); return contrast(mixOklab(fromOklch(Math.min(l, cap), c, h), WHITE, 1 - white), under) }))
    const fill = Math.min(...ACCENTS.map(accent => { const [l, c, h] = oklch(hex(accent)); return contrast(WHITE, fromOklch(Math.min(l, 0.53), c, h)) }))
    const words = Object.fromEntries(TEXT.map(name => [name, contrast(over(value(t, name), under), under)]))
    return { scope: scope.name, ground, link, fill, ...words, '--desk-on-assisted': contrast(hex(value(t, '--desk-on-assisted')), hex(value(t, '--desk-assisted'))) }
  }))

  /*
   * Where a focus ring is drawn: on each ground, on the page (code), on the dash's glass, and on the tints a ring is drawn
   * inside (an inset ring: a table's, an outline's or a sidebar's row, a menu bar title) or beside (2px out, on a segmented
   * control's track): the accent's selected tint (18%, the most of any) and the ink's pressed, hovered or track tint (12%,
   * the most), each over each of those grounds.
   */
  const rings = scopes.flatMap(scope => {
    const t = scope.tokens
    const [cap, white] = [Number(value(t, '--desk-link-cap')), parseFloat(value(t, '--desk-link-white')) / 100]
    const ink = hex(value(t, '--desk-ink'))
    const glass = value(t, '--desk-dock-glass')
    const grounds = { ...scope.grounds, page: over(value(t, '--desk-page'), WHITE), ...(SHELL.includes(scope.name) && glass.startsWith('rgb(') ? { 'the glass on white': over(glass, WHITE) } : {}) }
    return Object.entries(grounds).map(([ground, under]) => {
      const lowest = (tint: (accent: Rgb) => Rgb) => Math.min(...ACCENTS.map(accent => {
        const [l, c, h] = oklch(hex(accent))
        return contrast(mixOklab(fromOklch(Math.min(l, cap), c, h), WHITE, 1 - white), tint(hex(accent)))
      }))
      return { scope: scope.name, ground, bare: lowest(() => under), selected: lowest(accent => mix(accent, under, 0.18)), pressed: lowest(() => mix(ink, under, 0.12)) }
    })
  })

  it('holds the focus ring 3:1 or more on every ground of every scope, and on a selected or pressed tint over each', () => {
    expect(rings.length).toBeGreaterThan(table.length)
    const under = rings.flatMap(row => (['bare', 'selected', 'pressed'] as const).filter(name => row[name] < 3).map(name => `${row.scope} on ${row.ground}, ${name}: ${row[name].toFixed(2)}`))
    expect(under).toEqual([])
  })

  it('resolves every scope\'s grounds and words from the stylesheet', () => {
    expect(SHELL).toEqual(['[data-look="gnome"] .desk-menubar', '[data-look="gnome"] .desk-dock', '[data-look="gnome"] .desk-widget[data-front]'])
    expect(table.map(row => `${row.scope} on ${row.ground}`).sort()).toEqual(['light on surface', 'light on band', 'light on recess', 'dark on surface', 'dark on titlebar', ...SHELL.map(scope => `${scope} on surface`), `${SHELL[0]} on the bar on white`].sort())
  })

  it('holds links, white on the fill, error, status, assisted, code and muted words 4.5:1 or more on every ground of every scope', () => {
    const under = table.flatMap(row => Object.entries(row).filter(([name, ratio]) => typeof ratio === 'number' && ratio < 4.5 && !(row.scope === 'light' && LIGHT_UNDER.includes(name))).map(([name, ratio]) => `${row.scope} on ${row.ground}: ${name} ${(ratio as number).toFixed(2)}`))
    expect(under).toEqual([])
  })
})
