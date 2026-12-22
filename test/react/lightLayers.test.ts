import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, oklch, type Rgb } from '../contrast.js'
import { parse } from '../stylesheet.js'

/*
 * Light in layers (desk#391): white content (the surface) on a tinted recessed ground (--desk-recess: sidebars, the
 * space behind cards), with a header band (--desk-band: title bars, toolbars, a pane's title) between the two. Secondary
 * text is dark enough to read on every one of them, and white words sit on an accent fill deep enough to carry them.
 * Dark keeps its own look: there the band and the recess show what is under them.
 */

const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
const parts = parse(['controls', 'conversation', 'menus', 'search', 'windows'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))

const light = (name: string) =>
  tokens.filter(rule => rule.decls.has(name) && rule.selectors.includes(':root') && rule.at.length === 0).at(-1)?.decls.get(name) ?? ''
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

  it('draws the title bar in the band, so a window and its toolbar read as one header', () => {
    expect(light('--desk-titlebar')).toBe(light('--desk-band'))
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
    for (const ground of [band, recess]) {
      expect(contrast(accent, ground)).toBeGreaterThanOrEqual(3)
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
    // Declared on the class itself, never on :root: a value worked out at the root would keep the root's accent.
    for (const rule of defining) expect(rule.selectors.join(','), rule.at.join(' ')).toMatch(/^:is\([^)]*\.desk-accent-filled[,)]/)
    expect(defining.flatMap(rule => rule.selectors).some(s => s.includes(':root'))).toBe(false)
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
  const defining = tokens.filter(rule => rule.decls.has('--desk-link'))
  const values = defining.map(rule => rule.decls.get('--desk-link')!)
  /** The OKLCH lightness the link is held at, read from the stylesheet itself. */
  const cap = Number(/min\(l, ([\d.]+)\)/.exec(values.at(-1) ?? '')?.[1])
  const link = (accent: string) => {
    const [l, c, h] = oklch(hex(accent))
    return fromOklch(Math.min(l, cap), c, h)
  }
  /** Where Desk paints the accent as words or a mark, each resolving --desk-link on itself. */
  const PARTS = ['.desk-editor-text a', '.desk-about-links a', '.desk-about-fact-note a', '.desk-window-back', '.desk-action-sheet-item', '.desk-sidebar-item[data-current] .desk-sidebar-icon']
  /** The element each of them paints, where the link is worked out. */
  const SUBJECTS = ['.desk-editor-text a', '.desk-about-links a', '.desk-about-fact-note a', '.desk-window-back', '.desk-action-sheet-item', '.desk-sidebar-icon']

  it('takes an app\'s --desk-link-ink first, else the accent with its lightness held at 0.48, else the accent', () => {
    expect(values).toEqual([
      'var(--desk-link-ink, var(--desk-accent))',
      'var(--desk-link-ink, oklch(from var(--desk-accent) min(l, 0.48) c h))',
    ])
    expect(defining[1]!.at.join(' ')).toMatch(/^@supports/)
    expect(defining[0]!.at).toEqual([])
  })

  it('works the link out on the root, for an app\'s own var(--desk-link), and again on .desk-link and each of Desk\'s parts, so an accent set below the root reaches it', () => {
    expect(defining).toHaveLength(2)
    for (const rule of defining) {
      const where = rule.selectors.join(',')
      expect(where).toMatch(/^:is\(:root, \.desk-link[,)]/)
      for (const subject of SUBJECTS) expect(where, subject).toContain(subject)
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

  it('keeps dark\'s lightened link as the default there, at 4.5:1 or more on dark\'s surface and title bar', () => {
    const dark = tokens.filter(rule => rule.decls.has('--desk-link-ink'))
    expect(dark.length).toBeGreaterThanOrEqual(2)
    for (const rule of dark) {
      expect(rule.selectors.some(s => s.includes('dark')) || rule.at.some(at => at.includes('dark')), rule.selectors.join(',')).toBe(true)
      expect(rule.decls.get('--desk-link-ink')).toBe('color-mix(in oklab, var(--desk-accent) 55%, white)')
      for (const name of ['--desk-surface', '--desk-titlebar', '--desk-ground']) {
        for (const accent of ACCENTS) expect(contrast(mixOklab(hex(accent), hex('#ffffff'), 0.55), hex(rule.decls.get(name)!)), `${accent} on ${name}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('lets a forced palette draw links in its own colours: no link part leaves the palette', () => {
    const left = all.filter(rule => rule.decls.get('forced-color-adjust') === 'none' && rule.selectors.some(s => PARTS.includes(s) || SUBJECTS.includes(s) || s === '.desk-link'))
    expect(left.flatMap(rule => rule.selectors)).toEqual([])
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
})

/** color-mix(in oklab, a share%, b). */
function mixOklab(a: Rgb, b: Rgb, share: number): Rgb {
  const lab = (rgb: Rgb) => { const [L, C, H] = oklch(rgb); return [L, C * Math.cos(H), C * Math.sin(H)] }
  const [x, y] = [lab(a), lab(b)]
  const [L, A, B] = x.map((v, i) => v * share + y[i]! * (1 - share)) as [number, number, number]
  return fromOklch(L, Math.hypot(A, B), Math.atan2(B, A))
}
