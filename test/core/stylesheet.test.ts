// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'

/*
 * Rules the stylesheet keeps across its parts, read from the CSS itself. jsdom draws nothing and matches
 * no media query, so what a media query holds is checked as written, and what the cascade decides outside
 * one is checked through getComputedStyle, which jsdom cascades (custom properties left unresolved).
 */

/** desk.css's parts, in its order (scripts/css.mjs). */
const PARTS = ['tokens', 'windows', 'dock', 'menus', 'controls', 'overlays', 'conversation', 'search', 'setup', 'apps', 'looks']
/** Shipped beside desk.css, never in it (scripts/css.mjs): read after it, held to the same rules. */
const SEPARATE = ['shell']
const sources = [...PARTS, ...SEPARATE].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))

interface Rule {
  part: string
  /** Its place in desk.css, for which of two equal selectors comes later. */
  order: number
  selectors: string[]
  /** The at-rules it sits in, outermost first. */
  at: string[]
  decls: Map<string, string>
}

/** Splits at top-level commas, leaving those inside :is() and the like. */
function splitTop(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean)
}

function parse(from: readonly { part: string; css: string }[] = sources): Rule[] {
  const rules: Rule[] = []
  for (const { part, css } of from) {
    const stack: string[] = []
    let text = ''
    for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
      if (ch === '{') {
        stack.push(text.trim())
        text = ''
      } else if (ch === '}') {
        const prelude = stack.pop() ?? ''
        if (!prelude.startsWith('@')) {
          const decls = new Map<string, string>()
          for (const decl of text.split(';')) {
            const colon = decl.indexOf(':')
            if (colon > 0) decls.set(decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' '))
          }
          rules.push({ part, order: rules.length, selectors: splitTop(prelude), at: [...stack], decls })
        }
        text = ''
      } else text += ch
    }
  }
  return rules
}

const RULES = parse()
const inMedia = (rule: Rule, query: string) => rule.at.some(at => at.startsWith('@media') && at.includes(query))
const REDUCED = 'prefers-reduced-motion: reduce'
const FORCED = 'forced-colors: active'

/** Specificity as [classes, types], counting what is inside :is() and :not() and nothing in :where(). Enough for these selectors, which use no ids. */
function specificity(selector: string): [number, number] {
  const plain = selector.replace(/:where\([^)]*\)/g, '').replace(/:(is|not|has)\(/g, ' (')
  const classes = (plain.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
  const types = (plain.match(/(^|[\s>+~(])[a-z][\w-]*/g) ?? []).length
  return [classes, types]
}
const beats = (a: { selector: string; order: number }, b: { selector: string; order: number }) => {
  const [x, y] = [specificity(a.selector), specificity(b.selector)]
  return x[0] !== y[0] ? x[0] > y[0] : x[1] !== y[1] ? x[1] > y[1] : a.order > b.order
}

describe('reduced motion', () => {
  /** What moves: an animation, or a transition of where or how big something is. */
  const MOVES = /transform|translate|scale|rotate|width|height|margin|left|right|top|bottom|inset/

  it('stops every animation, and every transition that moves, with a later rule for the same selector in the same part', () => {
    const reduced = RULES.filter(rule => inMedia(rule, REDUCED))
    // Later in desk.css: an equal selector before the rule that moves loses to it. In the same part: an app may import
    // only the parts it draws (README), and a stop in a part it left out stops nothing.
    const stopped = (part: string, selector: string, property: string, after: number) =>
      reduced.some(rule => rule.part === part && rule.order > after && rule.selectors.includes(selector) && rule.decls.has(property))
    const missed: string[] = []
    for (const rule of RULES) {
      if (inMedia(rule, REDUCED) || rule.at.some(at => at.startsWith('@keyframes'))) continue
      // A rule that names other keyframes and nothing else takes its duration from one that is stopped.
      const animation = rule.decls.get('animation')
      const transition = rule.decls.get('transition')
      for (const selector of rule.selectors) {
        if (animation && animation !== 'none' && !stopped(rule.part, selector, 'animation', rule.order)) missed.push(`${rule.part}: ${selector} (animation)`)
        if (transition && MOVES.test(transition) && !stopped(rule.part, selector, 'transition', rule.order)) missed.push(`${rule.part}: ${selector} (transition)`)
      }
    }
    expect(missed).toEqual([])
  })
})

describe('a forced palette', () => {
  const forced = RULES.filter(rule => inMedia(rule, FORCED))
  const SYSTEM = /^(Canvas|CanvasText|Highlight|HighlightText|ButtonText|ButtonFace|GrayText|LinkText|Mark|MarkText)$/
  const forcedRule = (selector: string) => forced.find(rule => rule.selectors.includes(selector))

  /*
   * A forced palette takes every background colour and every shadow. These parts are nothing else, so
   * without a system colour of their own they are not drawn at all: a knob that does not show where the
   * switch is, a bar with no progress, a menu with no sign of the row the keys have reached.
   */
  const FILLS = [
    '.desk-toggle[aria-checked] .desk-toggle-knob',
    '.desk-progress i',
    '.desk-window-progress-fill',
    '.desk-tour-progress i',
    '.desk-page-dot[data-current]',
    '.desk-wizard-dot[data-state="now"]',
    '.desk-choice[data-chosen] .desk-choice-mark::after',
    '.desk-typing-dots i',
    '.desk-popup-option[data-active]',
    ':root .desk-menu .desk-menu-item[data-active]',
    '.desk-search-row[data-active]',
    '.desk-table tbody tr[data-selected]',
    '.desk-outline-row:is([data-current], [data-showing])',
    '.desk-sidebar-item[data-current]',
    '.desk-icon-cell[aria-selected="true"] .desk-icon-label',
    '.desk-shell-workspace[aria-current="true"]',
    '.desk-shell-dots > span[data-current]',
    '.desk-shell-dot',
    '.desk-dock-item[data-running]::after',
    '.desk-dock-item[data-focused]::after',
  ]

  it('gives each part that is only a fill a system colour', () => {
    for (const selector of FILLS) expect(forcedRule(selector)?.decls.get('background'), selector).toMatch(SYSTEM)
  })

  it('wins over every other fill of the same part, a look’s included', () => {
    const rivals: Record<string, string> = {
      '.desk-toggle[aria-checked] .desk-toggle-knob': '.desk-toggle-knob',
      ':root .desk-menu .desk-menu-item[data-active]': '.desk-menu-item[data-active]',
      '.desk-wizard-dot[data-state="now"]': '.desk-wizard-dot[data-state="now"]',
      '.desk-choice[data-chosen] .desk-choice-mark::after': '.desk-choice-mark::after',
      '.desk-typing-dots i': '.desk-typing-dots i',
    }
    for (const [selector, part] of Object.entries(rivals)) {
      const mine = forcedRule(selector)
      expect(mine, selector).toBeDefined()
      for (const rule of RULES) {
        if (inMedia(rule, FORCED) || !rule.decls.has('background')) continue
        for (const other of rule.selectors.filter(s => s.endsWith(part))) {
          expect(beats({ selector, order: mine?.order ?? 0 }, { selector: other, order: rule.order }), `${selector} over ${other}`).toBe(true)
        }
      }
    }
  })

  it('gives what has a colour of its own on a highlighted row the highlight’s text, not the palette’s ink on its fill', () => {
    // Each row the palette's highlight fills, as an author colour on something in it names it.
    const ROWS = ['.desk-menu-item[data-active]', '.desk-search-row[data-active]', '.desk-popup-option[data-active]', '.desk-sidebar-item[data-current]', 'tr[data-selected]', '.desk-outline-row']
    const classes = (text: string) => text.match(/\.[\w-]+/g) ?? []
    const missed: string[] = []
    for (const rule of RULES) {
      if (inMedia(rule, FORCED) || !rule.decls.has('color')) continue
      for (const selector of rule.selectors) {
        const row = ROWS.find(row => selector.includes(`${row} `))
        if (!row) continue
        const inside = classes(selector.slice(selector.indexOf(`${row} `) + row.length))
        const covered = forced.some(f => f.decls.get('color') === 'HighlightText' && f.selectors.some(s =>
          s.includes(`${row} `) && inside.every(c => s.includes(c)) && beats({ selector: s, order: f.order }, { selector, order: rule.order })))
        if (!covered) missed.push(selector)
      }
    }
    expect(missed).toEqual([])
  })

  it('draws a minimized window’s dock dot, a ring that was only a shadow, as a border', () => {
    const shadow = RULES.find(rule => !inMedia(rule, FORCED) && rule.selectors.includes('.desk-dock-item[data-minimized]::after'))
    expect(shadow?.decls.get('box-shadow')).toContain('inset')
    const ring = forcedRule('.desk-dock-item[data-minimized]::after')
    expect(ring?.decls.get('border')).toMatch(/solid CanvasText$/)
    expect(ring?.decls.get('box-sizing')).toBe('border-box')
    expect(ring && shadow && ring.order > shadow.order && ring.part === shadow.part).toBe(true)
  })

  it('rings each focus whose only sign was a fill or a shadow, which the palette takes', () => {
    const unringed = RULES.filter(rule => !inMedia(rule, FORCED) && (rule.decls.get('outline') ?? 'none') === 'none' && (rule.decls.has('background') || rule.decls.has('box-shadow')))
      .flatMap(rule => rule.selectors.filter(s => s.endsWith(':focus-visible')))
      .filter(selector => !forcedRule(selector)?.decls.get('outline')?.includes('Highlight'))
    expect(unringed).toEqual([])
  })
})

describe('focus', () => {
  it('is ringed in the accent everywhere, at the contrast the accent is held to', () => {
    for (const rule of RULES) {
      if (inMedia(rule, FORCED) || !rule.selectors.some(s => s.includes(':focus-visible'))) continue
      const outline = rule.decls.get('outline')
      if (outline && outline !== 'none') expect(outline, rule.selectors.join(', ')).toContain('var(--desk-accent)')
    }
  })
})

describe('text on the accent', () => {
  it('is --desk-on-accent, never a literal white a theme with a light accent cannot change', () => {
    const white = /#fff\b|#ffffff\b|rgb\(255 255 255/i
    const literal = RULES.filter(rule => white.test(rule.decls.get('color') ?? '')).flatMap(rule => rule.selectors)
    // The one white kept: Windows' close button on hover, on a red of its own rather than the accent.
    expect(literal).toEqual(['[data-look="windows"] .desk-window .desk-controls .desk-control[data-control="close"]:hover'])
  })
})

describe('an active menu row', () => {
  const root = document.documentElement
  let style: HTMLStyleElement | undefined
  afterEach(() => {
    style?.remove()
    delete root.dataset.look
    document.body.innerHTML = ''
  })

  for (const [look, detail] of [
    ['mac', 'color-mix(in srgb, var(--desk-on-accent) 80%, transparent)'],
    ['gnome', 'var(--desk-muted)'],
    ['windows', 'var(--desk-muted)'],
  ] as const) {
    it(`draws its detail and shortcut ${look === 'mac' ? 'on the accent' : 'muted, on the look’s pale fill'} in the ${look} look`, () => {
      style = document.createElement('style')
      style.textContent = readFileSync('src/css/menus.css', 'utf8') + readFileSync('src/css/looks.css', 'utf8')
      document.head.append(style)
      root.dataset.look = look
      document.body.innerHTML =
        '<div class="desk-menu"><div class="desk-menu-item" data-active><span class="desk-menu-detail"></span><kbd class="desk-menu-shortcut"></kbd></div></div>'
      for (const part of ['.desk-menu-detail', '.desk-menu-shortcut']) {
        expect(getComputedStyle(document.querySelector(part) as Element).color.replace(/\s+/g, ' '), part).toBe(detail)
      }
    })
  }
})

describe('the scheme', () => {
  it('reaches the browser’s own parts through color-scheme: both by default, the chosen one when chosen', () => {
    const tokens = RULES.filter(rule => rule.part === 'tokens' && rule.at.length === 0)
    const scheme = (selector: string) => tokens.find(rule => rule.selectors.includes(selector))?.decls.get('color-scheme')
    expect(scheme(':root')).toBe('light dark')
    expect(scheme(':root[data-theme="light"]')).toBe('light')
    expect(scheme(':root[data-theme="dark"]')).toBe('dark')
  })

  it('is the same dark from the system as from data-theme="dark", every token of it', () => {
    const tokens = RULES.filter(rule => rule.part === 'tokens')
    const system = tokens.find(rule => rule.selectors.includes(':root:not([data-theme="light"])') && inMedia(rule, 'prefers-color-scheme: dark'))
    const chosen = tokens.find(rule => rule.selectors.includes(':root[data-theme="dark"]'))
    // color-scheme apart: by default it is already "light dark", which the system's dark takes.
    const custom = (decls?: Map<string, string>) => [...(decls ?? [])].filter(([name]) => name.startsWith('--'))
    expect(custom(system?.decls).length).toBeGreaterThan(20)
    expect(custom(system?.decls)).toEqual(custom(chosen?.decls))
  })

  it('is dark on GNOME’s shell, which is dark in either theme', () => {
    const shell = RULES.find(rule => rule.part === 'looks' && rule.selectors.includes('[data-look="gnome"] .desk-menubar') && rule.decls.get('--desk-ink') === '#ffffff')
    expect(shell?.selectors).toEqual(['[data-look="gnome"] .desk-menubar', '[data-look="gnome"] .desk-dock', '[data-look="gnome"] .desk-widget[data-front]'])
    expect(shell?.decls.get('color-scheme')).toBe('dark')
  })

  it('gives a field in GNOME’s shell the dark theme’s ground, not the light theme’s white under the shell’s white ink', () => {
    const shell = RULES.find(rule => rule.part === 'looks' && rule.selectors.includes('[data-look="gnome"] .desk-menubar') && rule.decls.get('--desk-ink') === '#ffffff')
    const dark = RULES.find(rule => rule.part === 'tokens' && rule.selectors.includes(':root[data-theme="dark"]'))
    expect(shell?.decls.get('--desk-field-bg')).toBe(dark?.decls.get('--desk-field-bg'))
  })
})

describe('a narrow screen', () => {
  it('stacks the windows with the stage’s own part, so an app without the menu bar still gets it', () => {
    const narrow = RULES.filter(rule => rule.selectors.includes('.desk-stage') && rule.at.some(at => at.includes('max-width')))
    expect(narrow.map(rule => rule.part)).toEqual(['windows'])
  })
})

describe('a declaration', () => {
  /**
   * Each declaration that says again what a rule for the same selector in the same part already said, with nothing
   * between: a rule in that part setting the property to something else, for any selector or in any at-rule, makes
   * the repeat one that wins back over it, so it is not counted.
   */
  function repeats(rules: Rule[]): string[] {
    const seen = new Map<string, { value: string; order: number }>()
    /** For each part and property, the last rule to give it each value. */
    const given = new Map<string, Map<string, number>>()
    const repeated: string[] = []
    for (const rule of rules) {
      for (const [property, value] of rule.decls) {
        const values = given.get(`${rule.part} § ${property}`) ?? new Map<string, number>()
        given.set(`${rule.part} § ${property}`, values)
        for (const selector of rule.selectors) {
          const key = [rule.part, ...rule.at, selector, property].join(' § ')
          const said = seen.get(key)
          const overruled = [...values].some(([other, order]) => other !== value && order > (said?.order ?? Infinity))
          if (said?.value === value && !overruled) repeated.push(`${rule.part}: ${selector} { ${property} }`)
          seen.set(key, { value, order: rule.order })
        }
        values.set(value, rule.order)
      }
    }
    return repeated
  }

  it('is not repeated with the same value for the same selector in the same part, where one rule already says it', () => {
    expect(repeats(RULES)).toEqual([])
  })

  it('may be said again after a rule that says otherwise, which it wins back over', () => {
    const rules = (css: string) => parse([{ part: 'example', css }])
    expect(repeats(rules('.a { color: red } .a { color: red }'))).toEqual(['example: .a { color }'])
    expect(repeats(rules('.a { color: red } .b { color: blue } .a { color: red }'))).toEqual([])
    expect(repeats(rules('.a { color: red } .b { color: blue } .c { color: red } .a { color: red }'))).toEqual([])
    expect(repeats(rules('.a { color: red } @media (forced-colors: active) { .a { color: CanvasText } } .a { color: red }'))).toEqual([])
    expect(repeats(rules('.a { color: red } @media (forced-colors: active) { .a { color: red } }'))).toEqual([])
    expect(repeats(rules('.a { display: -webkit-box; display: flex }'))).toEqual([])
  })
})

describe('keyframes', () => {
  it('are each defined once across the parts', () => {
    const names = sources.flatMap(({ css }) => [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(match => match[1]))
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([])
  })
})
