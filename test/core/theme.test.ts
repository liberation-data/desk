// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { appliedTheme, applyTheme } from '../../src/core/index.js'
import { DERIVED_TOKENS, THEME_INPUTS } from '../../src/core/theme.js'

const root = () => document.documentElement
const wallpaper = () => root().style.getPropertyValue('--desk-wallpaper')

afterEach(() => {
  applyTheme({ mode: 'light', look: 'mac', tokens: {} })
})

describe('applyTheme and the wallpaper', () => {
  it('wears a wallpaper carried as a token, as appliedTheme sends a colour or gradient one', () => {
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-wallpaper': 'linear-gradient(red, blue)' } })
    expect(wallpaper()).toBe('linear-gradient(red, blue)')
  })

  it('wears again the colour wallpaper appliedTheme passes on', () => {
    applyTheme({ mode: 'dark', look: 'mac', tokens: {}, wallpaper: '#123456' })
    const passed = appliedTheme()
    expect(passed.tokens['--desk-wallpaper']).toBe('#123456')
    applyTheme({ mode: 'light', look: 'mac', tokens: {} })
    applyTheme(passed)
    expect(wallpaper()).toBe('#123456')
  })

  it('takes the wallpaper field over the token when a theme has both', () => {
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-wallpaper': 'red' }, wallpaper: '#123456' })
    expect(wallpaper()).toBe('#123456')
  })

  it('takes a wallpaper off when the next theme names none, field or token', () => {
    applyTheme({ mode: 'dark', look: 'mac', tokens: {}, wallpaper: '/paper.jpg' })
    expect(wallpaper()).toBe('url("/paper.jpg")')
    applyTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-wallpaper': 'red' } })
    expect(wallpaper()).toBe('red')
    applyTheme({ mode: 'dark', look: 'mac', tokens: {} })
    expect(wallpaper()).toBe('')
  })
})

describe('appliedTheme, with Desk’s stylesheet on the page', () => {
  const sheets = readdirSync('src/css', { recursive: true }).filter(name => name.endsWith('.css')).map(file => readFileSync(`src/css/${file}`, 'utf8'))
  let made: Element[] = []
  // Desk's own tokens, and an app that sets its accent and inputs on its desk element, not the root.
  const page = (app: string) => {
    const style = document.createElement('style')
    style.textContent = `${readFileSync('src/css/tokens.css', 'utf8')}\n.app-desk { ${app} }`
    const desk = document.createElement('div')
    desk.className = 'app-desk'
    document.head.append(style)
    document.body.append(desk)
    made = [style, desk]
    return desk
  }
  afterEach(() => {
    made.forEach(element => element.remove())
    made = []
  })

  it('publishes the inputs an app sets on its own desk element, where no rule on the root names them (#411)', () => {
    const desk = page('--desk-accent: #ff2d55; --desk-accent-fill: #a01030; --desk-link-ink: #0a58ca; --desk-control-edge: url("https://elsewhere.example/a.png")')
    const { tokens } = appliedTheme(desk)
    expect(tokens).toMatchObject({ '--desk-accent': '#ff2d55', '--desk-accent-fill': '#a01030', '--desk-link-ink': '#0a58ca' })
    // One that would load something is left out, as any token is; one the app doesn't set isn't sent empty.
    expect(tokens).not.toHaveProperty('--desk-control-edge')
    expect(tokens).not.toHaveProperty('--desk-stage-ink')
  })

  it('publishes none of the tokens Desk works out on each part, which a receiver works out again (#412)', () => {
    const desk = page('--desk-accent: #ff2d55')
    for (const theme of [appliedTheme(), appliedTheme(desk)]) for (const name of DERIVED_TOKENS) expect(theme.tokens).not.toHaveProperty(name)
    // Worn, the receiver's root takes the accent and works out its own, by the rule on :root.
    const passed = appliedTheme(desk)
    applyTheme(passed)
    expect(root().style.getPropertyValue('--desk-accent')).toBe('#ff2d55')
    for (const name of DERIVED_TOKENS) expect(root().style.getPropertyValue(name)).toBe('')
  })

  it('names as inputs only tokens Desk never declares and reads with a fallback, and as derived those the shared rule works out', () => {
    for (const name of THEME_INPUTS) {
      expect(sheets.some(css => css.includes(`${name}:`)), name).toBe(false)
      expect(sheets.some(css => css.includes(`var(${name},`)), name).toBe(true)
    }
    const derived = new Set<string>()
    for (const [, body] of readFileSync('src/css/tokens.css', 'utf8').matchAll(/:is\(:root,[^{]*\{([^}]*)\}/g))
      for (const [, name] of body!.matchAll(/(--desk-[\w-]+)\s*:/g)) derived.add(name!)
    expect([...derived].sort()).toEqual([...DERIVED_TOKENS].sort())
  })
})
