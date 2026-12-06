// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { appliedTheme, applyTheme } from '../../src/core/index.js'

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
