// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { beats, inMedia, parse, PARTS, SEPARATE, specificity, splitTop, subject, winner } from '../stylesheet.js'
import type { Rule } from '../stylesheet.js'

/*
 * Rules the stylesheet keeps across its parts, read from the CSS itself. jsdom draws nothing and matches
 * no media query, so what a media query holds is checked as written, and what the cascade decides outside
 * one is checked through getComputedStyle, which jsdom cascades (custom properties left unresolved).
 */

const sources = [...PARTS, ...SEPARATE].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))

const RULES = parse(sources)
const REDUCED = 'prefers-reduced-motion: reduce'
const FORCED = 'forced-colors: active'

describe('a selector\'s subject, its last compound', () => {
  it('is what follows the last top-level combinator, leaving those inside brackets and quotes', () => {
    expect(subject('.desk-dock .desk-dock-item[data-over]')).toBe('.desk-dock-item[data-over]')
    expect(subject('.desk-dock>.desk-dock-item')).toBe('.desk-dock-item')
    expect(subject('[data-look="gnome"] .desk-dock-item + .desk-dock-item::after')).toBe('.desk-dock-item::after')
    expect(subject('.desk-dock-item:has(> .desk-dock-icon > .desk-dock-more):hover:not(:disabled)')).toBe('.desk-dock-item:has(> .desk-dock-icon > .desk-dock-more):hover:not(:disabled)')
    expect(subject('.desk-dock-item:is([aria-expanded="true"], [data-menu-open])')).toBe('.desk-dock-item:is([aria-expanded="true"], [data-menu-open])')
    expect(subject('.desk-dock-item[title="a > b ~ c"]')).toBe('.desk-dock-item[title="a > b ~ c"]')
    expect(subject('.desk-dock-item .desk-dock-badge')).toBe('.desk-dock-badge')
  })
})

describe('the specificity the rules are compared by', () => {
  it('counts :is() and :not() as their most specific choice, :where() as nothing, and a pseudo-element as a type', () => {
    expect(specificity('.a::after')).toEqual([1, 1])
    expect(specificity('.a :is(.b, .c)')).toEqual([2, 0])
    expect(specificity('.a:is([x], .b .c)')).toEqual([3, 0])
    expect(specificity('.a:not(.b .c)')).toEqual([3, 0])
    expect(specificity(':where(.a) .b')).toEqual([1, 0])
    expect(specificity(':where(:root:not([x]), .a .b)')).toEqual([0, 0])
  })
})

describe('the rule the cascade picks for an element', () => {
  const element = Object.assign(document.createElement('p'), { className: 'a b' })
  const picked = (css: string) => winner(parse([{ part: 'x', css }]), element, 'color')?.decls.get('color')

  it('is the most specific, else the later, of those that match it and set the property', () => {
    expect(picked('.a.b { color: red } .a { color: blue }')).toBe('red')
    expect(picked('.a { color: red } .b { color: blue }')).toBe('blue')
    expect(picked('.a, p.a.b { color: red } .a.b { color: blue }')).toBe('red')
    expect(picked('.c, .a { color: red } .c.a { color: blue } .a.b { margin: 0 }')).toBe('red')
    expect(picked('.a::after { color: red }')).toBeUndefined()
    expect(picked('.a::-moz-range-thumb { color: red }')).toBeUndefined()
  })
})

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
    '.desk-typing-dots i',
    '.desk-popup-option[data-active]',
    ':root .desk-menu .desk-menu-item[data-active]',
    ':root .desk-menubar-title[aria-expanded="true"]',
    '.desk-menu-separator',
    '.desk-dock-separator',
    '.desk-search-row[data-active]',
    '.desk-table tbody tr[data-selected]',
    '.desk-outline-row:is([data-current], [data-showing])',
    '.desk-sidebar-item[data-current]',
    '.desk-icon-cell[aria-selected="true"] .desk-icon-label',
    '.desk-shell-workspace[aria-current="true"]',
    // A running workspace's mark, beside the hollow one of a workspace not running (desk#475).
    '.desk-shell-workspace[data-state="live"] .desk-shell-mark',
    '.desk-shell-dots > span[data-current]',
    '.desk-shell-dot',
    '.desk-shell-pip::before',
    '.desk-shell-pip[data-current]::before',
    '.desk-dock-item[data-running]::after',
    '.desk-dock-item[data-focused]::after',
    '.desk-split-edge',
    '.desk-tab-indicator',
  ]

  it('gives each part that is only a fill a system colour', () => {
    for (const selector of FILLS) expect(forcedRule(selector)?.decls.get('background'), selector).toMatch(SYSTEM)
  })

  it('fills the current running workspace\'s mark in the highlight\'s text, on its pill in the highlight (desk#475)', () => {
    expect(forcedRule('.desk-shell-workspace[data-state="live"][aria-current="true"] .desk-shell-mark')?.decls.get('background')).toBe('HighlightText')
  })

  it('gives the text on a fill in the highlight the highlight’s text, not the palette’s ink', () => {
    /** Dots and marks: no text on them. */
    const DOTS = ['.desk-tab-indicator', '.desk-dock-item[data-focused]::after', '.desk-wizard-dot[data-state="now"]', '.desk-shell-pip[data-current]::before', '.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip[data-current]::before']
    const highlit = forced.filter(rule => rule.decls.get('background') === 'Highlight')
      .flatMap(rule => rule.selectors.filter(selector => !DOTS.includes(selector)).map(selector => [selector, rule.decls.get('color')]))
    expect(highlit.length).toBeGreaterThan(5)
    for (const [selector, color] of highlit) expect(color, selector).toBe('HighlightText')
  })

  /** The part a selector draws, without its state: the last compound less attributes and pseudo-classes. */
  const bare = (selector: string) => subject(selector).replace(/\[[^\]]*\]|(?<!:):(?!:)[\w-]+(\([^()]*\))?/g, '')
  /** The attributes and pseudo-classes a selector asks for, outside :not(), and those it asks to be without. */
  const wants = (selector: string) => new Set(selector.replace(/:not\([^()]*\)/g, '').match(/\[[\w-]+|(?<!:):(?!:)(?!is\(|where\(|root\b)[\w-]+/g) ?? [])
  const without = (selector: string) => new Set([...selector.matchAll(/:not\(([^()]*)\)/g)].flatMap(m => splitTop(m[1] ?? '')).map(c => c.match(/^\[[\w-]+|^:[\w-]+/)?.[0]))
  /** Two selectors for the same part that can hold at once. */
  const share = (a: string, b: string) => bare(a) === bare(b) && agree(a, b) && agree(b, a) &&
    ![...wants(a)].some(c => without(b).has(c)) && ![...wants(b)].some(c => without(a).has(c))
  /** Whether a forced rule asks for no state the two others do not hold together, and for none they do hold to be absent. */
  const holds = (selector: string, state: Set<string>) =>
    [...wants(selector)].every(c => state.has(c)) && ![...without(selector)].some(c => c !== undefined && state.has(c))

  /*
   * Each forced rule wins over every other rule that sets what it sets on the same part, in any state the two can
   * share: a look's, a hover's, a focus's, a theme's, the part's own plainer rule. A rival that leaves the forced value
   * in place is none: the same value, a colour taken from the parent (which the palette forces), an opacity that still
   * shows the part.
   */
  it('wins over every rule that sets the same on the same part, in any state the two can share', () => {
    const SETS: Record<string, string[]> = {
      background: ['background', 'background-color'],
      color: ['color'],
      border: ['border', 'border-color', 'border-style', 'border-width'],
      'border-color': ['border', 'border-color'],
      'border-top-color': ['border', 'border-top', 'border-color', 'border-top-color'],
      outline: ['outline', 'outline-color', 'outline-style'],
      'outline-color': ['outline', 'outline-color'],
      opacity: ['opacity'],
    }
    /** Left on purpose: under reduced motion the ring breathes instead of turning, and a forced palette draws it, track and arc, in one colour. */
    const LEFT = ['border-color: .desk-spinner-ring', 'border-top-color: .desk-spinner-ring']
    const harmless = (property: string, value: string, mine: string) =>
      value === mine || /^(currentColor|inherit)$/i.test(value) || (property === 'opacity' && value !== '0')
    const missed: string[] = []
    for (const [property, rivalling] of Object.entries(SETS)) {
      const mine = forced.filter(rule => rule.decls.has(property))
        .flatMap(rule => rule.selectors.flatMap(choices).map(selector => ({ selector, order: rule.order, value: rule.decls.get(property) ?? '' })))
      for (const rule of RULES) {
        if (inMedia(rule, FORCED) || rule.at.some(at => at.startsWith('@keyframes'))) continue
        const values = rivalling.filter(p => rule.decls.has(p))
        if (!values.length) continue
        for (const selector of rule.selectors.flatMap(choices)) {
          const shared = mine.filter(f => share(f.selector, selector) && !values.every(p => harmless(property, rule.decls.get(p) ?? '', f.value)))
          // In each state a forced rule shares with the rival, one that holds there must win: a forced :hover that wins
          // leaves the rival in place when the part is not hovered.
          const rival = { selector, order: rule.order }
          const lost = shared.some(f => {
            const state = new Set([...wants(f.selector), ...wants(selector)])
            return !mine.some(g => share(g.selector, selector) && share(g.selector, f.selector) && beats(g, rival) && holds(g.selector, state))
          })
          if (lost) missed.push(`${property}: ${selector}`)
        }
      }
    }
    expect(missed.filter(miss => !LEFT.includes(miss))).toEqual([])
    expect(LEFT.filter(left => !missed.includes(left))).toEqual([])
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

  /*
   * Behind each line of text the palette forces, Chrome draws a backplate in Canvas, and a dark palette's HighlightText
   * is its Canvas: the name on a part filled in the highlight would be a block of the ground. So each such part leaves
   * the palette (forced-color-adjust: none), which then forces nothing on it or in it: every colour of its own that the
   * part or something in it has is the palette's, by a forced rule that wins in each state the two share; or what has no
   * text returns to the palette.
   */
  /** What is drawn inside each part a forced rule fills in the highlight, from its markup (src/react, src/shell). */
  const INSIDE: Record<string, string[]> = {
    '.desk-page-dot': [],
    '.desk-popup-option': ['.desk-popup-check', '.desk-popup-icon', '.desk-popup-text', '.desk-popup-label', '.desk-help'],
    '.desk-menu-item': ['.desk-menu-check', '.desk-menu-label', '.desk-menu-detail', '.desk-menu-shortcut'],
    '.desk-menubar-title': ['.desk-menubar-text', '.desk-menubar-badge'],
    '.desk-search-row': ['.desk-search-icon', '.desk-search-text', '.desk-search-title', '.desk-search-subtitle', '.desk-search-kind'],
    tr: ['td'],
    '.desk-outline-row': ['.desk-outline-label'],
    '.desk-sidebar-item': ['.desk-sidebar-icon', '.desk-sidebar-label', '.desk-sidebar-badge'],
    // A folded heading holding the chosen item (desk#513).
    '.desk-sidebar-fold': ['.desk-sidebar-fold-label', '.desk-sidebar-summary', '.desk-disclosure-caret'],
    '.desk-icon-label': [],
    '.desk-shell-workspace': ['.desk-shell-mark'],
    '.desk-token': ['.desk-token-mark', '.desk-token-label', '.desk-chip-remove'],
    // A tab bar's current place (desk#617).
    '.desk-tab-bar-item': ['.desk-tab-bar-icon', '.desk-tab-bar-label', '.desk-tab-bar-badge'],
    // A List's row whose page is showing (desk#616): facts are never selected.
    '.desk-list-row': ['.desk-list-leading', '.desk-list-main', '.desk-list-text', '.desk-list-title', '.desk-list-subtitle', '.desk-list-detail', '.desk-list-trailing', '.desk-list-chevron'],
  }
  /** A property drawn in a colour; and the one a forced rule overrides it by, a longhand by its shorthand. */
  const COLOURED = /^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|text-decoration(-color)?|caret-color|accent-color)$/
  const group = (property: string) => property.replace(/^(background|border|text-decoration).*/, '$1').replace(/-color$/, '')
  /** A colour of the author's, which a part out of the palette draws as written. */
  const AUTHORED = /var\(|rgba?\(|hsla?\(|#[\da-f]{3}|color-mix|\b(white|black)\b/i
  const COMBINATOR = /\s*[\s>+~]\s*(?![^(]*\))/

  function backplate(rules: Rule[]): { checked: number; missed: string[] } {
    const forcedRules = rules.filter(rule => inMedia(rule, FORCED))
    const mine = forcedRules.flatMap(rule => rule.selectors.flatMap(choices).map(selector => ({ selector, order: rule.order, decls: rule.decls })))
    const missed: string[] = []
    let checked = 0
    for (const rule of forcedRules.filter(rule => rule.decls.get('background') === 'Highlight' && rule.decls.get('color') === 'HighlightText')) {
      for (const part of rule.selectors.flatMap(choices)) {
        if (rule.decls.get('forced-color-adjust') !== 'none') missed.push(`${part}: left in the palette`)
        const base = bare(part)
        const inside = INSIDE[base]
        if (!inside) {
          missed.push(`${part}: what is inside it is not listed`)
          continue
        }
        // What an app puts in it, which no rule here names: in the highlight's text, and its lines with it (less what a
        // :where() gives back to the palette).
        const net = mine.some(f => subject(f.selector).replace(/:where\(.*\)$/, '') === '*' && !AUTHORED.test(f.decls.get('color') ?? 'var(') &&
          f.selector.split(COMBINATOR).slice(0, -1).some(compound => bare(compound) === base && share(compound, part) && holds(compound, new Set(wants(part)))))
        if (inside.length && !net) missed.push(`${part} › *: an app’s colour`)
        for (const other of rules) {
          if (inMedia(other, FORCED) || other.at.some(at => at.startsWith('@keyframes'))) continue
          const coloured = [...other.decls].filter(([property, value]) => COLOURED.test(property) && AUTHORED.test(value)).map(([property]) => property)
          if (!coloured.length) continue
          for (const selector of other.selectors.flatMap(choices)) {
            const head = selector.split(COMBINATOR).slice(0, -1)
            const own = share(part, selector)
            // Inside: a part listed in it, under the part in a state it can share, or under nothing that names it.
            const at = head.find(compound => bare(compound) === base)
            const within = !own && inside.includes(bare(selector)) && (at === undefined || share(at, part))
            if (!own && !within) continue
            const state = new Set([...wants(part), ...wants(own ? selector : (at ?? ''))])
            const rival = { selector, order: other.order }
            for (const property of coloured) {
              checked++
              const covered = mine.some(f => {
                const sets = [...f.decls].some(([p, value]) => COLOURED.test(p) && group(p) === group(property) && !AUTHORED.test(value))
                if (own) return sets && share(f.selector, selector) && share(f.selector, part) && holds(f.selector, state) && beats(f, rival)
                if (bare(f.selector) !== bare(selector)) return false
                const fAt = f.selector.split(COMBINATOR).slice(0, -1).find(compound => bare(compound) === base)
                if (fAt === undefined || !share(fAt, part) || !holds(fAt, state)) return false
                return f.decls.get('forced-color-adjust') === 'auto' || (sets && beats(f, rival))
              })
              if (!covered) missed.push(`${part} › ${selector} { ${property} }`)
            }
          }
        }
      }
    }
    return { checked, missed }
  }

  it('takes each part filled in the highlight out of the palette’s backplate, and draws all in it in the palette’s colours', () => {
    const { checked, missed } = backplate(RULES)
    expect(missed).toEqual([])
    expect(checked).toBeGreaterThan(100)
  })

  it('finds a highlighted part left in the palette, and a colour of its own on it or in it', () => {
    const rules = (css: string) => parse([{ part: 'example', css }])
    const fill = '.desk-sidebar-item[data-current] { background: Highlight; color: HighlightText; forced-color-adjust: none } .desk-sidebar-item[data-current] * { color: HighlightText }'
    const forcedCss = (css: string) => `@media (forced-colors: active) { ${css} }`
    expect(backplate(rules(forcedCss('.desk-sidebar-item[data-current] { background: Highlight; color: HighlightText }'))).missed)
      .toEqual(['.desk-sidebar-item[data-current]: left in the palette', '.desk-sidebar-item[data-current] › *: an app’s colour'])
    expect(backplate(rules(forcedCss('.desk-thing[data-current] { background: Highlight; color: HighlightText; forced-color-adjust: none }'))).missed)
      .toEqual(['.desk-thing[data-current]: what is inside it is not listed'])
    // A badge's own fill, a ring in the accent: each needs a forced rule that wins.
    const badge = '.desk-sidebar-badge { background: rgb(0 0 0 / 12%) } .desk-sidebar-item:focus-visible { outline: 2px solid var(--desk-accent) }'
    expect(backplate(rules(badge + forcedCss(fill))).missed).toEqual([
      '.desk-sidebar-item[data-current] › .desk-sidebar-badge { background }',
      '.desk-sidebar-item[data-current] › .desk-sidebar-item:focus-visible { outline }',
    ])
    const covered = '.desk-sidebar-item[data-current] .desk-sidebar-badge { background: none } .desk-sidebar-item[data-current]:focus-visible { outline-color: HighlightText }'
    expect(backplate(rules(badge + forcedCss(fill + covered))).missed).toEqual([])
    // A rival after it at the same weight wins over it; one for another state does not hold in this one.
    expect(backplate(rules(forcedCss(fill + covered) + '.desk-sidebar-item[data-current] .desk-sidebar-badge { background: rgb(0 0 0 / 12%) }')).missed)
      .toEqual(['.desk-sidebar-item[data-current] › .desk-sidebar-item[data-current] .desk-sidebar-badge { background }'])
    expect(backplate(rules(badge + forcedCss(fill + covered.replace('[data-current] .desk-sidebar-badge', '[data-current]:hover .desk-sidebar-badge')))).missed)
      .toEqual(['.desk-sidebar-item[data-current] › .desk-sidebar-badge { background }'])
    // What has no text may return to the palette instead.
    expect(backplate(rules(badge + forcedCss(fill + '.desk-sidebar-item[data-current]:focus-visible { outline-color: HighlightText } .desk-sidebar-item[data-current] .desk-sidebar-badge { forced-color-adjust: auto }'))).missed).toEqual([])
    // The stylesheet itself, each part put back in the palette: every one of them is found.
    const parts = RULES.filter(rule => inMedia(rule, FORCED) && rule.decls.get('background') === 'Highlight' && rule.decls.get('color') === 'HighlightText').flatMap(rule => rule.selectors.flatMap(choices))
    const restored = parse(sources.map(({ part, css }) => ({ part, css: css.replaceAll('forced-color-adjust: none', 'forced-color-adjust: auto') })))
    expect(backplate(restored).missed.filter(miss => miss.endsWith(': left in the palette'))).toHaveLength(parts.length)
  })

  /*
   * A cell holds whatever an app puts in it. Out of the palette, what has a fill or a ring of its own would draw it as
   * written, with the row's HighlightText for its text: a chip or a button in a selected row in a light palette is a
   * white box with white text. So these go back to the palette, which draws them as it does anywhere, and the row's
   * colours stay off them and what is in them. An app's plain text in the cell keeps the row's colours. A selected List
   * row the same, by the same rule (desk#614): it put back only buttons and fields, and coloured them and what was in
   * them in HighlightText, a button's label blank on ButtonFace, and a chip was a white box with white text.
   */
  it('gives back to the palette each control an app puts in a selected row, with what is in it', () => {
    const CONTROLS: Record<string, string> = {
      button: '<button><span>Label</span></button>',
      input: '<input>',
      select: '<select><option>A</option></select>',
      textarea: '<textarea></textarea>',
      '.desk-chip': '<span class="desk-chip">A<button class="desk-chip-remove"></button></span>',
      '.desk-segmented': '<div class="desk-segmented"><button class="desk-segment">A</button><span class="desk-segment-thumb"></span></div>',
      '.desk-progress': '<div class="desk-progress"><i></i></div>',
      '.desk-spinner-ring': '<span class="desk-spinner-ring"></span>',
    }
    const ROWS: Record<string, string> = {
      table: '<table class="desk-table"><tbody><tr data-selected><td>#</td></tr></tbody></table>',
      list: '<div class="desk-list-row" data-selected><span class="desk-list-main">#</span></div>',
    }
    const mine = forced.flatMap(rule => rule.selectors.filter(s => /^(:is\([^)]*)?(\.desk-table tbody tr|\.desk-list-row)\[data-selected\]/.test(s)).map(selector => ({ selector, back: rule.decls.get('forced-color-adjust') === 'auto' })))
    const missed: string[] = []
    try {
      for (const [where, row] of Object.entries(ROWS))
        for (const [control, markup] of Object.entries(CONTROLS)) {
          document.body.innerHTML = row.replace('#', `<span class="app">Text</span>${markup}`)
          const part = document.querySelector('.app')!.nextElementSibling as Element
          if (!mine.some(f => f.back && part.matches(f.selector))) missed.push(`${where} ${control}: left out of the palette`)
          for (const el of [part, ...part.querySelectorAll('*')]) {
            const coloured = mine.find(f => !f.back && el.matches(f.selector))
            if (coloured) missed.push(`${where} ${control} › ${el.tagName.toLowerCase()}${el.className ? `.${el.className}` : ''}: ${coloured.selector}`)
          }
          const app = document.querySelector('.app') as Element
          if (!mine.some(f => !f.back && app.matches(f.selector))) missed.push(`${where} ${control}: the app’s text is no longer in the row’s colours`)
        }
    } finally {
      document.body.innerHTML = ''
    }
    expect(missed).toEqual([])
  })

  /*
   * A selected List row that opens something is itself a <button> (or a link): the row being one must not count as a
   * control round what is in it, or an app's words in it keep a colour of their own on the highlight. A chip there, a
   * badge, still goes back to the palette.
   */
  it('keeps an app’s words in the row’s colours in a selected List row that is a button or a link', () => {
    const mine = forced.flatMap(rule => rule.selectors.filter(s => /^(:is\([^)]*)?(\.desk-table tbody tr|\.desk-list-row)\[data-selected\]/.test(s)).map(selector => ({ selector, back: rule.decls.get('forced-color-adjust') === 'auto' })))
    const missed: string[] = []
    try {
      for (const tag of ['button', 'a']) {
        document.body.innerHTML = `<${tag} class="desk-list-row" data-selected data-opens><span class="desk-list-main"><span class="desk-list-text"><span class="app">Text</span></span><span class="desk-list-trailing"><span class="desk-chip">A</span></span></span></${tag}>`
        const app = document.querySelector('.app') as Element
        if (!mine.some(f => !f.back && app.matches(f.selector))) missed.push(`${tag} row: the app’s text is not in the row’s colours`)
        const chip = document.querySelector('.desk-chip') as Element
        if (!mine.some(f => f.back && chip.matches(f.selector))) missed.push(`${tag} row: a chip is left out of the palette`)
        if (mine.some(f => !f.back && chip.matches(f.selector))) missed.push(`${tag} row: a chip takes the row’s colours`)
      }
    } finally {
      document.body.innerHTML = ''
    }
    expect(missed).toEqual([])
  })

  /*
   * A selected token is in the highlight itself, out of the palette, and so is all of it: its × too. Back in the palette
   * on a selected row, as a button, the × in the token's HighlightText was drawn on the Canvas plate the palette puts
   * behind text, which is the same colour: a blank block where the × was.
   */
  it('keeps all of a selected token out of the palette on a selected row, its × too', () => {
    const back = forced.flatMap(rule => rule.decls.get('forced-color-adjust') === 'auto' ? rule.selectors : [])
    const token = '<span class="desk-chip desk-token" data-selected><span class="desk-token-label">A</span><button type="button" class="desk-chip-remove desk-token-remove"><span aria-hidden="true">×</span></button></span>'
    const missed: string[] = []
    try {
      for (const row of ['<div class="desk-list-row" data-selected>#</div>', '<table class="desk-table"><tbody><tr data-selected><td>#</td></tr></tbody></table>']) {
        document.body.innerHTML = row.replace('#', token)
        for (const el of document.querySelectorAll('.desk-token, .desk-token *')) {
          const by = back.find(selector => el.matches(selector))
          if (by) missed.push(`${el.className || el.tagName.toLowerCase()} in ${row.slice(1, 20)}: ${by}`)
        }
      }
    } finally {
      document.body.innerHTML = ''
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

  it('keeps the split edge’s hairline in every state that fills it', () => {
    const mine = forcedRule('.desk-split-edge')
    // A strip left empty (a fixed split's gap, a fold's hinge; desk#613) fills nothing, and stays empty.
    const fills = RULES.filter(rule => !inMedia(rule, FORCED) && rule.decls.has('background') && rule.decls.get('background') !== 'none')
      .flatMap(rule => rule.selectors.filter(s => /\.desk-split-edge(:[\w-]+)?$/.test(s)).map(selector => ({ selector, order: rule.order })))
    expect(fills.length).toBeGreaterThan(1)
    for (const fill of fills) {
      expect(mine?.selectors, fill.selector).toContain(fill.selector)
      expect(mine && mine.order > fill.order, fill.selector).toBe(true)
    }
  })

  it('keeps a CanvasText line over a fixed split’s gap, whose panes are both Canvas there (desk#613)', () => {
    const line = forcedRule('.desk-split[data-gap] > .desk-split-edge::after')
    expect(line?.decls.get('content')).toBe('""')
    expect(line?.decls.get('background')).toBe('CanvasText')
    expect(line?.decls.get('width')).toBe('1px')
    expect(forcedRule('.desk-split[data-orientation="vertical"][data-gap] > .desk-split-edge::after')?.decls.get('height')).toBe('1px')
  })

  it('marks the key window, whose only sign was its border’s colour, in the highlight in every look', () => {
    const borders = RULES.filter(rule => !inMedia(rule, FORCED) && rule.decls.has('border-color'))
      .flatMap(rule => rule.selectors.filter(s => s.endsWith('.desk-window[data-focused]')).map(selector => ({ selector, rule })))
    expect(borders.length).toBeGreaterThan(1)
    for (const { selector, rule } of borders) {
      const mine = forced.find(f => f.part === rule.part && f.decls.get('border-color') === 'Highlight' &&
        f.selectors.some(s => s.endsWith('.desk-window[data-focused]') && beats({ selector: s, order: f.order }, { selector, order: rule.order })))
      expect(mine, selector).toBeDefined()
    }
  })

  it('keeps a spinner’s arc apart from its track, which the palette draws in one colour (#582)', () => {
    const spinners = RULES.filter(rule => !inMedia(rule, FORCED) && /\bdesk-spin\b/.test(rule.decls.get('animation') ?? ''))
    expect(spinners.length).toBeGreaterThan(1)
    for (const spinner of spinners) {
      for (const selector of spinner.selectors) {
        const mine = forced.find(f => f.part === spinner.part && f.order > spinner.order && f.selectors.includes(selector))
        expect({ track: mine?.decls.get('border-color'), arc: mine?.decls.get('border-top-color') }, selector).toEqual({ track: 'Canvas', arc: 'CanvasText' })
        // The shorthand first: after the arc's own colour it would paint the arc in the track's.
        const names = [...(mine?.decls.keys() ?? [])]
        expect(names.indexOf('border-color'), selector).toBeLessThan(names.indexOf('border-top-color'))
      }
    }
  })

  it('draws an overview tile’s note, a tile with no picture, on Canvas', () => {
    expect(forcedRule('.desk-overview-note')?.decls.get('background')).toBe('Canvas')
  })

  it('shows the marks in the Mac look’s window controls, which are dots of colour until the pointer arrives', () => {
    const mine = forcedRule('.desk-control-glyph')
    expect(mine?.decls.get('opacity')).toBe('1')
    // The button's text: an SVG keeps the mark's own colour, which may be the palette's ground.
    expect(mine?.decls.get('color')).toBe('ButtonText')
    for (const rule of RULES) {
      if (inMedia(rule, FORCED) || rule.decls.get('opacity') !== '0') continue
      for (const other of rule.selectors.filter(s => s.endsWith('.desk-control-glyph'))) {
        expect(beats({ selector: '.desk-control-glyph', order: mine?.order ?? 0 }, { selector: other, order: rule.order }), other).toBe(true)
      }
    }
  })

  /*
   * Every part the stylesheet gives a fill or a shadow, read from the CSS: each is drawn some other way under a
   * forced palette, or kept on purpose. Drawn: a forced rule for the same part, or a border or outline of its own
   * (a state's border or outline only on the state's own rule, since the part's border is there either way).
   * What is left needs a reason here; a new part that is only a fill fails until it has one or a forced rule.
   */
  const KEPT: Record<string, string[]> = {
    'a ground, a scrim or a surface: what is on it is drawn': [
      '.desk-stage', '.desk-app-frame-page', '.desk-sheet-scrim', '.desk-alert-scrim', '.desk-inputbar-scrim', '.desk-search-scrim',
      '.desk-window[data-mode="floating"]', '.desk-widget[data-front]', '.desk-widget[data-front] > .desk-widget-surface', '.desk-segmented',
      '.desk-dock-preview > span', '.desk-shell', '.desk-shell[data-menu-open]::before', '.desk-shell[data-stack-open]::before', '.desk-shell[data-dock-hover]::before', '.desk-shell[data-overview-over]::before', '.desk-shell:has(> .desk-shell-menubar)::after', '.desk-overview-fog', '.desk-overview-shadow',
      // The wallpaper under the apps' own picture, which forced colours leave under the opaque menus and panels.
      '.desk-shell[data-draws-wallpaper] .desk-shell-backdrop',
      // The assistant's sign over a page with no Desk window: its label and Stop on the surface, the frame round them.
      '.desk-assist-frame > .desk-assist-sign',
      // The recessed ground under a source list and behind cards (desk#391): its rows and cards are drawn.
      '.desk-sidebar', '.desk-pane-body[data-recessed]', '.desk-recessed',
      '.desk-pane:has(> .desk-pane-body[data-recessed]) > .desk-pull > .desk-pull-mark',
      // A large title over a recessed pane stands on the recess, as the list does (desk#609): its words are drawn.
      '.desk-pane:has(> .desk-pane-body[data-recessed]) > .desk-pane-header > .desk-pane-title[data-large]',
      // The bands a bare window leaves under a phone's notch and home bar (#608), in its surface, dimmed under a sheet.
      '.desk-stage[data-layout="fullscreen"]:has(> .desk-window[data-bare]:not([data-hidden]))',
      '.desk-stage[data-layout="fullscreen"]:has(> .desk-window[data-bare]:not([data-hidden]) > .desk-sheet-scrim:not([data-level="desk"]))',
      '.desk-stage[data-layout="fullscreen"]:has(> .desk-window[data-bare]:not([data-hidden]) > .desk-sheet-scrim:not([data-level="desk"]) ~ .desk-sheet-scrim:not([data-level="desk"]))',
    ],
    'glass only outside a forced palette, which keeps the opaque surface (its rule sits in (forced-colors: none))': [
      '.desk-shell[data-frost] :is(.desk-menu, .desk-stack)',
    ],
    'text or a glyph on it, which the palette draws': [
      '.desk-overview-note strong',
      '.desk-button[data-intent="default"]', '.desk-button[data-intent="destructive"]', '.desk-button[data-intent="tinted"]', '.desk-tab-badge', '.desk-sidebar-badge', '.desk-icon-badge', '.desk-thread-jump', '.desk-wizard-error',
      '.desk-task[data-state="done"] .desk-task-mark', '.desk-task[data-state="failed"] .desk-task-mark',
    ],
    'a window control: its mark is drawn (a forced rule on .desk-control-glyph)': [
      '.desk-control', '[data-look="gnome"] .desk-window .desk-control[data-control]',
      '.desk-window[data-focused] .desk-control[data-control="close"]', '.desk-window[data-focused] .desk-control[data-control="minimize"]',
      '.desk-window[data-focused] .desk-control[data-control="mode"]',
      // The host window's, in the menu bar that is its frame (#303): the same controls.
      '[data-look="gnome"] .desk-menubar-window .desk-control[data-control]',
      '.desk-menubar-window[data-focused] .desk-control[data-control="close"]', '.desk-menubar-window[data-focused] .desk-control[data-control="minimize"]',
      '.desk-menubar-window[data-focused] .desk-control[data-control="mode"]',
    ],
    'its state shown by another part: the knob, the mark, the open menu or popover, the side, the highlighted row or label': [
      '.desk-toggle[aria-checked="true"]', '.desk-choice[data-chosen]', '.desk-infotip[data-open]',
      '.desk-message[data-mine] .desk-bubble', '.desk-icon-cell[aria-selected="true"] .desk-icon-glyph',
    ],
    'a progress bar’s track: the fill says how far, and a count or the list beside it says of what': [
      '.desk-progress', '.desk-window-progress-track', '.desk-tour-progress',
    ],
    'a ground with an edge of its own, under reduced motion only': ['.desk-pull-mark > .desk-spinner'],
    'decorative beside text, or a drop’s marks, left so on purpose': [
      '.desk-page-dot', '.desk-wizard-dot', '.desk-wizard-dot[data-state="done"]',
      '.desk-dock-item[data-desk-drop][data-ready]', '.desk-dock-item[data-desk-drop][data-over]',
      '.desk-dock:not([data-side="bottom"]) .desk-dock-item[data-desk-drop][data-over]',
    ],
  }

  /** What is left of a fill or a shadow that draws nothing new: none, transparent, inherit. */
  const NO_FILL = /^(none|transparent|inherit)$/
  const fillCandidates = () => {
    const filled = new Set<string>()
    for (const rule of RULES) {
      if (inMedia(rule, FORCED) || rule.at.some(at => at.startsWith('@keyframes'))) continue
      if (!['background', 'background-color', 'box-shadow'].some(p => rule.decls.has(p) && !NO_FILL.test(rule.decls.get(p) ?? ''))) continue
      // A hover is passing, and a focus is held to its ring above.
      for (const selector of rule.selectors) if (!/:(hover|active|focus|focus-visible)\b/.test(selector)) filled.add(selector)
    }
    return filled
  }
  /** The last compound, without what :not() leaves out; :is() read as each of its choices. */
  const subject = (selector: string) => selector.split(/\s*[\s>+~]\s*(?![^(]*\))/).pop()?.replace(/:not\([^()]*\)/g, '') ?? ''
  const choices = (selector: string): string[] => {
    const is = selector.match(/:is\(([^()]*)\)/)
    return is ? splitTop(is[1] ?? '').flatMap(choice => choices(selector.replace(is[0], choice))) : [selector]
  }
  /** A forced rule that draws, or keeps a part's own colours: one that only clears a fill, or gives a part back to the palette, does not. */
  const forcedChoices = forced.filter(rule => [...rule.decls].some(([property, value]) => (property === 'forced-color-adjust' ? value === 'none' : !NO_FILL.test(value))))
    .flatMap(rule => rule.selectors.flatMap(choices))
  /** The attribute values a selector asks for, outside :not(): one asking another value of the same is another state. */
  const asks = (selector: string) => new Map([...selector.replace(/:not\([^()]*\)/g, '').matchAll(/\[([\w-]+)="([^"]*)"\]/g)].map(m => [m[1], m[2]]))
  const agree = (a: string, b: string) => [...asks(a)].every(([name, value]) => (asks(b).get(name) ?? value) === value)
  const drawnByForced = (selector: string) => forcedChoices.some(f => subject(f) === subject(selector) && agree(f, selector))
  /** A border or an outline that draws a line, which the palette keeps in its own colour. */
  const lined = new Set(RULES.filter(rule => !inMedia(rule, FORCED) && rule.at.length === 0 && [...rule.decls].some(([property, value]) =>
    /^(border|outline)(-(top|right|bottom|left|width|style))?$/.test(property) && !/^(0|none)\b/.test(value))).flatMap(rule => rule.selectors))
  const isState = (selector: string) => selector.split(' ').some(compound => !/^(\[data-(look|theme)|:root)/.test(compound) && /\[|::/.test(compound))
  const drawn = (selector: string) => drawnByForced(selector) || lined.has(selector) ||
    (!isState(selector) && lined.has(subject(selector).match(/^\.[\w-]+/)?.[0] ?? ''))

  it('draws every part with a fill or a shadow some other way, or keeps it so for a reason', () => {
    const kept = Object.values(KEPT).flat()
    expect([...fillCandidates()].filter(selector => !drawn(selector) && !kept.includes(selector))).toEqual([])
  })

  it('keeps no reason for a part that no longer needs one', () => {
    const candidates = fillCandidates()
    expect(Object.values(KEPT).flat().filter(selector => !candidates.has(selector) || drawn(selector))).toEqual([])
  })

  it('rings each focus whose only sign was a fill or a shadow, which the palette takes', () => {
    const unringed = RULES.filter(rule => !inMedia(rule, FORCED) && (rule.decls.get('outline') ?? 'none') === 'none' && (rule.decls.has('background') || rule.decls.has('box-shadow')))
      .flatMap(rule => rule.selectors.filter(s => s.endsWith(':focus-visible')))
      .filter(selector => !forced.some(rule => rule.selectors.some(s => s === selector || s === `:root ${selector}`) && rule.decls.get('outline')?.includes('Highlight')))
    expect(unringed).toEqual([])
  })

  it('marks each disabled part some way the palette keeps: dimmed, or in its GrayText', () => {
    const states = RULES.filter(rule => !inMedia(rule, FORCED)).flatMap(rule => rule.selectors).filter(s => /:disabled|\[(aria|data)-disabled/.test(subject(s)))
    expect(states.length).toBeGreaterThan(5)
    // Dimmed by its own rule or (a row whose label alone dims) by one for what is in it; else, under a forced palette, GrayText.
    const dimmed = (selector: string) => RULES.some(rule => !inMedia(rule, FORCED) && Number(rule.decls.get('opacity') ?? 1) < 1 &&
      rule.selectors.some(s => s === selector || s.startsWith(`${selector} `)))
    const grey = (selector: string) => forced.some(rule => rule.selectors.includes(selector) && rule.decls.get('color') === 'GrayText')
    expect(states.filter(selector => !dimmed(selector) && !grey(selector))).toEqual([])
    // A menu row's text, dimmed, is a faint CanvasText under the palette: its GrayText reads as disabled.
    expect(grey('.desk-menu-item[aria-disabled="true"]')).toBe(true)
    // So is a pop-up's disabled option, and the reason under it (desk#473).
    expect(grey('.desk-popup-option[aria-disabled]')).toBe(true)
    expect(grey('.desk-popup-option[aria-disabled] .desk-help')).toBe(true)
  })

  it('dims nothing in a disabled row the palette undims: its parts, as the row, are GrayText in full (desk#475)', () => {
    // A row the palette shows in GrayText at full opacity; then what in it is dimmed by a rule of its own is undimmed too.
    const undimmed = (selector: string) => forced.some(rule => rule.selectors.includes(selector) && rule.decls.get('opacity') === '1')
    const rows = forced.filter(rule => rule.decls.get('opacity') === '1').flatMap(rule => rule.selectors)
    const parts = RULES.filter(rule => !inMedia(rule, FORCED) && Number(rule.decls.get('opacity') ?? 1) < 1).flatMap(rule => rule.selectors)
      .filter(selector => rows.some(row => selector.startsWith(`${row} `)))
    expect(parts.length).toBeGreaterThan(2)
    expect(parts.filter(part => !undimmed(part))).toEqual([])
  })
})

describe('focus', () => {
  it('is ringed in the focus ring everywhere, at the contrast it is held to (test/react/lightLayers.test.ts)', () => {
    for (const rule of RULES) {
      if (inMedia(rule, FORCED) || !rule.selectors.some(s => s.includes(':focus-visible'))) continue
      const outline = rule.decls.get('outline')
      // A text field's is on its own edge, with an outline only for forced colours (test/react/fieldFocus.test.ts).
      if (outline === '2px solid transparent') expect(rule.decls.get('border-color'), rule.selectors.join(', ')).toBe('var(--desk-focus-ring)')
      // A menu bar title's is on the bar's glass, where no accent's ring holds 3:1: the bar's ink (desk#418).
      else if (outline && outline !== 'none') expect(outline, rule.selectors.join(', ')).toContain(rule.selectors.join() === '.desk-menubar-title:focus-visible' ? 'var(--desk-ink)' : 'var(--desk-focus-ring)')
    }
  })
})

describe('text on the accent', () => {
  it('is --desk-on-accent, never a literal white a theme with a light accent cannot change', () => {
    const white = /#fff\b|#ffffff\b|rgb\(255 255 255/i
    const literal = RULES.filter(rule => white.test(rule.decls.get('color') ?? '')).flatMap(rule => rule.selectors)
    // The one white kept: Windows' close button on hover, on a red of its own rather than the accent, in a window's
    // title bar and in a menu bar that is the host window's frame.
    expect(literal).toEqual([
      '[data-look="windows"] .desk-window .desk-controls .desk-control[data-control="close"]:hover',
      '[data-look="windows"] .desk-menubar-window .desk-controls .desk-control[data-control="close"]:hover',
    ])
  })
})

describe('an open menu of the menu bar', () => {
  const placing = RULES.filter(rule => rule.selectors.some(selector => subject(selector) === '.desk-menu'))

  it('is placed from the line’s start and end, never the page’s left and right, so it is mirrored right to left (desk#605)', () => {
    const physical = placing.filter(rule => ['left', 'right'].some(side => rule.decls.has(side))).flatMap(rule => rule.selectors)
    expect(physical).toEqual([])
    const set = (selector: string, property: string) => placing.find(rule => rule.selectors.includes(selector))?.decls.get(property)
    // From its title's start; a status menu, at the line's far end, from its title's end.
    expect(set('.desk-menubar .desk-menu', 'inset-inline-start')).toBe('0')
    expect(set('.desk-menubar-slot[data-align="end"] .desk-menu', 'inset-inline-start')).toBe('auto')
    expect(set('.desk-menubar-slot[data-align="end"] .desk-menu', 'inset-inline-end')).toBe('0')
  })

  it('keeps a row’s shortcut off its label on the label’s side, right to left too (desk#605)', () => {
    const shortcut = RULES.find(rule => rule.selectors.includes('.desk-menu-shortcut') && rule.decls.has('font-family'))!
    expect(shortcut.decls.get('margin-inline-start')).toBe('18px')
    expect(shortcut.decls.has('margin-left')).toBe(false)
  })

  it('lays out its rows from the line’s start: no part of a row, heading or rule is spaced from a physical side (desk#605)', () => {
    // A `padding` of four sides with its left and right apart keeps them where they are right to left: a row's mark
    // then sat 6px further in than left to right, and a heading 20px out past the labels it heads.
    const PARTS = ['.desk-menu-item', '.desk-menu-check', '.desk-menu-label', '.desk-menu-detail', '.desk-menu-shortcut', '.desk-menu-separator', '.desk-menu-header']
    const PHYSICAL = ['left', 'right', 'padding-left', 'padding-right', 'margin-left', 'margin-right', 'border-left', 'border-right']
    const sided = (value: string) => {
      const [top, right = top, , left = right] = value.trim().split(/\s+(?![^(]*\))/)
      return left !== right
    }
    const physical = RULES.filter(rule => rule.selectors.some(selector => PARTS.some(part => subject(selector).startsWith(part))))
      .flatMap(rule => [...rule.decls].filter(([property, value]) =>
        PHYSICAL.includes(property) || (['padding', 'margin'].includes(property) && sided(value)) || (property === 'text-align' && /left|right/.test(value)))
        .map(([property, value]) => `${rule.selectors.join(', ')} { ${property}: ${value} }`))
    expect(physical).toEqual([])
  })

  it('is held at the line\'s start only in a menu bar, so a `.desk-menu` elsewhere keeps its own left and top (desk#605)', () => {
    // A context menu is a `.desk-menu` too, in the body, at the pointer by its inline left: held at the line's start as
    // well, it would have both edges right to left, and hang at the window's right. So would any new `.desk-menu` so placed.
    const menu = (...path: string[]) => {
      const outer = path.reduce<HTMLElement>((parent, className) => parent.appendChild(Object.assign(document.createElement('div'), { className })), document.body)
      return outer.appendChild(Object.assign(document.createElement('div'), { className: 'desk-menu' }))
    }
    const placed = (element: Element) =>
      ['inset-inline-start', 'inset-inline-end', 'inset', 'left', 'right'].filter(side => winner(RULES, element, side) !== undefined)
    try {
      const context = menu()
      context.classList.add('desk-context-menu')
      expect(placed(context)).toEqual([])
      // In a bar, and in a framed bar, whose menus are drawn in its `.desk-menubar-menus`.
      for (const bar of [menu('desk-menubar', 'desk-menubar-slot'), menu('desk-menubar', 'desk-menubar-menus', 'desk-menubar-slot')]) {
        expect(winner(RULES, bar, 'inset-inline-start')?.decls.get('inset-inline-start')).toBe('0')
      }
    } finally {
      document.body.replaceChildren()
    }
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
    ['mac', 'var(--desk-on-accent)'],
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

describe('the menu bar’s bold title', () => {
  const root = document.documentElement
  let style: HTMLStyleElement | undefined
  afterEach(() => {
    style?.remove()
    delete root.dataset.look
    document.body.innerHTML = ''
  })
  /** The weights of a plain title, the bold one and the trailing text, in an app's bar or a host's (shell.css too). */
  const weights = (look: string, shell: boolean) => {
    style = document.createElement('style')
    style.textContent = sources.filter(s => s.part !== 'shell' || shell).map(s => s.css).join('\n')
    document.head.append(style)
    root.dataset.look = look
    document.body.innerHTML =
      `<div class="${shell ? 'desk-shell' : 'desk'}"><div role="menubar" class="desk-menubar${shell ? ' desk-shell-menubar' : ''}">` +
      '<button class="desk-menubar-title" data-emphasis="true">Host</button><button class="desk-menubar-title">Edit</button>' +
      '<div class="desk-menubar-trailing"><span>12:00</span></div></div></div>'
    // Unset, or 'normal', is regular.
    const weight = (selector: string) => Number(getComputedStyle(document.querySelector(selector) as Element).fontWeight.replace(/^(normal)?$/, '400'))
    return { plain: weight('.desk-menubar-title:not([data-emphasis])'), bold: weight('[data-emphasis]'), trailing: weight('.desk-menubar-trailing > span') }
  }

  for (const shell of [false, true]) {
    it(`stands out from the other titles by two steps in the gnome look, in ${shell ? 'a host’s' : 'an app’s'} bar, whose clock stays semibold`, () => {
      expect(weights('gnome', shell)).toEqual({ plain: 500, bold: 700, trailing: 600 })
    })
  }

  it('is bold over lighter titles in the other looks', () => {
    for (const look of ['mac', 'windows']) {
      const { plain, bold } = weights(look, false)
      expect([look, bold]).toEqual([look, 700])
      expect(plain, look).toBeLessThanOrEqual(500)
    }
  })
})

describe('the menu bar’s glass', () => {
  const SUPPORTS = '@supports (background-color: oklch(from'
  const plain = RULES.filter(rule => rule.at.length === 0)
  const frost = RULES.filter(rule => rule.at.some(at => at.startsWith(SUPPORTS)))
  const bar = (look: string) => `[data-look="${look}"] .desk-menubar`
  const TOKENS = ['glass', 'alpha', 'lightness-max', 'blur', 'saturate', 'sheen', 'highlight', 'rule'].map(name => `--desk-menubar-${name}`)

  it('is a token for every knob on the root, the glass aside, which falls back to the theme’s where the bar is', () => {
    const root = plain.find(rule => rule.part === 'tokens' && rule.opened.includes(':root'))
    for (const token of TOKENS.filter(token => token !== '--desk-menubar-glass')) expect(root?.decls.has(token), token).toBe(true)
    expect(root?.decls.get('--desk-menubar-alpha')).toBe('0.7')
  })

  it('frosts the glass of a theme set below the root, on an element the bar is in', () => {
    // Declared on the root, the glass would be resolved there and inherited as that: a theme on a desk's element unseen.
    expect(RULES.filter(rule => rule.decls.has('--desk-menubar-glass')).flatMap(rule => rule.selectors)).toEqual([])
    // Redefined on the bar, the bar's own would be the one frosted, not the theme's: GNOME's bar, a dark scope, takes the
    // dark set's and hands it back to the page's.
    const onBar = RULES.filter(rule => rule.decls.has('--desk-dock-glass') && rule.opened.some(s => s.endsWith('.desk-menubar')))
    expect(onBar.map(rule => [rule.part, rule.opened.filter(s => s.endsWith('.desk-menubar'))])).toEqual([['tokens', [bar('gnome')]], ['looks', [bar('gnome')]]])
    expect(onBar.at(-1)?.decls.get('--desk-dock-glass')).toBe('inherit')
    for (const look of ['gnome', 'windows']) {
      const colour = frost.find(rule => rule.selectors.includes(bar(look)) && rule.decls.has('background-color'))?.decls.get('background-color')
      expect(colour, look).toMatch(/^oklch\(from var\(--desk-menubar-glass, var\(--desk-dock-glass\)\) /)
    }
  })

  it('frosts the GNOME and Windows bars from those tokens, where relative colour is', () => {
    for (const look of ['gnome', 'windows']) {
      const colour = frost.find(rule => rule.selectors.includes(bar(look)) && rule.decls.has('background-color'))?.decls.get('background-color')
      expect(colour, look).toMatch(/^oklch\(from var\(--desk-menubar-glass, var\(--desk-dock-glass\)\) .* \/ var\(--desk-menubar-alpha\)\)$/)
      const glass = frost.filter(rule => rule.selectors.includes(bar(look)))
      const set = (property: string) => glass.find(rule => rule.decls.has(property))?.decls.get(property)
      expect(set('backdrop-filter'), look).toBe('blur(var(--desk-menubar-blur)) saturate(var(--desk-menubar-saturate))')
      expect(set('background-image'), look).toContain('var(--desk-menubar-sheen)')
      expect(set('box-shadow'), look).toBe('inset 0 1px 0 var(--desk-menubar-highlight)')
      expect(set('border-bottom'), look).toBe('1px solid var(--desk-menubar-rule)')
      // Without relative colour, the look's bar as it was before the frost: GNOME's near-black, Windows' flat surface.
      const fallback = plain.filter(rule => rule.selectors.includes(bar(look)) && rule.decls.has('background')).map(rule => rule.decls.get('background'))
      expect(fallback, look).toEqual([look === 'gnome' ? 'rgb(0 0 0 / 94%)' : 'var(--desk-surface)'])
      // After that rule, so the frost wins where it applies.
      const last = Math.max(...plain.filter(rule => rule.selectors.includes(bar(look))).map(rule => rule.order))
      expect(glass.every(rule => rule.order > last), look).toBe(true)
    }
    // GNOME's white text: its glass no lighter than the cap.
    const gnome = frost.find(rule => rule.selectors.includes(bar('gnome')) && rule.decls.has('background-color'))
    expect(gnome?.decls.get('background-color')).toContain('min(l, var(--desk-menubar-lightness-max))')
  })

  /** Every rule outside a media query that fills or blurs the bar, in any look. */
  const rivals = RULES.filter(rule => !rule.at.some(at => at.startsWith('@media')) &&
    ['background', 'background-color', 'background-image', 'backdrop-filter', 'box-shadow'].some(p => rule.decls.has(p)))
    .flatMap(rule => rule.selectors.filter(s => s.endsWith('.desk-menubar')).map(selector => ({ selector, order: rule.order })))

  for (const [query, fill] of [['prefers-reduced-transparency: reduce', 'var(--desk-surface)'], [FORCED, 'Canvas']] as const) {
    it(`draws the bar opaque and unblurred under ${query}, over every look’s glass`, () => {
      expect(rivals.length).toBeGreaterThan(3)
      const mine = RULES.filter(rule => inMedia(rule, query) && rule.decls.get('background') === fill && rule.decls.get('backdrop-filter') === 'none' && rule.decls.get('box-shadow') === 'none')
        .flatMap(rule => rule.selectors.map(selector => ({ selector, order: rule.order })))
      for (const rival of rivals) expect(mine.some(m => beats(m, rival)), rival.selector).toBe(true)
    })
  }

  it('writes backdrop-filter after its -webkit- twin, so a minifier that keeps the last of the two keeps the blur (#339)', () => {
    const glass = RULES.filter(rule => rule.decls.has('backdrop-filter') || rule.decls.has('-webkit-backdrop-filter'))
    expect(glass.length).toBeGreaterThan(10)
    for (const rule of glass) {
      const pair = [...rule.decls.keys()].filter(name => name.endsWith('backdrop-filter'))
      expect(pair, rule.selectors.join()).toEqual(['-webkit-backdrop-filter', 'backdrop-filter'])
      expect(rule.decls.get('backdrop-filter'), rule.selectors.join()).toBe(rule.decls.get('-webkit-backdrop-filter'))
    }
  })

  it('keeps the open menus opaque', () => {
    const menu = plain.find(rule => rule.part === 'menus' && rule.selectors.includes('.desk-menu'))
    expect(menu?.decls.get('background')).toBe('var(--desk-surface)')
    expect(RULES.filter(rule => rule.selectors.some(s => s.endsWith('.desk-menu')) && rule.decls.has('backdrop-filter'))).toEqual([])
  })

  it('has the wallpaper under a host’s bar, in the bar’s strip alone', () => {
    const strip = plain.find(rule => rule.part === 'shell' && rule.selectors.includes('.desk-shell:has(> .desk-shell-menubar)::after'))
    expect(strip?.decls.get('background')).toMatch(/^var\(--desk-wallpaper, var\(--desk-ground\)\)/)
    expect(strip?.decls.get('clip-path')).toBe('inset(0 0 calc(100% - var(--desk-shell-top)) 0)')
    // Over the open-menu ground, which is drawn before it at the same level.
    const ground = plain.find(rule => rule.selectors.includes('.desk-shell[data-menu-open]::before'))
    expect(strip?.decls.get('z-index')).toBe(ground?.decls.get('z-index'))
  })
})

describe('the scheme', () => {
  it('reaches the browser’s own parts through color-scheme: both by default, the chosen one when chosen', () => {
    const tokens = RULES.filter(rule => rule.part === 'tokens' && rule.at.length === 0)
    const scheme = (selector: string) => tokens.find(rule => rule.opened.includes(selector))?.decls.get('color-scheme')
    expect(scheme(':root')).toBe('light dark')
    expect(scheme(':root[data-theme="light"]')).toBe('light')
    expect(scheme(':root[data-theme="dark"]')).toBe('dark')
  })

  it('is the same dark from the system as from data-theme="dark", every token of it', () => {
    const tokens = RULES.filter(rule => rule.part === 'tokens')
    const system = tokens.find(rule => rule.opened.includes(':root:not([data-theme="light"])') && inMedia(rule, 'prefers-color-scheme: dark'))
    const chosen = tokens.find(rule => rule.opened.includes(':root[data-theme="dark"]'))
    // color-scheme apart: by default it is already "light dark", which the system's dark takes.
    const custom = (decls?: Map<string, string>) => [...(decls ?? [])].filter(([name]) => name.startsWith('--'))
    expect(custom(system?.decls).length).toBeGreaterThan(20)
    expect(custom(system?.decls)).toEqual(custom(chosen?.decls))
  })

  /*
   * What a dark scope is, said once (desk#391): tokens.css's rule for data-theme="dark" holds the whole dark set, and names
   * every scope that is dark inside a light page (GNOME's shell). A scope that copied a hand-picked part of it would fall
   * back to light for whatever it left out: an error red at 2.5:1, a code hue at 2.2:1.
   */
  const EVERY = [...RULES, ...parse([{ part: 'editor', css: readFileSync('src/css/editor.css', 'utf8') }])]
  const darkSet = RULES.find(rule => rule.part === 'tokens' && rule.at.length === 0 && rule.opened.includes(':root[data-theme="dark"]'))!
  const scopes = darkSet.opened.filter(selector => selector !== ':root[data-theme="dark"]')
  /** GNOME's own differences from dark, in its shell: no other token is set there. */
  const GNOME_OWN = ['--desk-ink', '--desk-muted', '--desk-surface', '--desk-rule', '--desk-field-bg', '--desk-dock-icon', '--desk-dock-glass', '--desk-mark-floor']
  /**
   * And on GNOME's menu bar alone, its words in its ink, whatever their role: its frost holds no colour at 4.5:1 (desk#409).
   * Set on the bar's children, the bar keeping the dark set's for a surface of its own inside it, which takes them back.
   */
  const BAR_WORDS = ['--desk-ok', '--desk-warn', '--desk-bad', '--desk-info']
  const BAR_CHILDREN = `${'[data-look="gnome"] .desk-menubar'} > *`
  const BAR_SURFACES = '[data-look="gnome"] .desk-menubar :is(dialog, [popover], [data-desk-surface])'

  it('is dark on GNOME’s shell, which is dark in either theme, from the one dark set', () => {
    // And a control's list drawn in the body from one of them (desk#529), marked so it is dark as the shell's menus are.
    expect(scopes).toEqual(['[data-look="gnome"] .desk-menubar', '[data-look="gnome"] .desk-dock', '[data-look="gnome"] .desk-widget[data-front]', '[data-look="gnome"] [data-desk-shell]'])
    expect(darkSet.decls.get('color-scheme')).toBe('dark')
    // GNOME's own values win over the set's: the very same selectors, so as specific, and later in desk.css.
    const shell = RULES.find(rule => rule.part === 'looks' && rule.opened.join() === scopes.join() && rule.decls.get('--desk-ink') === '#ffffff')
    expect(shell?.order).toBeGreaterThan(darkSet.order)
  })

  it('names in the dark set every rule that sets color-scheme: dark, so each dark scope gets every dark token', () => {
    const dark = EVERY.filter(rule => rule !== darkSet && rule.part !== 'tokens' && rule.decls.get('color-scheme') === 'dark')
    for (const rule of dark) for (const selector of rule.opened) expect(darkSet.opened, `${rule.part}: ${selector}`).toContain(selector)
  })

  it('sets a token that light and dark differ in only in the light and dark sets, and GNOME’s shell only where it differs from dark', () => {
    const varying = [...darkSet.decls.keys()].filter(name => name.startsWith('--'))
    const sets = (rule: Rule) => rule.part === 'tokens' && (rule === darkSet || (rule.at.length === 0 && rule.opened.join() === ':root') || (inMedia(rule, 'prefers-color-scheme: dark') && rule.opened.join() === ':root:not([data-theme="light"])'))
    const gnome = (rule: Rule) => rule.part === 'looks' && rule.at.length === 0 && rule.opened.every(selector => scopes.includes(selector))
    const bar = (rule: Rule, name: string) => rule.part === 'looks' && rule.at.length === 0 && BAR_WORDS.includes(name) &&
      ((rule.opened.join() === BAR_CHILDREN && rule.decls.get(name) === 'var(--desk-ink)') || (rule.opened.join() === BAR_SURFACES && rule.decls.get(name) === `var(${name.replace('--desk-', '--desk-shell-')})`))
    const stray = EVERY.filter(rule => !sets(rule)).flatMap(rule => varying.filter(name => rule.decls.has(name) && !(gnome(rule) && GNOME_OWN.includes(name)) && !bar(rule, name)).map(name => `${rule.part}: ${rule.opened.join(', ')} ${name}`))
    // Text on the wallpaper is ink, never muted (HIG §2 Materials): read from the scope's own ink, so in any scheme.
    expect(stray).toEqual(['windows: .desk-on-wallpaper --desk-muted'])
  })

  it('knows a surface inside GNOME’s bar by what marks it, never by a role, wherever it is worked out (desk#409)', () => {
    // The rule that takes the states back, and the link's rules that work it out there, read from looks.css and tokens.css.
    const restore = RULES.filter(rule => rule.part === 'looks' && rule.decls.get('--desk-word-ink') === 'initial')
    const links = RULES.filter(rule => rule.part === 'tokens' && rule.decls.has('--desk-focus-ring') && rule.opened.join().startsWith(':is(:root, '))
      .map(rule => splitTop(rule.opened.join().slice(4, -1)))
    expect(restore.flatMap(rule => rule.opened)).toEqual([BAR_SURFACES])
    expect(links).toHaveLength(2)
    for (const where of links) expect(where).toContain(BAR_SURFACES)
    const named = [...restore.flatMap(rule => rule.opened), ...links.flat()].filter(selector => selector.startsWith('[data-look="gnome"] .desk-menubar '))
    expect(named.length).toBeGreaterThanOrEqual(3)
    for (const selector of named) expect(selector, selector).not.toMatch(/role\s*=/)
    for (const part of ['looks', 'tokens']) {
      const css = readFileSync(`src/css/${part}.css`, 'utf8')
      expect([...css.matchAll(/\.desk-menubar :is\(([^)]*)\)/g)].map(match => match[1]), part).toEqual(Array(part === 'looks' ? 1 : 2).fill('dialog, [popover], [data-desk-surface]'))
    }
  })

  it('gates no part on the scheme outside tokens.css: a dark scope inside a light page could not match it', () => {
    /** The About window's wordmark picture, one for each scheme: a picture, not a colour a token could carry. */
    const WORDMARK = /\.desk-about-wordmark-image > \.desk-about-wordmark-(light|dark)$/
    const gated = EVERY.filter(rule => rule.part !== 'tokens' && (rule.opened.some(selector => selector.includes('data-theme')) || inMedia(rule, 'prefers-color-scheme')))
    expect(gated.flatMap(rule => rule.opened).filter(selector => !WORDMARK.test(selector))).toEqual([])
  })

  it('gives a field in GNOME’s shell the dark theme’s ground, not the light theme’s white under the shell’s white ink', () => {
    const shell = RULES.filter(rule => rule.part === 'looks' && rule.at.length === 0 && rule.opened.includes('[data-look="gnome"] .desk-menubar'))
    const field = shell.map(rule => rule.decls.get('--desk-field-bg')).filter(Boolean).at(-1) ?? darkSet.decls.get('--desk-field-bg')
    expect(field).toBe('rgb(0 0 0 / 35%)')
  })
})

describe('a host that draws the wallpaper', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('data-host-draws-wallpaper')
  })

  it('leaves the stage’s ground and the page’s background transparent, and only then: windows keep their surface', () => {
    const css = sources.filter(source => PARTS.includes(source.part)).map(source => source.css).join('\n')
    // An app's own page background and stage, which the host's mark still clears.
    document.head.innerHTML = `<style>${css}\nbody { background: #123456; } .app .desk-stage { background: #654321; }</style>`
    document.body.innerHTML = '<div class="app"><div class="desk-stage"><div class="desk-window"></div></div></div>'
    const stage = document.querySelector('.desk-stage')!
    const window = document.querySelector('.desk-window')!
    const fill = (element: Element) => getComputedStyle(element).backgroundColor
    expect(fill(stage)).toBe('rgb(101, 67, 33)')
    expect(fill(document.body)).toBe('rgb(18, 52, 86)')
    const surface = getComputedStyle(window).background
    document.documentElement.setAttribute('data-host-draws-wallpaper', '')
    for (const element of [stage, document.body, document.documentElement]) {
      expect(getComputedStyle(element).backgroundColor).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)
      expect(getComputedStyle(element).backgroundImage).toMatch(/^(none|)$/)
    }
    expect(getComputedStyle(window).background).toBe(surface)
  })

  it('is no media query’s: forced colours and less transparency keep it, over the host’s own opaque ground', () => {
    const rules = RULES.filter(rule => rule.selectors.some(s => s.includes('[data-host-draws-wallpaper]')))
    expect(rules.map(rule => [rule.part, rule.at, rule.decls.get('background')])).toEqual([['windows', [], 'transparent']])
    // Not the name an app may give its own mark for a host's theme with a wallpaper.
    expect(RULES.some(rule => rule.selectors.some(s => s.includes('[data-host-wallpaper]')))).toBe(false)
  })
})

describe('a narrow screen', () => {
  it('stacks the windows with the stage’s own part, so an app without the menu bar still gets it', () => {
    const narrow = RULES.filter(rule => rule.selectors.includes('.desk-stage') && rule.at.some(at => at.includes('max-width')))
    expect(narrow.map(rule => rule.part)).toEqual(['windows'])
  })
})

describe('a rule\'s declarations', () => {
  it('are split at semicolons, but not at those in a quoted string or inside brackets, as a data: URL\'s, nor in a comment, and a bracket in a string counts for nothing', () => {
    const decls = (css: string) => Object.fromEntries(parse([{ part: 'example', css }])[0]!.decls)
    expect(decls('.a { mask: url("data:image/png;base64,AA+/") 30 fill; color: red }')).toEqual({ mask: 'url("data:image/png;base64,AA+/") 30 fill', color: 'red' })
    expect(decls(".a { mask: url('data:image/png;base64,AA'); color: red }")).toEqual({ mask: "url('data:image/png;base64,AA')", color: 'red' })
    expect(decls('.a { mask: url(data:image/png;base64,AA) 30; color: red }')).toEqual({ mask: 'url(data:image/png;base64,AA) 30', color: 'red' })
    expect(decls('.a { content: "a\\";b"; color: red }')).toEqual({ content: '"a\\";b"', color: 'red' })
    expect(decls('.a { content: "("; color: red; quotes: ")" }')).toEqual({ content: '"("', color: 'red', quotes: '")"' })
    expect(decls('.a { color: red /* ; */; b: c }')).toEqual({ color: 'red', b: 'c' })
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

describe('a large desk', () => {
  const root = (token: string) => RULES.find(rule => rule.part === 'tokens' && rule.opened.includes(':root') && rule.decls.has(token))?.decls.get(token)

  it('has a measure for running text and a width for a page of forms, as tokens a theme can change', () => {
    expect(root('--desk-measure')).toBe('68ch')
    // In rem; .desk-content multiplies it by the text size the person chose.
    expect(root('--desk-content-max')).toBe('60rem')
  })

  it('centres .desk-content at the content width, and data-measure at the measure', () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = sources.filter(({ part }) => PARTS.includes(part)).map(({ css }) => css).join('\n')
    document.body.innerHTML = '<div class="desk-content">Form</div><div class="desk-content" data-measure>Prose</div>'
    try {
      const [page, prose] = [...document.body.children].map(element => getComputedStyle(element))
      expect(getComputedStyle(document.documentElement).getPropertyValue('--desk-content-max').trim()).toBe('60rem')
      // Times the text size, as the type scale is: rem follows the browser's font size, not the one chosen in Appearance.
      expect(page?.getPropertyValue('max-inline-size')).toBe('calc(var(--desk-content-max) * var(--desk-text-scale))')
      expect(prose?.getPropertyValue('max-inline-size')).toBe('var(--desk-measure)')
      // Logical, so the column centres the same in a page that runs right to left.
      expect(page?.getPropertyValue('margin-inline')).toBe('auto')
      expect(page?.getPropertyValue('box-sizing')).toBe('border-box')
    } finally {
      style.remove()
      document.body.innerHTML = ''
    }
  })

  it('keeps the column’s inline padding out of a padded pane, which already keeps the edge clear', () => {
    const inPane = RULES.find(rule => rule.selectors.includes('.desk-pane-body[data-padded] > .desk-content'))
    const own = RULES.find(rule => rule.selectors.includes('.desk-content'))
    expect(own?.decls.get('padding-inline')).toBe('var(--desk-space-5)')
    expect(inPane?.decls.get('padding-inline')).toBe('0')
    expect(inPane && own && inPane.part === own.part &&
      beats({ selector: '.desk-pane-body[data-padded] > .desk-content', order: inPane.order }, { selector: '.desk-content', order: own.order })).toBe(true)
  })

  it('keeps it out of a conversation’s column too, whose scroll already keeps the edge clear', () => {
    const column = RULES.find(rule => rule.selectors.includes('.desk-thread-column'))
    const own = RULES.find(rule => rule.selectors.includes('.desk-content'))
    expect(column?.decls.get('padding-inline')).toBe('0')
    expect(column && own && PARTS.indexOf(column.part) > PARTS.indexOf(own.part)).toBe(true)
  })
})

describe('a workspace in a host’s dock (#252)', () => {
  it('keeps its running dot off its app icon in the gnome look, which fills the item where a glyph is 46% of it', () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = readFileSync('src/css/dock.css', 'utf8') + readFileSync('src/css/looks.css', 'utf8')
    document.documentElement.dataset.look = 'gnome'
    document.body.innerHTML = '<div class="desk-dock" data-side="left"><button class="desk-dock-item" data-running></button><button class="desk-dock-item" data-app data-running></button></div>'
    try {
      const [glyph, app] = [...document.querySelectorAll('.desk-dock-item')].map(e => getComputedStyle(e).getPropertyValue('--desk-dock-dot-glyph').trim())
      expect(glyph).toBe('calc(27% - 8px)')
      expect(app).toBe('-8px')
    } finally {
      style.remove()
      delete document.documentElement.dataset.look
      document.body.innerHTML = ''
    }
  })
})

describe('a radio choice’s picture', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  })

  it('fills its square with an image, a video, or the image a <picture> holds', () => {
    document.head.innerHTML = `<style>${readFileSync('src/css/controls.css', 'utf8')}</style>`
    document.body.innerHTML =
      '<span class="desk-radio-picture"><img class="a"></span><span class="desk-radio-picture"><video class="b"></video></span>' +
      '<span class="desk-radio-picture"><picture class="c"><source srcset="c.avif"><img class="d"></picture></span>'
    for (const part of ['.a', '.b', '.c', '.d']) {
      const style = getComputedStyle(document.querySelector(part) as Element)
      expect([style.width, style.height, style.objectFit], part).toEqual(['100%', '100%', 'cover'])
    }
  })

  it('centres the rows of a group with pictures, radio and all, and leaves other groups top-aligned', () => {
    document.head.innerHTML = `<style>${readFileSync('src/css/controls.css', 'utf8')}</style>`
    document.body.innerHTML =
      '<fieldset class="desk-radiogroup a" data-pictures><div class="desk-check-row"><input type="radio" class="desk-radio"></div></fieldset>' +
      '<fieldset class="desk-radiogroup b"><div class="desk-check-row"><input type="radio" class="desk-radio"></div></fieldset>'
    const look = (group: string) => {
      const row = getComputedStyle(document.querySelector(`.${group} .desk-check-row`) as Element)
      const radio = getComputedStyle(document.querySelector(`.${group} .desk-radio`) as Element)
      return [row.alignItems, radio.marginTop]
    }
    expect(look('a')).toEqual(['center', '0px'])
    expect(look('b')).toEqual(['flex-start', '2px'])
  })

  it('draws an icon at 20px, and dims the square of a disabled choice', () => {
    document.head.innerHTML = `<style>${readFileSync('src/css/controls.css', 'utf8')}</style>`
    document.body.innerHTML =
      '<div class="desk-check-row"><input type="radio" class="desk-radio" disabled><span class="desk-radio-picture a"><svg></svg></span></div>' +
      '<div class="desk-check-row"><input type="radio" class="desk-radio"><span class="desk-radio-picture b"></span></div>'
    const icon = getComputedStyle(document.querySelector('.a svg') as Element)
    expect([icon.width, icon.height]).toEqual(['20px', '20px'])
    expect(getComputedStyle(document.querySelector('.a') as Element).opacity).toBe('0.45')
    expect(getComputedStyle(document.querySelector('.b') as Element).opacity).not.toBe('0.45')
  })
})

describe('a control beside a pane’s title (desk#234)', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
  })

  it('stops the title growing only when a control is beside it, so the control sits after it and the actions keep the end', () => {
    document.head.innerHTML = `<style>${readFileSync('src/css/windows.css', 'utf8')}</style>`
    document.body.innerHTML =
      '<div class="desk-pane-title a"><h2 class="desk-pane-title-text">T</h2><div class="desk-pane-title-beside">+</div><div class="desk-pane-title-actions">R</div></div>' +
      '<div class="desk-pane-title b"><h2 class="desk-pane-title-text">T</h2><div class="desk-pane-title-beside">+</div></div>' +
      '<div class="desk-pane-title c"><h2 class="desk-pane-title-text">T</h2><div class="desk-pane-title-actions">R</div></div>' +
      '<div class="desk-section-head d"><h3 class="desk-section-title">T</h3><div class="desk-section-actions">R</div></div>'
    const grow = (selector: string) => getComputedStyle(document.querySelector(selector) as Element).flexGrow
    expect(grow('.a .desk-pane-title-text')).toBe('0')
    expect(grow('.b .desk-pane-title-text')).toBe('0')
    expect(grow('.c .desk-pane-title-text')).toBe('1')
    expect(grow('.d .desk-section-title')).toBe('1')
    const beside = getComputedStyle(document.querySelector('.a .desk-pane-title-beside') as Element)
    expect([beside.flexGrow, beside.flexShrink]).toEqual(['0', '0'])
    expect(getComputedStyle(document.querySelector('.a .desk-pane-title-actions') as Element).marginLeft).toBe('auto')
    // The title’s box can still shrink, so a long one wraps its words within a narrow pane, with the control under it.
    const title = getComputedStyle(document.querySelector('.a .desk-pane-title-text') as Element)
    expect([title.flexShrink, title.minWidth]).toEqual(['1', '0px'])
  })
})

/*
 * Desk's theme tokens are defaults (desk#410): an app's own rule for one wins on plain specificity, before desk.css or
 * after it, in a browser and in jsdom alike. jsdom scores a selector list by its most specific selector, so a dark set
 * listed with GNOME's shell scopes once outscored an app's `html:root[data-theme="dark"]`.
 */
describe('the theme tokens, as defaults an app overrides (desk#410)', () => {
  const desk = sources.filter(({ part }) => PARTS.includes(part)).map(({ css }) => css).join('\n')
  const APP = '#123456'
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    for (const name of ['theme', 'look']) delete document.documentElement.dataset[name]
  })
  /** --desk-surface on the root, with the app's rule for it before desk.css or after it. */
  const surface = (theme: string | null, app: string, before: boolean) => {
    if (theme) document.documentElement.dataset.theme = theme
    const own = `<style>${app} { --desk-surface: ${APP}; }</style>`
    document.head.innerHTML = before ? own + `<style>${desk}</style>` : `<style>${desk}</style>` + own
    return getComputedStyle(document.documentElement).getPropertyValue('--desk-surface').trim()
  }

  for (const theme of [null, 'light', 'dark']) {
    for (const app of [':root', 'html', 'html:root[data-theme]', 'html:root[data-theme="dark"]']) {
      if (app.includes('data-theme') && !theme) continue
      if (app.endsWith('"dark"]') && theme !== 'dark') continue
      for (const before of [false, true]) {
        it(`lets an app's ${app} beat the ${theme ?? 'default'} theme's tokens, ${before ? 'before' : 'after'} desk.css`, () => {
          expect(surface(theme, app, before)).toBe(APP)
        })
      }
    }
  }

  it('still draws Desk\'s own scopes as before: light and dark at the root, and GNOME\'s shell dark with its own values', () => {
    document.head.innerHTML = `<style>${desk}</style>`
    document.body.innerHTML = '<div class="desk-menubar"></div><div class="desk-dock"></div><div class="desk-widget" data-front></div><div class="desk-widget"></div><button class="desk-button"></button>'
    const root = document.documentElement
    const token = (selector: string, name: string) => getComputedStyle(selector === ':root' ? root : document.querySelector(selector)!).getPropertyValue(name).trim()
    expect([token(':root', '--desk-surface'), token(':root', '--desk-ground'), token(':root', 'color-scheme')]).toEqual(['#ffffff', '#eef0f4', 'light dark'])
    root.dataset.theme = 'light'
    expect([token(':root', '--desk-surface'), token(':root', 'color-scheme')]).toEqual(['#ffffff', 'light'])
    root.dataset.theme = 'dark'
    expect([token(':root', '--desk-surface'), token(':root', '--desk-ink'), token(':root', 'color-scheme')]).toEqual(['#101828', '#e6e6e6', 'dark'])
    root.dataset.theme = 'light'
    root.dataset.look = 'gnome'
    expect(token(':root', '--desk-font')).toMatch(/^Cantarell/)
    for (const scope of ['.desk-menubar', '.desk-dock', '.desk-widget[data-front]']) {
      // The dark set, and GNOME's own values over it.
      expect([token(scope, '--desk-ground'), token(scope, '--desk-surface'), token(scope, '--desk-ink'), token(scope, 'color-scheme')], scope).toEqual(['#07090f', '#2a2a2a', '#ffffff', 'dark'])
    }
    // The bar hands the frost the page's glass back; the dash takes GNOME's own. (jsdom once gave the bar the dark set's:
    // it scored the set's list by its most specific selector, over the bar's own rule after it.)
    const glass = (selector: string) => token(selector, '--desk-dock-glass').replace(/\s/g, '')
    expect(glass('.desk-menubar')).toBe(glass(':root'))
    expect(glass(':root')).toBe('rgb(255255255/72%)')
    expect(glass('.desk-dock')).toBe('rgb(242424/86%)')
    // A widget not in front, and a part on the page, stay light.
    expect([token('.desk-widget:not([data-front])', '--desk-surface'), token('.desk-button', '--desk-surface')]).toEqual(['#ffffff', '#ffffff'])
    root.dataset.look = 'windows'
    expect([token(':root', '--desk-radius'), token(':root', '--desk-font')]).toEqual(['8px', expect.stringMatching(/^"Segoe UI Variable Text"/)])
    expect(token('.desk-dock', '--desk-surface')).toBe('#ffffff')
  })

  /*
   * A default: a rule that sets the theme's tokens (those light declares on the root, color-scheme among them) and nothing
   * else, on the root (a scheme or a look on it) or on a dark scope. Its :where() wins it nothing among Desk's own rules:
   * the defaults go by order, and a part's own rule for a token is on another element or more specific. A rule that also
   * draws (GNOME's bar: its height, its fill) is the part's, and keeps the specificity it wins its part's rules with.
   */
  it('sets every theme token at no specificity: each default is one :where(), so any rule of an app\'s outscores it', () => {
    const light = RULES.find(rule => rule.part === 'tokens' && rule.at.length === 0 && rule.opened.join() === ':root')!
    const THEME = new Set(light.decls.keys())
    const darkSet = RULES.find(rule => rule.part === 'tokens' && rule.at.length === 0 && rule.opened.includes(':root[data-theme="dark"]'))!
    const scope = (selector: string) => darkSet.opened.includes(selector) || /^(:root|html|:is\(|:where\(|\[data-(look|theme)\b)/.test(selector) && splitTop(selector.replace(/\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\]/g, '')).every(s => !/[\s>+~]/.test(s))
    const defaults = RULES.filter(rule => [...rule.decls.keys()].every(name => name.startsWith('--') || name === 'color-scheme') &&
      [...rule.decls.keys()].some(name => THEME.has(name)) && rule.opened.every(scope))
    expect(defaults.map(rule => `${rule.part}: ${rule.opened.join(', ')}`)).toEqual([
      'tokens: :root',
      'tokens: :root:not([data-theme="light"])',
      'tokens: :root[data-theme="light"]',
      `tokens: ${darkSet.opened.join(', ')}`,
      'looks: [data-look="gnome"]',
      'looks: [data-look="windows"]',
      'looks: [data-look="gnome"] .desk-menubar, [data-look="gnome"] .desk-dock, [data-look="gnome"] .desk-widget[data-front], [data-look="gnome"] [data-desk-shell]',
      'looks: [data-look="gnome"] .desk-dock, [data-look="gnome"] .desk-widget[data-front]',
    ])
    for (const rule of defaults) {
      expect(rule.selectors, rule.opened.join()).toHaveLength(1)
      expect(specificity(rule.selectors[0]!), rule.selectors[0]).toEqual([0, 0])
    }
    // The room content keeps clear of a tab bar (desk#617) is kept on the bar's own window, or the root for a bar in no
    // window, or a toast's box: no default of the root's, but at no specificity too, so an app's own rule outscores it.
    const room = RULES.filter(rule => rule.part === 'controls' && [...rule.decls.keys()].some(name => name.startsWith('--desk-tab-bar-room')))
    expect(room.length).toBeGreaterThan(0)
    for (const rule of room) {
      expect(rule.selectors, rule.opened.join()).toHaveLength(1)
      expect(specificity(rule.selectors[0]!), rule.selectors[0]).toEqual([0, 0])
    }
  })

  it('keeps a theme put on the root\'s style first, over an app\'s stylesheet too', () => {
    document.head.innerHTML = `<style>${desk}</style><style>html:root[data-theme] { --desk-surface: ${APP}; }</style>`
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.style.setProperty('--desk-surface', '#abcdef')
    try {
      expect(getComputedStyle(document.documentElement).getPropertyValue('--desk-surface').trim()).toBe('#abcdef')
    } finally {
      document.documentElement.removeAttribute('style')
    }
  })
})

describe('the selected tab\'s indicator (desk#235)', () => {
  const plain = (selector: string) => RULES.filter(rule => !rule.at.some(at => at.startsWith('@media')) && rule.selectors.includes(selector))

  it('raises a focused tab above the indicator, so the ring is drawn in full on the selected one', () => {
    const focused = plain('.desk-tab:focus-visible')
    expect(focused.some(rule => rule.decls.get('position') === 'relative' && Number(rule.decls.get('z-index')) >= 1)).toBe(true)
    expect(plain('.desk-tab-indicator').some(rule => rule.decls.has('z-index'))).toBe(false)
  })

  it('does not slide under reduced motion', () => {
    const still = RULES.filter(rule => rule.at.some(at => at.includes(REDUCED)) && rule.selectors.includes('.desk-tab-indicator'))
    expect(still.map(rule => rule.decls.get('transition'))).toEqual(['none'])
  })

  it('keeps each label at the selected tab\'s weight\'s width, with a copy that takes no height and is not seen', () => {
    const copy = plain('.desk-tab-label::after')[0]?.decls
    expect(copy?.get('content')).toBe('attr(data-label)')
    expect(copy?.get('font-weight')).toBe(plain('.desk-tab[aria-selected="true"]')[0]?.decls.get('font-weight'))
    expect(copy?.get('height')).toBe('0')
    expect(copy?.get('visibility')).toBe('hidden')
    expect(plain('.desk-tab-label')[0]?.decls.get('flex-direction')).toBe('column')
  })

  it('gives a tab no bottom edge, which a forced palette would draw under every tab', () => {
    const tab = plain('.desk-tab')
    expect(tab.some(rule => [...rule.decls.keys()].some(name => name.startsWith('border-bottom')))).toBe(false)
    expect(tab.some(rule => rule.decls.get('border') === '0')).toBe(true)
  })
})

describe('a bottom sheet (desk#612)', () => {
  it('is laid out by the line and the block, never by a physical side, so it is the same right to left', () => {
    // As a menu's rows are (desk#605): every rule that picks a bottom sheet or its scrim out, reduced motion's too.
    const PHYSICAL = /^(left|right|top|bottom|(padding|margin|border|inset)-(left|right|top|bottom)(-.*)?|border-(top|bottom)-(left|right)-radius)$/
    const sided = (value: string) => {
      const [top, right = top, bottom = top, left = right] = value.trim().split(/\s+(?![^(]*\))/)
      return left !== right || top !== bottom
    }
    const rules = RULES.filter(rule => rule.selectors.some(selector => /\[data-placement="bottom"\]/.test(selector) && /desk-sheet/.test(selector)))
    expect(rules.length).toBeGreaterThan(0)
    const physical = rules.flatMap(rule => [...rule.decls].filter(([property, value]) =>
      PHYSICAL.test(property) || (['padding', 'margin', 'inset', 'border-radius'].includes(property) && sided(value)) || (property === 'text-align' && /left|right/.test(value)))
      .map(([property, value]) => `${rule.selectors.join(', ')} { ${property}: ${value} }`))
    expect(physical).toEqual([])
  })
})
