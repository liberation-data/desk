// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { OVERVIEW_PERSPECTIVE } from '../../src/shell/zoom.js'
import { inMedia, parse, splitTop } from '../stylesheet.js'
import type { Rule } from '../stylesheet.js'

/*
 * shell.css's rules for the switcher's room, the Workspaces dots and the overview's tiles, read from the
 * CSS itself. jsdom matches no media query and draws nothing, so what sits in a media query is checked as
 * written, and its place in the file: a forced-colour or reduced-motion rule after the rule it overrides.
 */

const CSS = readFileSync('src/css/shell.css', 'utf8')

const RULES = parse([{ part: 'shell', css: CSS }])
const plain = (rule: Rule) => rule.at.length === 0
const within = (query: string) => (rule: Rule) => inMedia(rule, query)
/** The rules for exactly these selectors, in these media (none for plain). */
const find = (selectors: readonly string[], where: (rule: Rule) => boolean = plain) =>
  RULES.filter(rule => where(rule) && selectors.every(s => rule.selectors.includes(s)))

const REDUCED = within('prefers-reduced-motion: reduce')
const FORCED = within('forced-colors: active')

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('the switcher’s room', () => {
  it('is --desk-shell-top: a registered length, 0 unless the page has a switcher, and as tall as the bar', () => {
    const registered = /@property --desk-shell-top \{([^}]*)\}/.exec(CSS)?.[1] ?? ''
    expect(registered).toMatch(/syntax: "<length>"/)
    expect(registered).toMatch(/initial-value: 0px/)
    expect(find([':root:has(.desk-shell-bar)'])[0]?.decls.get('--desk-shell-top')).toMatch(/var\(--desk-text-scale\)/)
    expect(find(['.desk-shell-bar'])[0]?.decls.get('height')).toBe('var(--desk-shell-top)')
  })

  it('is set on the page only while the shell draws its switcher', () => {
    // jsdom registers no @property, so with no switcher the property is simply not set: the browser reads its initial 0px.
    document.head.innerHTML = `<style>:root { --desk-space-2: 8px; --desk-text-scale: 1; }\n${CSS}</style>`
    const top = () => getComputedStyle(document.documentElement).getPropertyValue('--desk-shell-top').trim()
    document.body.innerHTML = '<div class="desk-shell"><div class="desk-shell-bar"></div></div>'
    expect(top()).toMatch(/^calc\(/)
    document.body.innerHTML = '<div class="desk-shell"></div>'
    expect(top()).toBe('')
  })
})

describe('the menu bar’s room', () => {
  it('is --desk-shell-top too, set only with the bar, and grows with the text size alone', () => {
    const set = RULES.filter(rule => rule.decls.has('--desk-shell-top')).flatMap(rule => rule.selectors)
    expect(set).toEqual([':root:has(.desk-shell-bar)', ':root:has(.desk-shell-menubar)'])
    expect(find([':root:has(.desk-shell-menubar)'])[0]?.decls.get('--desk-shell-top')).toBe('calc(32px * var(--desk-text-scale))')
  })

  it('is the bar’s height in every look, whatever height a look gives the in-app bar', () => {
    const menus = readFileSync('src/css/menus.css', 'utf8')
    const looks = readFileSync('src/css/looks.css', 'utf8')
    // desk.css (the menu bar and the looks), then shell.css, as a host's page loads them.
    document.head.innerHTML = `<style>${menus}\n${looks}\n${CSS}</style>`
    document.body.innerHTML = '<div class="desk-shell"><div class="desk-menubar desk-shell-menubar"></div></div><div class="desk-menubar"></div>'
    const [shell, inApp] = [...document.querySelectorAll('.desk-menubar')] as HTMLElement[]
    const heights = new Set<string>()
    for (const look of ['mac', 'gnome', 'windows']) {
      document.documentElement.dataset.look = look
      expect(getComputedStyle(shell!).height, look).toBe('var(--desk-shell-top)')
      heights.add(getComputedStyle(inApp!).height)
    }
    delete document.documentElement.dataset.look
    // The in-app bar's height does change with the look: what the shell's rule wins over.
    expect(heights.size).toBeGreaterThan(1)
  })

  it('lets only the front app’s titles give way: capped and cut off, while the host’s menus, the search and the status keep their size', () => {
    const menus = readFileSync('src/css/menus.css', 'utf8')
    const looks = readFileSync('src/css/looks.css', 'utf8')
    document.head.innerHTML = `<style>${menus}\n${looks}\n${CSS}</style>`
    const slot = (inside = '') => `<div class="desk-menubar-slot"><button class="desk-menubar-title">${inside}</button><div class="desk-menu"></div></div>`
    document.body.innerHTML = `<div class="desk-shell"><div class="desk-menubar desk-shell-menubar">${slot()}<span class="desk-menubar-rule"></span><div class="desk-menubar-yield">${slot('<span class="desk-menubar-text">An app’s menu</span>')}</div><span class="desk-menubar-spacer"></span><div class="desk-menubar-search"></div><div class="desk-menubar-slot" data-align="end"></div></div></div>`
    const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
    for (const look of ['mac', 'gnome', 'windows']) {
      document.documentElement.dataset.look = look
      const region = style('.desk-menubar-yield')
      expect([region.minWidth, region.overflow], look).toEqual(['0px', 'hidden'])
      expect(style('.desk-menubar-yield > .desk-menubar-slot').position, look).toBe('static')
      const text = style('.desk-menubar-text')
      expect([text.overflow, text.textOverflow], look).toEqual(['hidden', 'ellipsis'])
      expect(text.maxInlineSize, look).not.toBe('none')
      for (const keeps of ['.desk-menubar > .desk-menubar-slot', '.desk-menubar-rule', '.desk-menubar-search', '.desk-menubar-slot[data-align="end"]']) {
        expect(style(keeps).flexShrink, `${look} ${keeps}`).toBe('0')
      }
    }
    delete document.documentElement.dataset.look
  })
})

describe('the ground while a menu of the bar or a stack of the dock shows, the dock is hovered, or an overview has not yet covered the views', () => {
  it('stays only around the apps’ area, the insets HostShell sets, cut out of a layer under the chrome', () => {
    expect(find(['.desk-shell'])[0]?.decls.get('background')).toBe('var(--desk-ground)')
    expect(find(['.desk-shell[data-menu-open]', '.desk-shell[data-stack-open]', '.desk-shell[data-dock-hover]', '.desk-shell[data-overview-over]'])[0]?.decls.get('background')).toBe('transparent')
    // One rule for all four, so a stack's panel, a menu, a hovered dock's tips and an overview not yet covering the
    // live views (desk#491) clear the same ground.
    const ground = find(['.desk-shell[data-menu-open]::before', '.desk-shell[data-stack-open]::before', '.desk-shell[data-dock-hover]::before', '.desk-shell[data-overview-over]::before'])[0]!.decls
    expect(ground.get('background')).toBe('var(--desk-ground)')
    expect([ground.get('position'), ground.get('inset'), ground.get('z-index'), ground.get('pointer-events')]).toEqual(['absolute', '0', '-1', 'none'])
    // The page's edge, then the apps' area, as a hole by the even-odd rule.
    expect(ground.get('clip-path')).toMatch(/^polygon\(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, var\(--l\) var\(--t\), var\(--l\) var\(--b\), var\(--r\) var\(--b\), var\(--r\) var\(--t\), var\(--l\) var\(--t\)\)$/)
    for (const edge of ['top', 'right', 'bottom', 'left']) expect([...ground.values()].join(' ')).toContain(`var(--desk-shell-inset-${edge}, 0px)`)
    // A forced palette sets no ground of its own that would cover the hole.
    expect(RULES.filter(rule => FORCED(rule) && rule.selectors.some(s => /^\.desk-shell\[data-(menu-open|stack-open|dock-hover|overview-over)\]/.test(s)))).toEqual([])
  })

  it('has the host’s backdrop over it and under the chrome and the bar’s strip, never taking a pointer', () => {
    // .desk-shell is fixed, so a stacking context: its z-index -1 layers paint over its own background, in tree
    // order: the ground (::before, first), the backdrop (HostShell draws it before the chrome), the strip (::after, last).
    expect(find(['.desk-shell'])[0]?.decls.get('position')).toBe('fixed')
    const backdrop = find(['.desk-shell-backdrop'])[0]!.decls
    expect([backdrop.get('position'), backdrop.get('z-index'), backdrop.get('pointer-events')]).toEqual(['absolute', '-1', 'none'])
    expect(find(['.desk-shell:has(> .desk-shell-menubar)::after'])[0]?.decls.get('z-index')).toBe('-1')
    // No forced-palette or reduced-transparency rule hides or recolours it: it is the apps' own picture.
    expect(RULES.filter(rule => !plain(rule) && rule.selectors.some(s => s.includes('desk-shell-backdrop')))).toEqual([])
  })

  it('turns the open menus and stack panels to glass over it, and the bar and dock clear, only with no forced palette and full transparency', () => {
    const frost = RULES.filter(rule => rule.selectors.some(s => s.startsWith('.desk-shell[data-frost]')))
    expect(frost.map(rule => rule.selectors)).toEqual([['.desk-shell[data-frost] :is(.desk-menubar, .desk-dock)'], ['.desk-shell[data-frost] :is(.desk-menu, .desk-stack)']])
    for (const rule of frost) {
      expect(inMedia(rule, 'forced-colors: none')).toBe(true)
      expect(inMedia(rule, 'prefers-reduced-transparency: no-preference')).toBe(true)
    }
    const [clear, glass] = frost.map(rule => rule.decls)
    expect([clear!.get('backdrop-filter'), clear!.get('-webkit-backdrop-filter')]).toEqual(['none', 'none'])
    expect(glass!.get('backdrop-filter')).toBe('blur(var(--desk-frost-blur, 48px)) saturate(120%)')
    expect(glass!.get('-webkit-backdrop-filter')).toBe(glass!.get('backdrop-filter'))
    expect(glass!.get('background')).toBe('color-mix(in srgb, var(--desk-surface) var(--desk-frost-tint, 80%), transparent)')
  })
})

describe('the wallpaper the host draws whole (drawsWallpaper)', () => {
  const WALL = 'var(--desk-wallpaper, var(--desk-ground)) center / cover no-repeat'

  it('is under the dock, the bar and the apps’ room, sized to the page, in the layer under the chrome', () => {
    const whole = find(['.desk-shell[data-draws-wallpaper]::after'])[0]!.decls
    expect(whole.get('background')).toBe(WALL)
    expect([whole.get('content'), whole.get('position'), whole.get('inset'), whole.get('z-index'), whole.get('pointer-events'), whole.get('clip-path')]).toEqual(['""', 'absolute', '0', '-1', 'none', 'none'])
    // After the menu bar's strip, which it replaces at the same specificity.
    const strip = find(['.desk-shell:has(> .desk-shell-menubar)::after'])[0]!
    expect(find(['.desk-shell[data-draws-wallpaper]::after'])[0]!.order).toBeGreaterThan(strip.order)
  })

  it('is cut out over the apps’ room while lifted, by the even-odd rule the ground uses, so the live apps show', () => {
    // Lifted for an open menu or stack, the dock's hover and an uncovered overview alike: the four marks the ground's cut takes.
    const lifted = find(['.desk-shell[data-draws-wallpaper][data-menu-open]::after', '.desk-shell[data-draws-wallpaper][data-stack-open]::after', '.desk-shell[data-draws-wallpaper][data-dock-hover]::after', '.desk-shell[data-draws-wallpaper][data-overview-over]::after'])[0]!.decls
    const ground = find(['.desk-shell[data-menu-open]::before', '.desk-shell[data-stack-open]::before', '.desk-shell[data-dock-hover]::before', '.desk-shell[data-overview-over]::before'])[0]!.decls
    for (const name of ['--l', '--t', '--r', '--b', 'clip-path']) expect(lifted.get(name)).toBe(ground.get(name))
  })

  it('leaves the page’s root unpainted, lifted or not, so an app host’s views beneath show through the cut', () => {
    // An app host lifts this whole page over its apps' views: a painted root would fill the cut and hide them.
    // jsdom cascades no pseudo-element, so the cut above is checked as written; the root it cascades.
    document.head.innerHTML = `<style>${CSS}</style>`
    for (const lifted of ['', 'data-menu-open', 'data-stack-open', 'data-dock-hover', 'data-overview-over']) {
      document.body.innerHTML = `<div class="desk-shell" data-draws-wallpaper ${lifted}></div>`
      const root = getComputedStyle(document.documentElement)
      expect(root.getPropertyValue('background')).not.toMatch(/--desk-wallpaper|--desk-ground|Canvas/)
    }
    // Nor under forced colours, where an opaque Canvas would hide them alike.
    expect(RULES.some(rule => rule.selectors.some(s => s.startsWith(':root') && s.includes('data-draws-wallpaper')))).toBe(false)
  })

  it('is under the backdrop picture too, sized to the page, so the apps’ transparent ground frosts as the wallpaper', () => {
    expect(find(['.desk-shell[data-draws-wallpaper] .desk-shell-backdrop'])[0]?.decls.get('background')).toBe(`${WALL} fixed`)
  })

  it('is the palette’s Canvas under forced colours, an opaque ground the apps’ text reads on, after the rules it overrides', () => {
    const forced = find(['.desk-shell[data-draws-wallpaper]::after'], FORCED)[0]!
    expect(forced.decls.get('background')).toBe('Canvas')
    expect(forced.order).toBeGreaterThan(find(['.desk-shell[data-draws-wallpaper]::after'])[0]!.order)
  })
})

describe('the Workspaces dots', () => {
  it('draw the current workspace as a wider pill, its width moving, and the move stopped under reduced motion, after it', () => {
    const pip = find(['.desk-shell-pip'])[0]!
    expect(pip.decls.get('transition')).toMatch(/^width /)
    expect(find(['.desk-shell-pip[data-current]'])[0]!.decls.get('width')).not.toBe(pip.decls.get('width'))
    const stop = find(['.desk-shell-pip'], REDUCED)[0]
    expect(stop?.decls.get('transition')).toBe('none')
    expect(stop!.order).toBeGreaterThan(pip.order)
  })

  it('stay drawn in a forced palette: ButtonText dots and a Highlight pill, after the fills they replace', () => {
    // Under the pointer too: its brighter fill would otherwise be forced to the backing's colour.
    const dot = find(['.desk-shell-pip::before', '.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip::before'], FORCED)[0]
    const pill = find(['.desk-shell-pip[data-current]::before', '.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip[data-current]::before'], FORCED)[0]
    expect(dot?.decls.get('background')).toBe('ButtonText')
    expect(pill?.decls.get('background')).toBe('Highlight')
    expect(dot!.order).toBeGreaterThan(find(['.desk-shell-pip::before'])[0]!.order)
    expect(pill!.order).toBeGreaterThan(find(['.desk-shell-pip[data-current]::before'])[0]!.order)
  })

  it('take their backing and ink from the page’s root, where a theme or the host’s own CSS sets them', () => {
    document.head.innerHTML = `<style>${CSS}</style>`
    document.documentElement.style.setProperty('--desk-shell-dots-backing', 'red')
    document.documentElement.style.setProperty('--desk-shell-dots-ink', 'blue')
    try {
      document.body.innerHTML = '<div class="desk-shell"><div class="desk-shell-workspaces" data-style="dots"></div></div>'
      const dots = getComputedStyle(document.querySelector('.desk-shell-workspaces')!)
      expect(dots.getPropertyValue('--desk-shell-dots-backing').trim()).toBe('red')
      expect(dots.getPropertyValue('--desk-shell-dots-ink').trim()).toBe('blue')
    } finally {
      document.documentElement.style.removeProperty('--desk-shell-dots-backing')
      document.documentElement.style.removeProperty('--desk-shell-dots-ink')
    }
  })

  it('take them from a host’s own :root rule loaded before shell.css, and have their defaults otherwise', () => {
    // As the other parts' restyling properties: read with a default, never declared, so any rule of the host's wins.
    document.head.innerHTML = `<style>:root { --desk-shell-dots-backing: red; --desk-shell-dots-ink: blue; }</style><style>${CSS}</style>`
    document.body.innerHTML = '<div class="desk-shell"><div class="desk-shell-workspaces" data-style="dots"></div></div>'
    const dots = getComputedStyle(document.querySelector('.desk-shell-workspaces')!)
    expect(dots.getPropertyValue('--desk-shell-dots-backing').trim()).toBe('red')
    expect(dots.getPropertyValue('--desk-shell-dots-ink').trim()).toBe('blue')
    expect(find(['.desk-shell-workspaces[data-style="dots"]'])[0]?.decls.get('background')).toBe('var(--desk-shell-dots-backing, rgb(0 0 0 / 72%))')
    expect(find(['.desk-shell-pip[data-current]::before', '.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip[data-current]::before'])[0]?.decls.get('background')).toBe('var(--desk-shell-dots-ink, #fff)')
  })

  it('leave a bottom dock room as wide as their row, border and padding included, for 2, 3 and 6 workspaces', () => {
    const px = (value: string | undefined) => {
      const match = /(-?[\d.]+)px/.exec(value ?? '')
      if (!match) throw new Error(`no px in ${value}`)
      return Number(match[1])
    }
    const button = find(['.desk-shell-workspaces'])[0]!
    const row = find(['.desk-shell-workspaces[data-style="dots"]'])[0]!
    // The row's width is its content's: its own width is auto, its box its border's.
    expect(row.decls.get('width')).toBe('auto')
    expect(button.decls.get('box-sizing')).toBe('border-box')
    const border = px(row.decls.get('border') ?? button.decls.get('border'))
    const padding = px(row.decls.get('padding')?.split(' ')[1])
    const dot = px(find(['.desk-shell-pip'])[0]!.decls.get('width'))
    const pill = px(find(['.desk-shell-pip[data-current]'])[0]!.decls.get('width'))
    const room = find(['.desk-shell[data-dock-side="bottom"]:has(> .desk-shell-workspaces[data-style="dots"])'])[0]!.decls.get('--desk-shell-workspaces-room')!
    for (const count of [2, 3, 6]) {
      // The room, less the dock's offset it adds: a calc of px and the count alone, worked out here.
      const sum = room.replace(/^calc\((.*)\)$/, '$1').replace(/ \+ var\(--desk-dock-offset\)$/, '').replace(/var\(--desk-shell-workspaces-count\)/g, String(count)).replace(/px/g, '')
      expect(sum).toMatch(/^[\d\s+*()-]+$/)
      expect(new Function(`return ${sum}`)(), `${count} workspaces`).toBe(2 * border + 2 * padding + pill + (count - 1) * dot)
    }
  })

  it('take their width as their room beside a bottom dock only: a side dock keeps the button’s, which is taller than the row', () => {
    document.head.innerHTML = `<style>${CSS}</style>`
    const room = (side: string) => {
      document.body.innerHTML = `<div class="desk-shell" data-dock-side="${side}"><div class="desk-shell-workspaces" data-corner="bottom-left" data-style="dots"></div></div>`
      return getComputedStyle(document.querySelector('.desk-shell')!).getPropertyValue('--desk-shell-workspaces-room').trim()
    }
    expect(room('bottom')).toMatch(/--desk-shell-workspaces-count/)
    expect(room('left')).toBe(find(['.desk-shell']).find(rule => rule.decls.has('--desk-shell-workspaces-room'))!.decls.get('--desk-shell-workspaces-room'))
    expect(room('right')).toBe(room('left'))
  })

  it('show the focus on the whole control, as the button does: no dot takes it', () => {
    expect(find(['.desk-shell-workspaces:focus-visible'])[0]?.decls.get('outline')).toMatch(/var\(--desk-focus-ring\)/)
    expect(RULES.some(rule => rule.selectors.some(sel => /desk-shell-pip.*:focus/.test(sel)))).toBe(false)
  })

  it('brighten together under the pointer, the pill still brightest, in a forced palette left to it', () => {
    const hover = find(['.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip::before'])[0]
    expect(hover?.decls.get('background')).toMatch(/75%/)
    const pill = find(['.desk-shell-pip[data-current]::before', '.desk-shell-workspaces[data-style="dots"]:hover .desk-shell-pip[data-current]::before'])[0]!
    expect(pill.order).toBeGreaterThan(hover!.order)
  })
})

describe('a dot’s preview (gone with #193)', () => {
  it('has no rules left', () => {
    expect(RULES.some(rule => rule.selectors.some(sel => sel.includes('desk-shell-peek')))).toBe(false)
  })
})

describe('the overview’s tiles', () => {
  it('draw the wallpaper under each picture when the host draws it, as the page has it around the desktop area, clipped to the tile', () => {
    const wall = find(['.desk-overview-wall'])[0]!.decls
    expect(wall.get('background')).toBe('var(--desk-wallpaper, var(--desk-ground)) center / cover no-repeat')
    expect(wall.get('inset')).toBe('calc(-1 * var(--t)) calc(-1 * var(--r)) calc(-1 * var(--b)) calc(-1 * var(--l))')
    expect(wall.get('clip-path')).toBe(`inset(var(--t) var(--r) var(--b) var(--l) round ${find(['.desk-overview-tile'])[0]!.decls.get('border-radius')})`)
    for (const edge of ['top', 'right', 'bottom', 'left']) expect([...wall.values()].join(' ')).toContain(`var(--desk-overview-page-${edge}, 0px)`)
    expect(find(['.desk-overview[data-draws-wallpaper] .desk-overview-note'])[0]?.decls.get('background')).toBe('none')
    expect(find(['.desk-overview-wall', '.desk-overview[data-draws-wallpaper] .desk-overview-note'], FORCED)[0]?.decls.get('background')).toBe('Canvas')
  })

  it('are drawn under the perspective the titles are placed by', () => {
    expect(find(['.desk-overview'])[0]?.decls.get('perspective')).toBe(`${OVERVIEW_PERSPECTIVE}px`)
  })

  const RAISED = ['.desk-overview-tile:focus-visible', '.desk-overview-tile:not(:disabled):hover']
  /** The tile under the pointer without the focus, whose ring alone is soft. */
  const POINTED = '.desk-overview-tile:not(:disabled):not(:focus-visible):hover'

  it('raise the tile under the pointer as the focused one, in one shared rule: a ring and a lift', () => {
    const shared = find(RAISED)
    expect(shared).toHaveLength(1)
    expect(shared[0]!.decls.get('outline')).toMatch(/^\d+px solid /)
    expect(shared[0]!.decls.get('translate')).toMatch(/^0 -\d+px$/)
    // No other rule raises a tile on its own: the pointer's rule only softens the ring's colour.
    expect(RULES.filter(rule => plain(rule) && rule !== shared[0] && rule.selectors.some(s => /^\.desk-overview-tile:.*(focus-visible|hover)$/.test(s)))
      .map(rule => [...rule.decls.keys()])).toEqual([['outline-color']])
  })

  it('ring the focused tile in the focus ring, as every focus ring is; a soft ring, too faint on the fog for the focus, is the pointer’s alone', () => {
    // Measured on the fog, light and dark: the ring 3.9:1 or more for the accents people pick, the accent at 55% under 2:1.
    expect(find(RAISED)[0]!.decls.get('outline')).toMatch(/ solid var\(--desk-focus-ring\)$/)
    const soft = find([POINTED])
    expect(soft).toHaveLength(1)
    expect(soft[0]!.decls.get('outline-color')).toMatch(/^color-mix\(in srgb, var\(--desk-accent\) \d+%, transparent\)$/)
  })

  it('raise on hover only where the pointer hovers, never while the tiles are disabled', () => {
    expect(RAISED[1]).toContain(':not(:disabled)')
    const off = find(['.desk-overview-tile:not(:focus-visible):hover'], within('not (hover: hover)'))[0]
    expect(off?.decls.get('outline')).toBe('none')
    expect(off?.decls.get('translate')).toBe('none')
    expect(off!.order).toBeGreaterThan(find(RAISED)[0]!.order)
  })

  it('lift on the shell’s curve, stopped under reduced motion, after the rule that moves it', () => {
    const tile = find(['.desk-overview-tile'])[0]!
    expect(tile.decls.get('transition')).toMatch(/^translate .*var\(--desk-ease\)/)
    expect(tile.decls.get('cursor')).toBe('default')
    const stop = find(['.desk-overview-tile'], REDUCED)[0]
    expect(stop?.decls.get('transition')).toBe('none')
    expect(stop!.order).toBeGreaterThan(tile.order)
  })

  it('ring in the system highlight in a forced palette, after the ring it replaces', () => {
    // The pointer's soft colour too, whose selector outweighs the others.
    const forced = find([...RAISED, POINTED], FORCED)[0]
    expect(forced?.decls.get('outline-color')).toBe('Highlight')
    expect(forced!.order).toBeGreaterThan(find([POINTED])[0]?.order ?? Infinity)
  })

  it('keep each title clear of the raised tile’s ring, which a forced palette’s backplate behind the title would cut', () => {
    // The overview scales a small tile's title up: from its top, below the ring, so it grows away from it.
    const ring = find(RAISED)[0]!
    const reach = parseFloat(ring.decls.get('outline-offset') ?? '') + parseFloat(ring.decls.get('outline') ?? '')
    const title = find(['.desk-overview-title'])[0]!
    expect(title.decls.get('transform-origin')).toBe('top')
    expect(Number(/^calc\(100% \+ (\d+)px\)$/.exec(title.decls.get('top') ?? '')?.[1])).toBeGreaterThan(reach)
  })

  /*
   * desk#573: the zoom writes --desk-overview-depth on each tile every frame, and the shadow, as big as the tile and
   * under its picture, fades in by it. Drawn into the tile's own layer, that fade redrew the whole tile every frame;
   * and an SVG blur, as the mask, is redrawn at the tile's size each time, about a second's work for a software
   * renderer. On a layer of its own, with a bitmap mask, the tile is drawn once and the frames only move it.
   */
  it('fade each shadow in on a layer of its own, masked by a picture and not an SVG filter, so a zoom frame never redraws the tile', () => {
    const shadow = find(['.desk-overview-shadow'])[0]!.decls
    expect(shadow.get('opacity')).toBe('var(--desk-overview-depth, 0)')
    expect(shadow.get('will-change')).toBe('opacity')
    const mask = shadow.get('-webkit-mask-box-image') ?? ''
    expect(mask).toMatch(/^url\("data:image\/png;base64,[A-Za-z0-9+/]+=*"\) 60 fill \/ 60px$/)
    expect(CSS).not.toMatch(/feGaussianBlur/)
  })

  it('keep a title to its box, which the overview sets to the part of the tile in view', () => {
    const title = find(['.desk-overview-title'])[0]!
    expect(title.decls.get('overflow')).toBe('hidden')
    expect(title.decls.get('text-overflow')).toBe('ellipsis')
  })
})
