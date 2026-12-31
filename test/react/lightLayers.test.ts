import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, oklch, type Rgb } from '../contrast.js'
import { beats, inMedia, parse, PARTS as DESK_CSS, SEPARATE, splitTop, subject, type Rule } from '../stylesheet.js'

/*
 * Light in layers (desk#391): white content (the surface) on a tinted recessed ground (--desk-recess: sidebars, the
 * space behind cards), with a header band (--desk-band: title bars, toolbars, a pane's title) between the two. Secondary
 * text is dark enough to read on every one of them, and white words sit on an accent fill deep enough to carry them.
 * Dark keeps its own look: there the band and the recess show what is under them.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const parts = parse(['controls', 'conversation', 'menus', 'search', 'windows'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))

const raw = (name: string) =>
  tokens.filter(rule => rule.decls.has(name) && rule.opened.includes(':root') && rule.at.length === 0).at(-1)?.decls.get(name) ?? ''
/** A light token, a plain var() of another followed. */
const light = (name: string): string => { const value = raw(name); const to = /^var\((--[\w-]+)\)$/.exec(value)?.[1]; return to ? light(to) : value }
const darkRules = tokens.filter(rule => rule.decls.has('--desk-titlebar') && (rule.opened.some(s => s.includes('dark')) || rule.at.some(at => at.includes('dark'))))
const all = parse(readdirSync('src/css', { recursive: true }).filter(file => file.endsWith('.css')).map(file => ({ part: file.slice(0, -4), css: readFileSync(`src/css/${file}`, 'utf8') })))
const decl = (selector: string, name: string) => parts.filter(rule => rule.opened.includes(selector)).map(rule => rule.decls.get(name)).find(Boolean)

/**
 * GNOME's menu bar as Chrome draws it where relative colour is (looks.css), not its fallback: the page's glass (`rgb(…)`),
 * its OKLCH lightness held at --desk-menubar-lightness-max, at --desk-menubar-alpha over what is under it, under the bar's
 * white sheen. Over a light desk, a mid grey.
 */
function barFrost(glass: string, under: Rgb): Rgb {
  const m = /^rgb\((\d+) (\d+) (\d+)/.exec(glass)
  if (!m) throw new Error(`not a glass: ${glass}`)
  const [l, c, h] = oklch([+m[1]!, +m[2]!, +m[3]!])
  const held = fromOklch(Math.min(l, Number(light('--desk-menubar-lightness-max'))), c, h)
  const sheen = Number(/([\d.]+)%\)$/.exec(light('--desk-menubar-sheen'))?.[1]) / 100
  return mix(hex('#ffffff'), mix(held, under, Number(light('--desk-menubar-alpha'))), sheen)
}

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
    const defined = tokens.filter(rule => rule.decls.has('--desk-accent-filled')).map(rule => rule.opened.join(','))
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
    for (const rule of defining) expect(splitTop(rule.opened.join(',').slice(4, -1)), rule.at.join(' ')).toContain('.desk-accent-filled')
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

  it('takes a scope\'s --desk-word-ink first (GNOME\'s menu bar), then an app\'s --desk-link-ink, else the ring: the accent held at the scope\'s cap with its white, else the accent with its white', () => {
    expect(values).toEqual([
      'color-mix(in oklab, var(--desk-accent), white var(--desk-link-white))',
      'color-mix(in oklab, oklch(from var(--desk-accent) min(l, var(--desk-link-cap)) c h), white var(--desk-link-white))',
    ])
    // Declared once, beside the plain ring, and resolved there against whichever ring the element has.
    expect(tokens.filter(rule => rule.decls.has('--desk-link')).map(rule => [rule.decls.get('--desk-link'), rule.decls.get('--desk-focus-ring')])).toEqual([['var(--desk-word-ink, var(--desk-link-ink, var(--desk-focus-ring)))', values[0]]])
    expect(defining[1]!.at.join(' ')).toMatch(/^@supports/)
    expect(defining[0]!.at).toEqual([])
    expect([raw('--desk-link-cap'), raw('--desk-link-white')]).toEqual(['.48', '0%'])
  })

  it('works the link out on the root, for an app\'s own var(--desk-link), and again on .desk-link and each of Desk\'s parts, so an accent set below the root reaches it', () => {
    expect(defining).toHaveLength(2)
    for (const rule of defining) {
      const where = rule.opened.join(',')
      expect(where).toMatch(/^:is\(:root, /)
      for (const subject of [...SUBJECTS, '.desk-link']) expect(splitTop(where.slice(4, -1)), subject).toContain(subject)
    }
    // And on GNOME's menu bar's children and a surface of its own inside it, where --desk-word-ink is set and unset
    // (desk#409): a link with no .desk-link there inherits the link worked out on them, not the bar's own accent colour.
    for (const rule of defining) {
      const where = splitTop(rule.opened.join(',').slice(4, -1))
      for (const scope of ['[data-look="gnome"] .desk-menubar > *', '[data-look="gnome"] .desk-menubar :is(dialog, [popover], [data-desk-surface])']) {
        expect(where, scope).toContain(scope)
        expect(all.some(other => other.part === 'looks' && other.opened.join() === scope && other.decls.has('--desk-word-ink')), scope).toBe(true)
      }
    }
    // Nothing else sets it: a theme or a look that did would be worked out where it is, and keep that accent.
    expect(all.filter(rule => rule.part !== 'tokens' && rule.decls.has('--desk-link'))).toEqual([])
  })

  it('paints every part that draws the accent as words with --desk-link, never the accent itself', () => {
    for (const part of PARTS) expect(all.find(rule => rule.opened.includes(part) && rule.decls.has('color'))?.decls.get('color'), part).toBe('var(--desk-link)')
    // No words in the accent itself; the setup wizard's large glyph (desk#408) and a chosen card's ✓ (desk#300), marks,
    // not words, are the accent as a mark.
    expect(all.filter(rule => rule.decls.get('color') === 'var(--desk-accent)').flatMap(rule => rule.opened)).toEqual([])
    expect(all.filter(rule => rule.decls.get('color') === 'var(--desk-accent-mark)').flatMap(rule => rule.opened).sort())
      .toEqual(['.desk-choice[data-chosen] .desk-choice-mark', '.desk-wizard-glyph'])
    // Every part Desk paints with --desk-link is one of these, and so one the link is worked out on.
    expect(all.filter(rule => rule.decls.get('color') === 'var(--desk-link)').flatMap(rule => rule.opened).sort()).toEqual([...PARTS].sort())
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
    const dark = tokens.filter(rule => rule.decls.has('--desk-link-cap') && rule !== tokens.find(r => r.opened.join() === ':root' && r.at.length === 0))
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
    const left = all.filter(rule => rule.decls.get('forced-color-adjust') === 'none' && rule.opened.some(s => PARTS.includes(s) || SUBJECTS.includes(s) || s === '.desk-link'))
    expect(left.flatMap(rule => rule.opened)).toEqual([])
  })
})

describe('a segment\'s thumb from the scheme\'s inputs (desk#391)', () => {
  const thumb = parts.filter(rule => rule.opened.includes('.desk-segment-thumb') && rule.decls.has('background'))
  const inputs = (rule: Rule) => ['--desk-thumb-white', '--desk-thumb-raise', '--desk-thumb-accent'].map(name => rule.decls.get(name))

  it('is the whiter surface where relative colour is missing, and reads the scope\'s inputs where it is, with no rule gated on the scheme', () => {
    expect(thumb.map(rule => [rule.at.join(' '), rule.decls.get('background')])).toEqual([
      ['', 'var(--desk-segment-thumb, color-mix(in srgb, var(--desk-surface), white 24%))'],
      ['@supports (color: oklch(from white l c h))', 'var(--desk-segment-thumb, color-mix(in oklab, oklch(from color-mix(in srgb, var(--desk-surface), white var(--desk-thumb-white)) calc(l + var(--desk-thumb-raise)) c h), var(--desk-accent) var(--desk-thumb-accent)))'],
    ])
  })

  it('gives light the same whiter surface as the fallback, and every dark set the lighter surface with a trace of the accent it had', () => {
    expect(inputs(tokens.find(rule => rule.opened.join() === ':root' && rule.at.length === 0)!)).toEqual(['24%', '0', '0%'])
    const dark = tokens.filter(rule => rule.decls.has('--desk-thumb-raise') && rule.opened.join() !== ':root')
    expect(dark).toHaveLength(2)
    for (const rule of dark) expect(inputs(rule), rule.opened.join()).toEqual(['0%', '.09', '14%'])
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
    const frost = barFrost(light('--desk-dock-glass'), white)
    expect(contrast(white, frost)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(mix(white, frost, 0.68), frost)).toBeLessThan(4.5)
    expect(all.filter(rule => rule.opened.includes('[data-look="gnome"] .desk-menubar-trailing')).at(-1)?.decls.get('color')).toBe('var(--desk-ink)')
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
const darkSet = tokens.find(rule => rule.at.length === 0 && rule.opened.includes(':root[data-theme="dark"]'))!
const DARK_SCOPES = darkSet.opened.filter(selector => selector !== ':root[data-theme="dark"]')

/** A selector's last compound without its pseudo-classes and attributes (an attribute alone, as `[data-desk-drop]`, keeps
 *  its first attribute's name), and what comes before it; and whether that compound is itself :focus-visible (not within a
 *  :has() or a :not()). */
function partOf(selector: string): { base: string; before: string; focused: boolean } {
  const compound = subject(selector)
  const strip = (part: string) => part.replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, '')
  const attribute = /^\[([\w-]+)/.exec(compound)?.[1]
  return { base: strip(compound) || (attribute ? `[${attribute}]` : ''), before: selector.slice(0, selector.length - compound.length).trim(), focused: compound.replace(/\((?:[^()]|\([^()]*\))*\)/g, '').includes(':focus-visible') }
}

describe('one derivation for the fill, the focus ring, the link and the mark, on every scope and part that reads them (desk#391, desk#408)', () => {
  const derivations = tokens.filter(rule => ['--desk-link', '--desk-accent-filled', '--desk-focus-ring', '--desk-accent-mark'].some(name => rule.decls.has(name)))
  const list = splitTop((derivations[0]?.opened.join(',') ?? '').replace(/^:is\(([\s\S]*)\)$/, '$1'))

  it('declares them in two rules, plain and for relative colour, on the same selector, the link once, from the ring', () => {
    expect(derivations).toHaveLength(2)
    for (const rule of derivations) expect(['--desk-accent-filled', '--desk-focus-ring', '--desk-accent-mark'].map(name => rule.decls.has(name))).toEqual([true, true, true])
    expect(derivations.map(rule => rule.decls.has('--desk-link'))).toEqual([true, false])
    expect(derivations[0]!.opened).toEqual(derivations[1]!.opened)
    expect(derivations[0]!.at).toEqual([])
    expect(derivations[1]!.at.join(' ')).toMatch(/^@supports/)
  })

  it('works them out on the root and on every dark scope, so a scope\'s own link inputs reach its links', () => {
    expect(DARK_SCOPES.length).toBeGreaterThan(0)
    for (const scope of [':root', ...DARK_SCOPES]) expect(list, scope).toContain(scope)
    expect(list).not.toContain('*')
  })

  it('works them out on every part that reads any of them, so an accent set on or round it is the one it takes', () => {
    const reads = all.filter(rule => !derivations.includes(rule) && [...rule.decls.values()].some(value => /var\(--desk-(link|accent-filled|focus-ring|accent-mark)\)/.test(value)))
    expect(reads.length).toBeGreaterThan(50)
    // A keyframe (`10%, 80%`) is worked out on the part it animates: the selectors of the rules that run it.
    const animated = (rule: Rule) => {
      const name = /^@keyframes\s+(\S+)/.exec(rule.at.at(-1) ?? '')?.[1]
      if (!name) return rule.opened
      const runs = all.filter(r => ['animation', 'animation-name'].some(p => r.decls.get(p)?.split(/[\s,]+/).includes(name))).flatMap(r => r.opened)
      return runs.length ? runs : [`@keyframes ${name}, run by nothing`]
    }
    const entries = list.map(partOf)
    // Whatever has focus works them out itself (:focus-visible is on the list): a ring drawn on a focused part needs no entry.
    expect(list).toContain(':focus-visible')
    const missed = reads.flatMap(animated).filter(selector => {
      const { base, before, focused } = partOf(selector)
      return !focused && !entries.some(entry => entry.base === base && (entry.before === '' || before.includes(entry.before)))
    })
    expect(missed).toEqual([])
  })

  it('draws every focus ring, and a field\'s focused edge, in --desk-focus-ring, never the accent itself', () => {
    const focus = (selector: string) => /:focus-visible|:focus-within/.test(selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))
    const rings = all.filter(rule => rule.opened.some(focus) && ['outline', 'outline-color', 'border-color', 'box-shadow', 'background'].some(name => /var\(--desk-accent\)/.test(rule.decls.get(name) ?? '')))
    expect(rings.flatMap(rule => rule.opened)).toEqual([])
    expect(all.filter(rule => /var\(--desk-focus-ring\)/.test(rule.decls.get('outline') ?? '')).length).toBeGreaterThan(20)
  })

  it('leaves --desk-link-ink to apps: no stylesheet sets it, so dark\'s link follows the accent where it is', () => {
    expect(all.filter(rule => rule.decls.has('--desk-link-ink')).flatMap(rule => rule.opened)).toEqual([])
  })
})

describe('each scope\'s words on each of its grounds, from the tokens it resolves (desk#391)', () => {
  type Tokens = Map<string, string>
  const merge = (...rules: Rule[]) => rules.reduce((map, rule) => new Map([...map, ...rule.decls]), new Map() as Tokens)
  const root = tokens.find(rule => rule.opened.join() === ':root' && rule.at.length === 0)!
  /** The scopes a look redraws dark, found in the looks themselves, not in the dark set: one the set left out still counts. */
  const SHELL = all.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.decls.has('--desk-surface')).flatMap(rule => rule.opened)
  /** A control's list opened from the shell and drawn in the body (desk#529): its surface is its only ground, never a glass. */
  const LIST = '[data-look="gnome"] [data-desk-shell]'
  const glassed = (scope: string) => SHELL.includes(scope) && scope !== LIST
  const looks = all.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.opened.length > 0 && rule.opened.every(s => SHELL.includes(s)))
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
  const BLACK = hex('#000000')
  /**
   * GNOME's menu bar as it is drawn where relative colour is: its frost (barFrost) over the lightest and darkest desks,
   * under a light page's glass and a dark one's, which the bar takes from the page (`--desk-dock-glass: inherit`).
   */
  const darkGlass = darkSet.decls.get('--desk-dock-glass')!
  const BAR_FROSTS: Record<string, Rgb> = {
    'a light page\'s frost over white': barFrost(light('--desk-dock-glass'), WHITE),
    'a light page\'s frost over black': barFrost(light('--desk-dock-glass'), BLACK),
    'a dark page\'s frost over white': barFrost(darkGlass, WHITE),
    'a dark page\'s frost over black': barFrost(darkGlass, BLACK),
  }
  /** The scopes: light and dark at the root, and each of GNOME's (light's set, the dark set, then GNOME's own). */
  const scopes: { name: string; tokens: Tokens; grounds: Record<string, Rgb> }[] = [
    { name: 'light', tokens: merge(root), grounds: {} },
    { name: 'dark', tokens: merge(root, darkSet), grounds: {} },
    ...SHELL.map(scope => ({ name: scope, tokens: merge(root, ...(darkSet.opened.includes(scope) ? [darkSet] : []), ...looks.filter(rule => rule.opened.includes(scope))), grounds: {} })),
  ]
  for (const scope of scopes) {
    const ground = (name: string) => over(value(scope.tokens, name), WHITE)
    if (scope.name === 'light') scope.grounds = { surface: ground('--desk-surface'), band: ground('--desk-band'), recess: ground('--desk-recess') }
    else if (scope.name === 'dark') scope.grounds = { surface: ground('--desk-surface'), titlebar: ground('--desk-titlebar') }
    else {
      // And the bar's own fill, which its words sit on, over the brightest wallpaper. The dash's and a front widget's glass
      // carry no words: those stand on the surface (HIG §2 Materials).
      const bar = looks.filter(rule => rule.opened.includes(scope.name) && rule.decls.has('background')).at(-1)?.decls.get('background')
      scope.grounds = { surface: ground('--desk-surface'), ...(bar ? { 'the bar on white': over(bar, WHITE) } : {}) }
    }
  }
  /** Light's ok and warn are under 4.5:1 even on white: desk#407, out of desk#391's reach. Dark's must pass. */
  const LIGHT_UNDER = ['--desk-ok', '--desk-warn']
  const TEXT = ['--desk-bad', '--desk-ok', '--desk-warn', '--desk-assisted', '--desk-muted', '--desk-code-comment', '--desk-code-string', '--desk-code-keyword', '--desk-code-number', '--desk-code-key']

  /** The link as the shared rule works it out in a scope, for an accent: the scope's word ink if it sets one, else the ring. */
  const linkIn = (t: Tokens, accent: string): Rgb => {
    const words = value(t, '--desk-word-ink')
    if (words && words !== 'initial') return hex(words)
    const [cap, white] = [Number(value(t, '--desk-link-cap')), parseFloat(value(t, '--desk-link-white')) / 100]
    const [l, c, h] = oklch(hex(accent))
    return mixOklab(fromOklch(Math.min(l, cap), c, h), WHITE, 1 - white)
  }
  const table = scopes.flatMap(scope => Object.entries(scope.grounds).map(([ground, under]) => {
    const t = scope.tokens
    const link = Math.min(...ACCENTS.map(accent => contrast(linkIn(t, accent), under)))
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
    const grounds = { ...scope.grounds, page: over(value(t, '--desk-page'), WHITE), ...(glassed(scope.name) && glass.startsWith('rgb(') ? { 'the glass on white': over(glass, WHITE) } : {}) }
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

  /*
   * The accent as a mark (desk#408): a selected tab's indicator, a chosen card's edge and ✓, a drop target, the snap
   * preview, the assistant's and the tour's rings, the editor's selected node and quote bar, the wizard's step and glyph.
   * Each as its rule paints it, on what it sits on in each scope: the scope's grounds, the accent's own tint over them
   * where the mark is drawn on it (a drop target's 12%), or the surface halo the snap preview carries on the wallpaper
   * (desk#419). For the accents people pick, and bright and deep ones besides. The dock's dot and drop bars are its ink,
   * measured on its glass over the wallpapers below.
   */
  const MARK_ACCENTS = [...ACCENTS, '#ffd60a', '#a3e635', '#22d3ee', '#7c3aed', '#3730a3', '#0000ff', '#3b00ff']
  type On = 'grounds' | 'halo' | number
  const MARKS: { at?: string; selector: string; property: string; on: On }[] = [
    { selector: '.desk-tab-indicator', property: 'background', on: 'grounds' },
    { selector: '.desk-choice[data-chosen]', property: 'border-color', on: 'grounds' },
    { selector: '.desk-choice[data-chosen]', property: 'box-shadow', on: 'grounds' },
    { selector: '.desk-choice[data-chosen] .desk-choice-mark', property: 'color', on: 'grounds' },
    { selector: '[data-desk-drop][data-over]', property: 'outline', on: 0.12 },
    { selector: '.desk-token[data-desk-drop][data-over]', property: 'box-shadow', on: 'grounds' },
    { selector: '.desk-token[data-desk-drop][data-over]:dir(rtl)', property: 'box-shadow', on: 'grounds' },
    { selector: '.desk-stage[data-snap]::after', property: 'border', on: 'halo' },
    { at: '@keyframes desk-assisted', selector: '10%', property: 'outline-color', on: 'grounds' },
    { at: '@keyframes desk-assisted-still', selector: '10%', property: 'outline-color', on: 'grounds' },
    { selector: '[data-desk-tour-pointed]', property: 'outline', on: 'grounds' },
    { selector: ':root [data-desk-tour-pointed]:is(.desk-input, .desk-composer-field, .desk-editor)', property: 'outline-color', on: 'grounds' },
    { selector: '.desk-editor-text .ProseMirror-selectednode', property: 'outline', on: 'grounds' },
    { selector: '.desk-editor-text blockquote', property: 'border-inline-start', on: 'grounds' },
    { selector: '.desk-wizard-dot[data-state="now"]', property: 'background', on: 'grounds' },
    { selector: '.desk-wizard-glyph', property: 'color', on: 'grounds' },
    // A workspace that is not running: its mark hollow, the edge a mark in Desk's accent when it has none of its own (desk#475).
    { selector: '.desk-shell-workspace:not([data-state="live"]) .desk-shell-mark', property: 'border', on: 'grounds' },
  ]
  const markRule = (mark: (typeof MARKS)[number]) =>
    all.find(rule => rule.opened.includes(mark.selector) && rule.decls.has(mark.property) && (mark.at ? rule.at.at(-1) === mark.at : rule.at.length === 0))
  /** What a mark's rule paints for an accent in a scope: the accent itself, or the mark held between the scope's floor and cap, its chroma at the scope's hold. */
  const painted = (decl: string, accent: string, t: Tokens): Rgb => {
    const name = /var\((--desk-[\w-]+)\)/.exec(decl)?.[1]
    if (name === '--desk-accent') return hex(accent)
    // A token's drop bar: the field's mark, carried past a tinted token's own (desk#488; held to it in tokenField.test.tsx).
    if (name !== '--desk-accent-mark' && name !== '--desk-token-drop') throw new Error(`a mark painted with ${decl}`)
    const [l, c, h] = oklch(hex(accent))
    return fromOklch(Math.min(Math.max(l, Number(value(t, '--desk-mark-floor'))), Number(value(t, '--desk-mark-cap'))), Math.min(c, Number(value(t, '--desk-mark-chroma'))), h)
  }
  const marks = MARKS.flatMap(mark => scopes.flatMap(scope => {
    const t = scope.tokens
    const decl = markRule(mark)?.decls.get(mark.property) ?? ''
    const layers = { ...scope.grounds, ground: over(value(t, '--desk-ground'), WHITE) }
    const tint = typeof mark.on === 'number' ? mark.on : 0
    // The snap preview's border lies between its halo's two rings of the surface, on the wallpaper.
    const grounds: Record<string, (accent: Rgb) => Rgb> = mark.on === 'halo'
      ? { 'its surface halo': () => over(value(t, '--desk-surface'), WHITE) }
      : Object.fromEntries(Object.entries(layers).map(([name, under]) => [tint ? `${name}, under the accent's ${Math.round(tint * 100)}%` : name, (accent: Rgb) => mix(accent, under, tint)]))
    return Object.entries(grounds).map(([ground, under]) => ({
      mark: `${mark.at ? `${mark.at} ` : ''}${mark.selector} ${mark.property}`, scope: scope.name, ground,
      lowest: Math.min(...MARK_ACCENTS.map(accent => contrast(painted(decl, accent, t), under(hex(accent))))),
    }))
  }))

  it('holds every mark in the accent 3:1 or more on what it sits on, in every scope, for any accent (desk#408)', () => {
    for (const mark of MARKS) expect(markRule(mark), mark.selector).toBeDefined()
    expect(marks.filter(row => row.scope === 'light').length).toBeGreaterThan(MARKS.length * 3)
    expect(marks.filter(row => row.scope === 'dark').length).toBeGreaterThan(MARKS.length * 2)
    const under = marks.filter(row => row.lowest < 3).map(row => `${row.mark}, ${row.scope} on ${row.ground}: ${row.lowest.toFixed(2)}`)
    expect(under).toEqual([])
  })

  /*
   * Marks on glass, measured on what shows through it (HIG §2 Materials, desk#419): the dock's glass over the brightest
   * and the darkest wallpaper and every one between, a grey sweep and mid-tones in colour (the worst found were mid-tones:
   * #1e3a8a, #10b981), each also as the dock's backdrop saturate() lifts it. No accent holds 3:1 there, so the dock's
   * focused dot (the Windows look's wide pill too) and its drop bars are its ink. In every look, light and dark.
   */
  const WALLPAPERS = [
    ...Array.from({ length: 17 }, (_, i) => { const v = Math.min(255, i * 16).toString(16).padStart(2, '0'); return `#${v}${v}${v}` }),
    '#1e3a8a', '#10b981', '#3b82f6', '#ef4444', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#7f1d1d', '#365314', '#ffcc00',
  ]
  /** CSS saturate(amount) on an sRGB colour, the filter's own matrix. */
  const saturate = ([r, g, b]: Rgb, s: number): Rgb => {
    const row = (a: number, b2: number, c: number) => Math.max(0, Math.min(255, a * r + b2 * g + c * b))
    return [
      row(0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s),
      row(0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s),
      row(0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s),
    ]
  }
  const dockSaturate = Number(/saturate\(([\d.]+)%\)/.exec(all.find(rule => rule.opened.includes('.desk-dock') && rule.decls.has('backdrop-filter'))?.decls.get('backdrop-filter') ?? '')?.[1]) / 100
  const throughs = WALLPAPERS.flatMap(paper => [{ name: paper, rgb: hex(paper) }, { name: `${paper} saturated`, rgb: saturate(hex(paper), dockSaturate) }])
  /** Each look's dock in each scheme: the root's tokens, the dark set's, and the look's own for its dock. */
  const docks = ['mac', 'gnome', 'windows'].flatMap(look => (['light', 'dark'] as const).map(scheme => {
    const dock = `[data-look="${look}"] .desk-dock`
    const own = all.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.opened.includes(dock) && [...rule.decls.keys()].some(name => name.startsWith('--desk-')))
    const t = merge(root, ...(scheme === 'dark' || darkSet.opened.includes(dock) ? [darkSet] : []), ...own)
    return { name: `${look}, ${scheme}`, tokens: t, glass: value(t, '--desk-dock-glass') }
  }))
  const DOCK_MARKS = [
    { selector: '.desk-dock-item[data-focused]::after', property: 'background' },
    { selector: '.desk-dock-item[data-desk-drop][data-over]', property: 'box-shadow' },
    { selector: '.desk-dock:not([data-side="bottom"]) .desk-dock-item[data-desk-drop][data-over]', property: 'box-shadow' },
  ]
  const onGlass = (colour: string, dock: (typeof docks)[number], under: Rgb) => { const glass = over(dock.glass, under); return { glass, mark: over(colour, glass) } }

  it('draws the dock\'s focused dot and drop bars in its ink, 3:1 or more on its glass over every wallpaper, in every look, light and dark (desk#419)', () => {
    for (const mark of DOCK_MARKS) {
      const rules = all.filter(rule => rule.opened.includes(mark.selector) && rule.decls.has(mark.property) && rule.at.length === 0)
      expect(rules.map(rule => rule.decls.get(mark.property)), mark.selector).toEqual([expect.stringMatching(/var\(--desk-ink\)$/)])
    }
    // No look paints its focused dot (the Windows look's pill) another colour, under the running dot's selector either,
    // which a look's can outrank: it only sizes them. The focused fill comes after the running one, which it ties with.
    const dockItem = /\.desk-dock-item(?![\w-])/
    const painting = (on: (compound: string) => boolean, ...properties: string[]) => all.filter(rule => rule.at.length === 0 && properties.some(property => rule.decls.has(property))).flatMap(rule => rule.opened.filter(selector => on(subject(selector))))
    expect(painting(compound => dockItem.test(compound) && compound.endsWith('::after'), 'background', 'background-color')).toEqual(['.desk-dock-item[data-running]::after', '.desk-dock-item[data-focused]::after', '.desk-dock-item[data-minimized]::after'])
    // Nor over its drop bars, which are a shadow.
    expect(painting(compound => dockItem.test(compound) && !compound.includes('::'), 'box-shadow')).toEqual(DOCK_MARKS.slice(1).map(mark => mark.selector))
    const focused = all.filter(rule => rule.at.length === 0 && rule.opened.some(selector => selector.includes('.desk-dock-item[data-focused]::after')))
    expect(focused.some(rule => rule.opened.some(selector => selector.startsWith('[data-look="windows"]')))).toBe(true)
    expect(dockSaturate).toBeGreaterThan(1)
    expect(docks.map(dock => dock.name)).toHaveLength(6)
    const under = docks.flatMap(dock => {
      expect(dock.glass, dock.name).toMatch(/^rgb\(/)
      return throughs.flatMap(paper => {
        const { glass, mark } = onGlass(value(dock.tokens, '--desk-ink'), dock, paper.rgb)
        const ratio = contrast(mark, glass)
        return ratio < 3 ? [`${dock.name} over ${paper.name}: ${ratio.toFixed(2)}`] : []
      })
    })
    expect(under).toEqual([])
  })

  it('would not hold the mark in the accent there: Desk\'s own accent is under 3:1 on some dock\'s glass over some wallpaper (desk#419)', () => {
    const accent = value(scopes[0]!.tokens, '--desk-accent')
    const lowest = Math.min(...docks.flatMap(dock => throughs.map(paper => {
      return contrast(painted('var(--desk-accent-mark)', accent, dock.tokens), over(dock.glass, paper.rgb))
    })))
    expect(lowest).toBeLessThan(3)
  })

  it('gives the snap preview, drawn on the wallpaper, a halo of the surface either side of its border (desk#419)', () => {
    const rule = all.find(r => r.opened.includes('.desk-stage[data-snap]::after') && r.decls.has('box-shadow'))
    const rings = splitTop(rule?.decls.get('box-shadow') ?? '').map(ring => ring.trim())
    for (const inset of [false, true]) {
      const ring = rings.find(r => r.startsWith('inset') === inset)
      const spread = Number(/^(?:inset )?0 0 0 ([\d.]+)px var\(--desk-surface\)$/.exec(ring ?? '')?.[1])
      expect(spread, inset ? 'inside' : 'outside').toBeGreaterThanOrEqual(1)
      expect(spread, inset ? 'inside' : 'outside').toBeLessThanOrEqual(2)
    }
    expect(rule?.decls.get('border')).toMatch(/^2px solid var\(--desk-accent-mark\)$/)
    // Its border on the halo, light and dark, for any accent, is in the marks measured above.
    for (const scope of ['light', 'dark']) expect(marks.find(row => row.mark.startsWith('.desk-stage[data-snap]::after') && row.scope === scope)?.lowest, scope).toBeGreaterThanOrEqual(3)
  })

  it('draws a tour\'s ring inside a part of GNOME\'s shell that it points at, as the shell\'s lifted mark is under 3:1 on a light desk outside it, and the menu bar\'s in its ink, as its frost there is a mid grey (desk#408)', () => {
    const pointed = all.find(rule => rule.opened.includes('[data-look="gnome"] :is(.desk-menubar, .desk-dock, .desk-widget[data-front])[data-desk-tour-pointed]'))
    expect(pointed?.decls.get('outline-offset')).toBe('-2px')
    for (const scope of scopes.slice(2)) {
      const lowest = (under: Rgb) => Math.min(...MARK_ACCENTS.map(accent => contrast(painted('var(--desk-accent-mark)', accent, scope.tokens), under)))
      expect(lowest(over(value(scope.tokens, '--desk-surface'), WHITE)), `${scope.name}, inside`).toBeGreaterThanOrEqual(3)
      // The bar's glass is inherit: its own black fill is darker than these.
      const glass = value(scope.tokens, '--desk-dock-glass')
      if (glassed(scope.name) && glass.startsWith('rgb(')) expect(lowest(over(glass, WHITE)), `${scope.name}, on its glass`).toBeGreaterThanOrEqual(3)
      expect(lowest(over(value(scopes[0]!.tokens, '--desk-ground'), WHITE)), `${scope.name}, outside`).toBeLessThan(3)
    }
    // The bar's frost over white, a mid grey, where the mark is under 3:1 for Desk's own accent, so the bar's ring is its ink.
    const t = scopes[0]!.tokens
    const frost = BAR_FROSTS['a light page\'s frost over white']!
    const bar = scopes.find(scope => scope.name.endsWith('.desk-menubar'))!
    expect(contrast(painted('var(--desk-accent-mark)', value(t, '--desk-accent'), bar.tokens), frost)).toBeLessThan(3)
    const ring = all.find(rule => rule.opened.includes('[data-look="gnome"] .desk-menubar[data-desk-tour-pointed]'))?.decls.get('outline-color')
    expect(ring).toBe('var(--desk-ink)')
    // On every frost: a light page's and a dark one's, over the lightest and darkest desks (desk#409).
    for (const [ground, under] of Object.entries(BAR_FROSTS)) expect(contrast(hex(value(bar.tokens, '--desk-ink')), under), `the bar's ink on ${ground}`).toBeGreaterThanOrEqual(3)
  })

  it('leaves Desk\'s own accent as a mark as it was in light and dark, where it held 3:1 already, and lifts it in GNOME\'s shell, where it did not (desk#408)', () => {
    const [l, c] = oklch(hex(value(scopes[0]!.tokens, '--desk-accent')))
    for (const scope of scopes) expect(c, `${scope.name}, chroma`).toBeLessThanOrEqual(Number(value(scope.tokens, '--desk-mark-chroma')))
    const held = (t: Tokens) => Math.min(Math.max(l, Number(value(t, '--desk-mark-floor'))), Number(value(t, '--desk-mark-cap')))
    for (const scope of scopes.slice(0, 2)) expect(Math.abs(held(scope.tokens) - l), scope.name).toBeLessThan(0.002)
    for (const scope of scopes.slice(2)) expect(held(scope.tokens), scope.name).toBeGreaterThan(l + 0.05)
    expect(contrast(hex(value(scopes[0]!.tokens, '--desk-accent')), hex(value(scopes[2]!.tokens, '--desk-surface')))).toBeLessThan(3)
  })

  it('draws every mark in the accent with --desk-accent-mark, leaving the raw accent only to fills behind a mark and tracks (desk#408)', () => {
    // The accent itself, not within a mix: a mix is a tint or a hint, never the only sign.
    const bare = (decl: string) => {
      let left = decl
      for (let at = left.indexOf('color-mix('); at !== -1; at = left.indexOf('color-mix(')) {
        let depth = 0
        let end = at + 'color-mix'.length
        do depth += left[end] === '(' ? 1 : left[end] === ')' ? -1 : 0; while (depth > 0 && ++end < left.length)
        left = left.slice(0, at) + left.slice(end + 1)
      }
      return left.includes('var(--desk-accent)')
    }
    const keyframes = (rule: Rule) => (rule.at.at(-1)?.startsWith('@keyframes') ? `${rule.at.at(-1)} ` : '')
    const paints = (test: (decl: string) => boolean) => all.flatMap(rule => [...rule.decls].filter(([name, decl]) => !name.startsWith('--') && name !== 'accent-color' && test(decl)).flatMap(([name]) => rule.opened.map(selector => `${keyframes(rule)}${selector} ${name}`)))
    // A switch's fill under its knob, which shows its state, and a progress bar's or a spinner's on the rule's track:
    // fills of their own (HIG §2), left in the accent; and the shell's workspace mark beside its name.
    expect(paints(bare).sort()).toEqual([
      '.desk-progress i background', '.desk-shell-mark background', '.desk-task[data-state="working"] .desk-task-mark border-top-color',
      '.desk-toggle[aria-checked="true"] background', '.desk-toggle[aria-checked="true"] border-color', '.desk-tour-progress i background',
    ].sort())
    // And every rule that paints the mark is one measured above, each of its keyframes too.
    const measured = MARKS.flatMap(mark => { const rule = markRule(mark)!; return (mark.at ? rule.opened : [mark.selector]).map(selector => `${keyframes(rule)}${selector} ${mark.property}`) })
    // A tinted token's fill (desk#488) is the mark mixed into the surface, under words: measured for them below.
    expect(paints(decl => /var\(--desk-(accent-mark|token-drop)\)/.test(decl)).sort()).toEqual([...new Set(measured), '.desk-token[data-tint] background-image'].sort())
  })

  /*
   * A token tinted with its item's colour (desk#488): TokenField sets the colour on the token as its accent, and its rule
   * mixes the accent as a mark (held as the scheme holds it) into the surface. The label (ink) and the × (muted) on that
   * fill, 4.5:1 or more in light and dark, for a circle of hues, a near-white, a near-black and a saturated yellow; and
   * for the raw colour too, as a browser without relative colour mixes it.
   */
  const toHex = (rgb: Rgb) => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`
  const TINTS = [...Array.from({ length: 12 }, (_, i) => toHex(fromOklch(0.65, 0.18, (i * Math.PI) / 6))), '#f8f8f6', '#141414', '#ffd60a']

  it('holds a tinted token\'s label and × 4.5:1 or more on its fill, for any hue, light and dark (desk#488)', () => {
    const rule = all.find(r => r.opened.includes('.desk-token[data-tint]') && r.decls.has('background-image') && r.at.length === 0)
    const share = /^linear-gradient\((color-mix\(in srgb, var\(--desk-accent-mark\) (\d+)%, var\(--desk-surface\)\)), \1\)$/.exec(rule?.decls.get('background-image') ?? '')?.[2]
    expect(share, rule?.decls.get('background-image')).toBeDefined()
    // `painted` works the mark out as tokens.css does; held to its text here, so the two can't drift apart.
    expect(tokens.find(r => r.at.length > 0 && r.decls.has('--desk-accent-mark'))?.decls.get('--desk-accent-mark'))
      .toBe('oklch(from var(--desk-accent) clamp(var(--desk-mark-floor), l, var(--desk-mark-cap)) min(c, var(--desk-mark-chroma)) h)')
    expect(TINTS).toHaveLength(15)
    const under = scopes.slice(0, 2).flatMap(scope => {
      const t = scope.tokens
      const surface = over(value(t, '--desk-surface'), WHITE)
      return TINTS.flatMap(tint => [painted('var(--desk-accent-mark)', tint, t), hex(tint)].flatMap((colour, raw) => {
        const fill = mix(colour, surface, Number(share) / 100)
        return ['--desk-ink', '--desk-muted'].flatMap(name => {
          const ratio = contrast(over(value(t, name), fill), fill)
          return ratio < 4.5 ? [`${scope.name}, ${tint}${raw ? ' raw' : ''}, ${name}: ${ratio.toFixed(2)}`] : []
        })
      }))
    })
    expect(under).toEqual([])
  })

  it('resolves every scope\'s grounds and words from the stylesheet', () => {
    expect(SHELL).toEqual(['[data-look="gnome"] .desk-menubar', '[data-look="gnome"] .desk-dock', '[data-look="gnome"] .desk-widget[data-front]', LIST])
    expect(table.map(row => `${row.scope} on ${row.ground}`).sort()).toEqual(['light on surface', 'light on band', 'light on recess', 'dark on surface', 'dark on titlebar', ...SHELL.map(scope => `${scope} on surface`), `${SHELL[0]} on the bar on white`].sort())
  })

  /*
   * Words on GNOME's menu bar's frost (desk#409): every role an app could put on the bar as words, the bar's own ink, its
   * states (ok, warn, bad, and the (i)'s info) and its link, as the bar resolves them. Not muted, which the bar's own words
   * don't use (its trailing text is ink, above) and its open menus and search results do, on their opaque surface;
   * nor the assistant's sign or code, which are never on the bar.
   */
  const BAR = SHELL[0]!
  const BAR_WORDS = ['--desk-ink', '--desk-ok', '--desk-warn', '--desk-bad', '--desk-info']
  /** A rule of the looks' own, by its one selector. */
  const looksRule = (selector: string) => all.find(rule => rule.part === 'looks' && rule.at.length === 0 && rule.opened.join() === selector)
  /**
   * The bar's words are its children's (the bar keeps the dark set's states, for a surface of its own inside it); a
   * surface of its own inside the bar, by what marks it (a <dialog>, a [popover], [data-desk-surface]), takes them back.
   */
  const SURFACES = `${BAR} :is(dialog, [popover], [data-desk-surface])`
  const barScope = scopes.find(scope => scope.name === BAR)!.tokens
  const onBar: Tokens = new Map([...barScope, ...looksRule(`${BAR} > *`)!.decls])
  // What the surface takes back is the bar's own value, resolved on the bar, as a custom property inherits.
  const inSurface: Tokens = new Map([...onBar, ...[...looksRule(SURFACES)!.decls].map(([name, v]): [string, string] => {
    const kept = /^var\((--desk-shell-[\w-]+)\)$/.exec(v)?.[1]
    return [name, kept ? value(barScope, kept) : v]
  })])
  const barWords = Object.entries(BAR_FROSTS).map(([ground, under]) => {
    const t = onBar
    return {
      ground,
      link: Math.min(...MARK_ACCENTS.map(accent => contrast(linkIn(t, accent), under))),
      ...Object.fromEntries(BAR_WORDS.map(name => [name, contrast(over(value(t, name), under), under)])),
    }
  })

  it('draws every word on GNOME\'s menu bar in its ink: its states, the (i)\'s info and its link, for any accent (desk#409)', () => {
    const t = onBar
    for (const name of [...BAR_WORDS, '--desk-word-ink']) expect(value(t, name), name).toBe(value(t, '--desk-ink'))
    // Only the bar: the dash and a front widget keep the dark set's colours, on their opaque surface.
    for (const scope of scopes.filter(scope => SHELL.includes(scope.name) && scope.name !== BAR)) {
      expect(value(scope.tokens, '--desk-bad'), scope.name).not.toBe(value(scope.tokens, '--desk-ink'))
      expect(value(scope.tokens, '--desk-word-ink'), scope.name).toBe('')
    }
    // And the link reads it first, before an app's --desk-link-ink and the ring, on every part it is worked out on.
    expect(tokens.find(rule => rule.decls.has('--desk-link'))?.decls.get('--desk-link')).toBe('var(--desk-word-ink, var(--desk-link-ink, var(--desk-focus-ring)))')
  })

  it('holds every word on GNOME\'s menu bar 4.5:1 or more on its frost, light page or dark, over the lightest and darkest desks (desk#409)', () => {
    expect(barWords).toHaveLength(4)
    const under = barWords.flatMap(row => Object.entries(row).filter(([name, ratio]) => typeof ratio === 'number' && ratio < 4.5).map(([name, ratio]) => `${row.ground}: ${name} ${(ratio as number).toFixed(2)}`))
    expect(under).toEqual([])
  })

  it('gives a menu, a list or a panel opened in GNOME\'s menu bar, on its own opaque surface, the dark set\'s states and link back, 4.5:1 or more there (desk#409)', () => {
    const surface = over(value(inSurface, '--desk-surface'), WHITE)
    for (const name of BAR_WORDS.slice(1)) {
      expect(value(inSurface, name), name).toBe(value(darkSet.decls, name))
      expect(value(inSurface, name), name).not.toBe(value(inSurface, '--desk-ink'))
      expect(contrast(over(value(inSurface, name), surface), surface), name).toBeGreaterThanOrEqual(4.5)
    }
    expect(value(inSurface, '--desk-word-ink')).toBe('initial')
    for (const accent of MARK_ACCENTS) {
      expect(linkIn(inSurface, accent), accent).not.toEqual(hex(value(inSurface, '--desk-ink')))
      expect(contrast(linkIn(inSurface, accent), surface), accent).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps the bar\'s ink in a panel inside GNOME\'s bar that is not marked as a surface, which is safe: 4.5:1 or more on the frost and on the dark set\'s surface (desk#409)', () => {
    // Unmarked, a nested panel inherits the bar's children's words: every state and the link are the ink.
    const surface = over(value(onBar, '--desk-surface'), WHITE)
    for (const name of [...BAR_WORDS, '--desk-word-ink']) {
      expect(value(onBar, name), name).toBe(value(onBar, '--desk-ink'))
      expect(contrast(over(value(onBar, name), surface), surface), `${name} on the surface`).toBeGreaterThanOrEqual(4.5)
      for (const [ground, under] of Object.entries(BAR_FROSTS)) expect(contrast(over(value(onBar, name), under), under), `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5)
    }
    for (const accent of MARK_ACCENTS) expect(contrast(linkIn(onBar, accent), surface), accent).toBeGreaterThanOrEqual(4.5)
  })

  /*
   * Focus rings on glass and on the wallpaper (HIG §2 Materials, desk#418), measured on what shows through, as the dock's
   * marks are: every ring Desk draws on a part's own glass, in each look and scheme, over every wallpaper above (white and
   * black among them, each also as the part's backdrop saturate() lifts it), bare and on the tint it is drawn on, for every
   * accent; and every ring drawn outside a part, on the wallpaper. No accent's ring holds 3:1 on a menu bar's or a light
   * or dark page's dock's glass over every wallpaper, so a ring there is the part's ink. A ring outside a part stands on a
   * halo of the surface either side, where it holds as it does on every opaque ground.
   */
  /** What a focus rule paints its ring in: the last rule for the selector that sets the outline's colour. */
  const ringPaint = (selector: string) => all.filter(rule => rule.at.length === 0 && rule.opened.includes(selector) && (rule.decls.has('outline-color') || / solid /.test(rule.decls.get('outline') ?? '')))
    .map(rule => /var\((--desk-[\w-]+)\)/.exec(rule.decls.get('outline-color') ?? rule.decls.get('outline')!)?.[1]).at(-1)
  /** The ring in a scope, for an accent: the part's ink, or the focus ring worked out there (the accent at the scope's cap, with its white). */
  const paintIn = (paint: string | undefined, t: Tokens, accent: string): Rgb => {
    if (paint === '--desk-ink') return hex(value(t, '--desk-ink'))
    if (paint !== '--desk-focus-ring') throw new Error(`a ring painted with ${paint}`)
    const [cap, white] = [Number(value(t, '--desk-link-cap')), parseFloat(value(t, '--desk-link-white')) / 100]
    const [l, c, h] = oklch(hex(accent))
    return mixOklab(fromOklch(Math.min(l, cap), c, h), WHITE, 1 - white)
  }
  const page = (scheme: 'light' | 'dark') => (scheme === 'dark' ? merge(root, darkSet) : merge(root))
  const percent = (decl: string) => Number(/([\d.]+)%\)?$/.exec(decl)?.[1]) / 100
  const seen = (amount: number) => WALLPAPERS.flatMap(paper => [{ name: paper, rgb: hex(paper) }, { name: `${paper} saturated`, rgb: saturate(hex(paper), amount) }])
  const rgbOf = (glass: string): Rgb => { const m = /^rgb\((\d+) (\d+) (\d+)/.exec(glass)!; return [+m[1]!, +m[2]!, +m[3]!] }
  /**
   * Each look's menu bar in each scheme, as it is drawn where relative colour is: the Mac's the page's glass; Windows' that
   * glass at --desk-menubar-alpha under the sheen; GNOME's its frost (barFrost), its rings worked out in its dark scope.
   */
  const bars = (['mac', 'gnome', 'windows'] as const).flatMap(look => (['light', 'dark'] as const).map(scheme => {
    const t = page(scheme)
    const glass = value(t, '--desk-dock-glass')
    const frost = look === 'gnome' ? (under: Rgb) => barFrost(glass, under)
      : look === 'windows' ? (under: Rgb) => mix(WHITE, mix(rgbOf(glass), under, Number(light('--desk-menubar-alpha'))), percent(light('--desk-menubar-sheen')))
      : (under: Rgb) => over(glass, under)
    return { name: `${look}'s menu bar, ${scheme}`, tokens: look === 'gnome' ? barScope : t, glass: frost, through: seen(percent(light('--desk-menubar-saturate'))) }
  }))
  const dashes = docks.map(dock => ({ name: `${dock.name}'s dock`, tokens: dock.tokens, glass: (under: Rgb) => over(dock.glass, under), through: throughs }))
  /** The rings on a part's own glass, and the tints under them: a title's hover and open tint (12%), the most a bar's control has. */
  const GLASS_RINGS = [
    { selector: '.desk-menubar-title:focus-visible', parts: bars, tints: { bare: 0, 'its hover tint': 0.12 } },
    { selector: '.desk-menubar-window .desk-control:focus-visible', parts: bars, tints: { bare: 0, 'its hover tint': 0.12 } },
    // 2px out, in the dock's padding: on its glass.
    { selector: '.desk-dock-item:focus-visible', parts: dashes, tints: { bare: 0 } },
  ]
  const glassRings = (paintOf: (selector: string) => string | undefined) => GLASS_RINGS.flatMap(ring => ring.parts.flatMap(part => Object.entries(ring.tints).map(([on, tint]) => {
    const ink = hex(value(part.tokens, '--desk-ink'))
    const lowest = Math.min(...part.through.flatMap(paper => {
      const below = mix(ink, part.glass(paper.rgb), tint)
      return ACCENTS.map(accent => contrast(paintIn(paintOf(ring.selector), part.tokens, accent), below))
    }))
    return { ring: ring.selector, part: part.name, on, lowest }
  })))

  it('holds every focus ring on a part\'s glass 3:1 or more over every wallpaper, bare and on its tint, in every look, light and dark, for any accent (desk#418)', () => {
    // The glass modelled is the glass drawn.
    expect(decl('.desk-menubar', 'background')).toBe('var(--desk-dock-glass)')
    expect(all.find(rule => rule.at.length > 0 && rule.opened.includes('[data-look="windows"] .desk-menubar') && rule.decls.has('background-color'))?.decls.get('background-color')).toBe('oklch(from var(--desk-menubar-glass, var(--desk-dock-glass)) l c h / var(--desk-menubar-alpha))')
    const rows = glassRings(ringPaint)
    expect(rows).toHaveLength(6 * 2 * 2 + 6)
    expect(rows.filter(row => row.lowest < 3).map(row => `${row.ring}, ${row.part}, ${row.on}: ${row.lowest.toFixed(2)}`)).toEqual([])
    // In the part's ink: the accent's ring is a stack's, on its opaque surface.
    for (const ring of GLASS_RINGS) expect(ringPaint(ring.selector), ring.selector).toBe('--desk-ink')
    expect(ringPaint('.desk-stack-item:focus-visible')).toBe('--desk-focus-ring')
  })

  it('rings Windows\' close button white on its red hover, where neither the ink nor the accent\'s ring holds 3:1, in light and dark (desk#418)', () => {
    const selector = '[data-look="windows"] .desk-menubar-window .desk-controls .desk-control[data-control="close"]:hover'
    const rule = all.find(r => r.at.length === 0 && r.opened.includes(selector))!
    // Both title bars' close buttons: a Desk window's and the menu bar that is a host window's frame.
    expect(rule.opened).toContain('[data-look="windows"] .desk-window .desk-controls .desk-control[data-control="close"]:hover')
    const red = hex(rule.decls.get('background')!)
    const ring = hex(rule.decls.get('outline-color')!)
    for (const scheme of ['light', 'dark'] as const) {
      const t = page(scheme)
      expect(contrast(ring, red), scheme).toBeGreaterThanOrEqual(3)
      expect(Math.min(...ACCENTS.map(accent => contrast(paintIn('--desk-focus-ring', t, accent), red))), `${scheme}, the accent's ring`).toBeLessThan(3)
    }
    expect(contrast(hex(value(page('light'), '--desk-ink')), red), 'light ink').toBeLessThan(3)
    // Inside the red, with red round it, more than its own 2px in: at the edge (the look's -2px), a light bar's white met it
    // and the focused button only looked a smaller red.
    expect(parseFloat(rule.decls.get('outline-offset') ?? '0')).toBeLessThan(-2)
  })

  it('would not hold them in the accent\'s ring: it is under 3:1 on every look\'s menu bar, and on a light or dark page\'s dock, over some wallpaper (desk#418)', () => {
    const under = glassRings(() => '--desk-focus-ring').filter(row => row.lowest < 3 && row.on === 'bare')
    for (const bar of bars) expect(under.some(row => row.part === bar.name), bar.name).toBe(true)
    for (const look of ['mac', 'windows']) for (const scheme of ['light', 'dark']) expect(under.some(row => row.part === `${look}, ${scheme}'s dock`), `${look}, ${scheme}`).toBe(true)
  })

  /** Rings drawn outside a part, on the wallpaper: a widget's (behind, or in front on its glass) and the shell's Workspaces button in a corner. */
  const widgetScopes = [
    { name: 'light', tokens: page('light') }, { name: 'dark', tokens: page('dark') },
    { name: 'GNOME\'s widget in front', tokens: scopes.find(scope => scope.name === '[data-look="gnome"] .desk-widget[data-front]')!.tokens },
  ]
  const WALLPAPER_RINGS = [
    { selector: '.desk-widget:focus-visible', scopes: widgetScopes },
    { selector: '.desk-shell-workspaces:focus-visible', scopes: widgetScopes.slice(0, 2) },
  ]

  it('draws a focus ring outside a part, on the wallpaper, on a 1-2px halo of the surface either side, where it holds 3:1 or more for any accent (desk#418)', () => {
    for (const ring of WALLPAPER_RINGS) {
      const rule = all.find(r => r.at.length === 0 && r.opened.includes(ring.selector) && r.decls.has('box-shadow'))
      const halo = Number(/^0 0 0 ([\d.]+)px var\(--desk-surface\)/.exec(rule?.decls.get('box-shadow') ?? '')?.[1])
      const offset = parseFloat(rule?.decls.get('outline-offset') ?? '')
      expect(rule?.decls.get('outline'), ring.selector).toBe('2px solid var(--desk-focus-ring)')
      for (const side of [offset, halo - offset - 2]) {
        expect(side, ring.selector).toBeGreaterThanOrEqual(1)
        expect(side, ring.selector).toBeLessThanOrEqual(2)
      }
      for (const scope of ring.scopes) {
        const surface = over(value(scope.tokens, '--desk-surface'), WHITE)
        const lowest = Math.min(...ACCENTS.map(accent => contrast(paintIn(ringPaint(ring.selector), scope.tokens, accent), surface)))
        expect(lowest, `${ring.selector}, ${scope.name}`).toBeGreaterThanOrEqual(3)
        // Without it, on the bare wallpaper, no accent's ring holds.
        expect(Math.min(...WALLPAPERS.flatMap(paper => ACCENTS.map(accent => contrast(paintIn(ringPaint(ring.selector), scope.tokens, accent), hex(paper))))), `${ring.selector}, ${scope.name}, bare`).toBeLessThan(3)
      }
    }
    // The widget's halo fits the margin its list keeps for the ring, which the list's scrolling would clip.
    const widget = all.find(r => r.opened.includes('.desk-widget:focus-visible') && r.decls.has('box-shadow'))!
    expect(widget.decls.get('box-shadow')).toBe(`0 0 0 ${parseFloat(light('--desk-space-1'))}px var(--desk-surface)`)
    expect(all.find(r => r.opened.includes('.desk-widget-list') && r.decls.has('padding'))?.decls.get('padding')).toBe('var(--desk-space-1)')
  })

  /*
   * Each ring above is its own rule's: the last rule outside any at-rule that lists the ring's selector and sets
   * `outline` or `outline-color`. No other rule that wins over it (more specific, or as specific and later in desk.css's
   * order, shell.css after), in any media query but a forced palette's, sets an outline or a box-shadow that would move,
   * repaint or unhalo it, but these, each for a reason. A rule counts when its subject names the part's class anywhere
   * (inside :is() or :not() too), or names no class or id and doesn't start with an element; a pseudo-element's never
   * does. So it doesn't follow a rule that reaches the part only by another class, an id, or its element. The tour's
   * offset once came after the widget's ring and moved it off its halo (desk#418).
   */
  it('lets no rule that wins over a ring on glass or on the wallpaper move, repaint or unhalo it, but those it means to (desk#418)', () => {
    const ordered = parse([...DESK_CSS, ...SEPARATE].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
    const RING = ['outline', 'outline-color', 'outline-offset', 'outline-style', 'outline-width', 'box-shadow']
    const winners = [...GLASS_RINGS, ...WALLPAPER_RINGS].map(ring => ring.selector).flatMap(ring => {
      const own = ordered.filter(rule => rule.at.length === 0 && rule.selectors.includes(ring) && (rule.decls.has('outline') || rule.decls.has('outline-color'))).at(-1)!
      const part = new RegExp(`${subject(ring).replace(':focus-visible', '').replace('.', '\\.')}(?![\\w-])`)
      return ordered.filter(rule => !inMedia(rule, 'forced-colors: active') && RING.some(name => rule.decls.has(name)))
        .flatMap(rule => rule.selectors.filter(s => !(rule === own && s === ring) && (part.test(subject(s)) || !/^[a-z]|[.#]/.test(subject(s))) && !subject(s).includes('::') && beats({ selector: s, order: rule.order }, { selector: ring, order: own.order })))
        .map(s => `${ring} <- ${s}`)
    })
    // Any part made a drop target lights itself while something is carried, and more over it; the dock's own items in their way (below).
    const drop = (ring: string) => ['[data-desk-drop][data-ready]', '[data-desk-drop][data-over]'].map(s => `${ring} <- ${s}`)
    expect(winners).toEqual([
      ...drop('.desk-menubar-title:focus-visible'),
      // Windows' close button's white ring inside its red (above), a Desk window's too; Windows' rings 2px in, on the tint measured.
      '.desk-menubar-window .desk-control:focus-visible <- [data-look="windows"] .desk-window .desk-controls .desk-control[data-control="close"]:hover',
      '.desk-menubar-window .desk-control:focus-visible <- [data-look="windows"] .desk-menubar-window .desk-controls .desk-control[data-control="close"]:hover',
      '.desk-menubar-window .desk-control:focus-visible <- [data-look="windows"] .desk-control:focus-visible',
      // A drop target lights up the dock instead, and marks where it would go with a bar in the ink, not a ring.
      '.desk-dock-item:focus-visible <- .desk-dock-item[data-desk-drop][data-ready]',
      '.desk-dock-item:focus-visible <- .desk-dock-item[data-desk-drop][data-over]',
      '.desk-dock-item:focus-visible <- .desk-dock:not([data-side="bottom"]) .desk-dock-item[data-desk-drop][data-over]',
      ...drop('.desk-dock-item:focus-visible'),
      // GNOME's front widget, pointed at by a tour, rings itself inside, as its dark bar and dash do.
      '.desk-widget:focus-visible <- [data-look="gnome"] :is(.desk-menubar, .desk-dock, .desk-widget[data-front])[data-desk-tour-pointed]',
      ...drop('.desk-widget:focus-visible'),
    ])
  })

  // Moved from desk#409 (#426), for desk#418: measured on the frost before the fix, a light page's frost over white,
  // bare: 2.16; the title's tint: 1.70; a dark page's frost over white, bare: 2.86; the title's tint: 2.15. So the ring
  // the bar paints is its ink, and this reads it from the bar's rule.
  it('holds the focus ring 3:1 or more on GNOME\'s menu bar\'s frost, and on its hover and open tint over it (desk#409)', () => {
    const t = scopes.find(scope => scope.name === BAR)!.tokens
    const ink = hex(value(t, '--desk-ink'))
    const ring = (accent: string) => paintIn(ringPaint('.desk-menubar-title:focus-visible'), t, accent)
    const under = Object.entries(BAR_FROSTS).flatMap(([ground, frost]) => Object.entries({ bare: frost, 'the title\'s tint': mix(ink, frost, 0.12) }).flatMap(([on, below]) => {
      const lowest = Math.min(...ACCENTS.map(accent => contrast(ring(accent), below)))
      return lowest < 3 ? [`${ground}, ${on}: ${lowest.toFixed(2)}`] : []
    }))
    expect(under).toEqual([])
  })

  it('holds links, white on the fill, error, status, assisted, code and muted words 4.5:1 or more on every ground of every scope', () => {
    const under = table.flatMap(row => Object.entries(row).filter(([name, ratio]) => typeof ratio === 'number' && ratio < 4.5 && !(row.scope === 'light' && LIGHT_UNDER.includes(name))).map(([name, ratio]) => `${row.scope} on ${row.ground}: ${name} ${(ratio as number).toFixed(2)}`))
    expect(under).toEqual([])
  })
})
