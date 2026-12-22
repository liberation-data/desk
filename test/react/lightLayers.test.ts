import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, fromOklch, hex, mix, oklch } from '../contrast.js'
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
    for (const accent of ['#5b57f5', '#2f7ff0', '#0a84ff', '#007aff', '#34c47a', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#84cc16', '#f0b429', '#ffcc00', '#ef6b63', '#e11d48', '#8b5cf6', '#ec4899']) {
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
