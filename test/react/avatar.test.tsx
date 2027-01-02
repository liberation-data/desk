// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Avatar, avatarInitials, TokenField } from '../../src/react/index.js'
import { contrast, fromOklch, hex, mix, mixOklab, oklch } from '../contrast.js'
import type { Rgb } from '../contrast.js'
import { inMedia, parse, PARTS, winner } from '../stylesheet.js'
import type { CatalogEntry } from '../../website/src/catalog/types.js'

/*
 * An avatar for a person or an agent (desk#614): initials, or the app's own picture or mark, in a circle for a person
 * and a rounded square for an agent. A picture of who, never a control: its name is its label, or it is hidden where
 * the name is written beside it.
 */

afterEach(cleanup)

const avatar = (container: HTMLElement) => container.querySelector<HTMLElement>('.desk-avatar')!
const shown = (container: HTMLElement) => container.querySelector('.desk-avatar-initials')?.textContent

describe('avatarInitials', () => {
  it('takes the first letter of each of the first two words', () => {
    expect(avatarInitials('Alex Rivera')).toBe('AR')
    expect(avatarInitials('Alex Rivera Lee')).toBe('AR')
    expect(avatarInitials('Build bot 2')).toBe('BB')
  })

  it('takes one letter for a one-word name', () => {
    expect(avatarInitials('Alex')).toBe('A')
    expect(avatarInitials('Sam')).toBe('S')
  })

  it('splits on anything that isn’t a letter, spaces at either end and between included', () => {
    expect(avatarInitials('  Alex   Rivera  ')).toBe('AR')
    expect(avatarInitials('alex-rivera')).toBe('AR')
    expect(avatarInitials('2 Sam')).toBe('S')
    expect(avatarInitials('🚀 Sam Lee')).toBe('SL')
  })

  it('skips what is in brackets, a note on the name rather than a part of it (desk#614)', () => {
    expect(avatarInitials('Sam (ops)')).toBe('S')
    expect(avatarInitials('Alex Rivera (design)')).toBe('AR')
    expect(avatarInitials('[bot] Build')).toBe('B')
    expect(avatarInitials('Alex {away} Rivera')).toBe('AR')
    // Full-width brackets, as a Chinese or Japanese keyboard types them.
    expect(avatarInitials('Sam（ops）')).toBe('S')
    expect(avatarInitials('［bot］ Build')).toBe('B')
    expect(avatarInitials('Alex ｛away｝ Rivera')).toBe('AR')
    // Nothing outside the brackets: what is in them, rather than a question mark.
    expect(avatarInitials('(ops)')).toBe('O')
    expect(avatarInitials('[build bot]')).toBe('BB')
  })

  it('upper-cases, keeping a letter that grows when upper-cased as it is', () => {
    expect(avatarInitials('sam lee')).toBe('SL')
    // ß upper-cases to SS: two letters for one would read as two initials.
    expect(avatarInitials('ßam')).toBe('ß')
  })

  it('upper-cases the same in every locale, so a server and a browser draw the same initials', () => {
    // A default locale of Turkish, where i upper-cases to İ.
    const inLocale = String.prototype.toLocaleUpperCase
    const spy = vi.spyOn(String.prototype, 'toLocaleUpperCase').mockImplementation(function (this: string) {
      return inLocale.call(this, 'tr')
    })
    try {
      expect(avatarInitials('ivy irwin')).toBe('II')
    } finally {
      spy.mockRestore()
    }
  })

  it('reads an address by its part before the @', () => {
    expect(avatarInitials('alex@example.org')).toBe('A')
    expect(avatarInitials('alex.rivera@example.org')).toBe('AR')
    expect(avatarInitials('  sam_lee@example.org ')).toBe('SL')
  })

  it('keeps a letter whole with the marks that combine with it', () => {
    // É written as E and a combining acute: one letter, not an E and a stray accent.
    expect(avatarInitials('E\u0301mile Rivera')).toBe('E\u0301R')
    expect(avatarInitials('Zoë')).toBe('Z')
  })

  it('takes one character of a Chinese, Japanese or Korean name, never a pick of two', () => {
    expect(avatarInitials('山田太郎')).toBe('山')
    expect(avatarInitials('山田 太郎')).toBe('山')
    expect(avatarInitials('김민수')).toBe('김')
    expect(avatarInitials('さくら')).toBe('さ')
  })

  it('takes the first letters of a right-to-left name in their order, for the bidi algorithm to draw', () => {
    expect(avatarInitials('سارة لي')).toBe('سل')
    expect(avatarInitials('נועה לוי')).toBe('נל')
  })

  it('is a question mark where nothing is left, never empty', () => {
    expect(avatarInitials('')).toBe('?')
    expect(avatarInitials('   ')).toBe('?')
    expect(avatarInitials('🚀')).toBe('?')
    expect(avatarInitials('2024')).toBe('?')
    expect(avatarInitials('@example.org')).toBe('?')
  })
})

describe('Avatar', () => {
  it('is a picture named by the name, its initials hidden from the reader', () => {
    const { container } = render(<Avatar name="Alex Rivera" />)
    const img = screen.getByRole('img', { name: 'Alex Rivera' })
    expect(img).toBe(avatar(container))
    expect(shown(container)).toBe('AR')
    expect(container.querySelector('.desk-avatar-initials')?.getAttribute('aria-hidden')).toBe('true')
    // Its own direction, so a right-to-left name's letters are in the bidi algorithm's order.
    expect(container.querySelector('.desk-avatar-initials')?.getAttribute('dir')).toBe('auto')
  })

  it('is hidden from the reader where the name is written beside it', () => {
    const { container } = render(<Avatar name="Alex Rivera" decorative />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(avatar(container).getAttribute('aria-hidden')).toBe('true')
    expect(avatar(container).hasAttribute('role')).toBe(false)
    expect(avatar(container).hasAttribute('aria-label')).toBe(false)
  })

  it('is a person’s circle unless it is an agent’s square, at the regular size unless asked', () => {
    const { container, rerender } = render(<Avatar name="Alex Rivera" />)
    expect(avatar(container).dataset.kind).toBe('person')
    expect(avatar(container).dataset.size).toBe('regular')
    rerender(<Avatar name="Build bot 2" kind="agent" size="large" />)
    expect(avatar(container).dataset.kind).toBe('agent')
    expect(avatar(container).dataset.size).toBe('large')
    rerender(<Avatar name="Build bot 2" kind="agent" size="small" />)
    expect(avatar(container).dataset.size).toBe('small')
  })

  it('takes its fill from the tone asked for, else from a palette by the seed, the name unless given', () => {
    const { container, rerender } = render(<Avatar name="Alex Rivera" tone="accent" />)
    expect(avatar(container).dataset.tone).toBe('accent')
    expect(avatar(container).hasAttribute('data-hue')).toBe(false)
    rerender(<Avatar name="Alex Rivera" />)
    expect(avatar(container).hasAttribute('data-tone')).toBe(false)
    const hue = avatar(container).dataset.hue
    expect(Number(hue)).toBeGreaterThanOrEqual(1)
    expect(Number(hue)).toBeLessThanOrEqual(8)
    // Stable: the same name, the same hue, on another render.
    cleanup()
    expect(avatar(render(<Avatar name="Alex Rivera" />).container).dataset.hue).toBe(hue)
    expect(avatar(render(<Avatar name="Alex Rivera" seed="Alex Rivera" />).container).dataset.hue).toBe(hue)
  })

  const hueOf = (seed: string) => {
    const hue = avatar(render(<Avatar name="Alex" seed={seed} />).container).dataset.hue
    cleanup()
    return hue
  }

  it('gives two people of one name different hues by their seeds', () => {
    expect(hueOf('contact-1')).not.toBe(hueOf('contact-2'))
  })

  it('keeps a seed’s hue from one version to the next: a person’s colour doesn’t change on an update', () => {
    expect(['', 'a', 'Alex', 'Alex Rivera', 'Sam Lee', 'contact-1', 'contact-2', 'Build bot 2'].map(hueOf)).toEqual(['4', '4', '2', '6', '1', '5', '2', '5'])
  })

  it('chooses by every bit of the seed, so ids a step of eight apart don’t share a hue', () => {
    // A hash read by its low three bits alone would give every one of these the same hue: their characters agree there.
    expect(new Set(['a', 'i', 'q', 'y'].map(hueOf)).size).toBeGreaterThan(1)
    expect(new Set(['contact-1', 'contact-9', 'contact-A', 'contact-I', 'contact-Q'].map(hueOf)).size).toBeGreaterThan(1)
    // Spread over all eight.
    expect(new Set(Array.from({ length: 64 }, (_, n) => hueOf(`contact-${n}`))).size).toBe(8)
  })

  it('wears the app’s own colours as custom properties on itself, over the tone and the seed', () => {
    const { container } = render(<Avatar name="Build bot 2" kind="agent" tone="ok" background="#123456" foreground="rgb(250 250 250)" />)
    const style = avatar(container).style
    expect(style.getPropertyValue('--desk-avatar-background')).toBe('#123456')
    expect(style.getPropertyValue('--desk-avatar-foreground')).toBe('rgb(250 250 250)')
    // Not as colours of its children's.
    expect(container.querySelector<HTMLElement>('.desk-avatar-initials')!.getAttribute('style')).toBeNull()
  })

  it('draws the app’s own content in place of the initials, as text or a picture, still named by the name', () => {
    const { container, rerender } = render(<Avatar name="Build bot 2" kind="agent">BT</Avatar>)
    expect(shown(container)).toBe('BT')
    expect(screen.getByRole('img', { name: 'Build bot 2' })).toBe(avatar(container))
    rerender(
      <Avatar name="Build bot 2" kind="agent">
        <svg data-testid="pattern" viewBox="0 0 5 5"><rect width="1" height="1" /></svg>
      </Avatar>,
    )
    const pattern = screen.getByTestId('pattern')
    expect(pattern.closest('[aria-hidden="true"]')).toBe(container.querySelector('.desk-avatar-initials'))
    expect(container.querySelector('.desk-avatar-initials')?.textContent).toBe('')
    expect(screen.getByRole('img', { name: 'Build bot 2' })).toBe(avatar(container))
  })

  it('shows the initials until its picture loads, then the picture, with no words of its own', () => {
    const { container } = render(<Avatar name="Alex Rivera" src="data:image/png;base64,AAAA" />)
    const picture = container.querySelector('img')!
    expect(picture.getAttribute('alt')).toBe('')
    expect(picture.getAttribute('loading')).toBe('lazy')
    expect(picture.getAttribute('decoding')).toBe('async')
    expect(picture.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(picture.hasAttribute('data-loaded')).toBe(false)
    expect(shown(container)).toBe('AR')
    fireEvent.load(picture)
    expect(picture.hasAttribute('data-loaded')).toBe(true)
    // Still named by the name alone.
    expect(screen.getByRole('img', { name: 'Alex Rivera' })).toBe(avatar(container))
  })

  it('falls back to the initials for good when its picture fails, never a broken picture', () => {
    const { container } = render(<Avatar name="Alex Rivera" src="https://example.org/missing.png" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(shown(container)).toBe('AR')
  })

  it('starts again with a new picture: the initials until it loads, and a failed one forgotten', () => {
    const { container, rerender } = render(<Avatar name="Alex Rivera" src="https://example.org/a.png" />)
    fireEvent.load(container.querySelector('img')!)
    rerender(<Avatar name="Alex Rivera" src="https://example.org/b.png" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.org/b.png')
    expect(container.querySelector('img')?.hasAttribute('data-loaded')).toBe(false)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    rerender(<Avatar name="Alex Rivera" src="https://example.org/c.png" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.org/c.png')
  })

  it('tries a picture again when it comes back after another, or after none', () => {
    const { container, rerender } = render(<Avatar name="Alex Rivera" src="https://example.org/a.png" />)
    fireEvent.error(container.querySelector('img')!)
    // Another, not yet loaded or failed, then the first again: a new src, so it is tried.
    rerender(<Avatar name="Alex Rivera" src="https://example.org/b.png" />)
    rerender(<Avatar name="Alex Rivera" src="https://example.org/a.png" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.org/a.png')
    fireEvent.error(container.querySelector('img')!)
    rerender(<Avatar name="Alex Rivera" />)
    rerender(<Avatar name="Alex Rivera" src="https://example.org/a.png" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.org/a.png')
  })

  it('shows a picture that loaded before it was watched, as one hydrated from the server’s page', () => {
    const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
    const natural = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth')
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true })
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 64 })
    try {
      const { container } = render(<Avatar name="Alex Rivera" src="https://example.org/a.png" />)
      expect(container.querySelector('img')?.hasAttribute('data-loaded')).toBe(true)
    } finally {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', complete!)
      Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', natural!)
    }
  })

  it('drops a picture that failed before it was watched, as one hydrated from the server’s page', () => {
    const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true })
    try {
      // Complete with no width: the browser has given up on it, and fires no error for React to hear.
      const { container } = render(<Avatar name="Alex Rivera" src="https://example.org/missing.png" />)
      expect(container.querySelector('img')).toBeNull()
      expect(shown(container)).toBe('AR')
    } finally {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', complete!)
    }
  })

  it('takes an empty src as no picture: an app’s contact with no photo', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { container } = render(<Avatar name="Alex Rivera" src="" />)
      expect(container.querySelector('img')).toBeNull()
      expect(shown(container)).toBe('AR')
      // React warns of an empty src, which would fetch the page again.
      expect(error).not.toHaveBeenCalled()
    } finally {
      error.mockRestore()
    }
  })

  it('draws two letters of a joining script apart, a zero-width non-joiner between them, where its initials stay two letters', () => {
    // Arabic's letters join: drawn side by side, سل would be one joined word, not two initials.
    expect(avatarInitials('سارة لي')).toBe('سل')
    const { container, rerender } = render(<Avatar name="سارة لي" />)
    expect(shown(container)).toBe('س\u200cل')
    rerender(<Avatar name="ܫܡܥܘܢ ܟܐܦܐ" />)
    expect(shown(container)).toBe('ܫ\u200cܟ')
    // Scripts that don't join are drawn as they are.
    rerender(<Avatar name="נועה לוי" />)
    expect(shown(container)).toBe('נל')
    rerender(<Avatar name="Alex Rivera" />)
    expect(shown(container)).toBe('AR')
    // One letter has nothing to join.
    rerender(<Avatar name="سارة" />)
    expect(shown(container)).toBe('س')
  })

  it('shows the picture over the app’s own content once it loads, and that content until then and if it fails', () => {
    const { container, rerender } = render(<Avatar name="Build bot 2" kind="agent" src="https://example.org/a.png">BT</Avatar>)
    expect(shown(container)).toBe('BT')
    expect(container.querySelector('img')?.hasAttribute('data-loaded')).toBe(false)
    fireEvent.load(container.querySelector('img')!)
    expect(container.querySelector('img')?.hasAttribute('data-loaded')).toBe(true)
    rerender(<Avatar name="Build bot 2" kind="agent" src="https://example.org/b.png">BT</Avatar>)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(shown(container)).toBe('BT')
  })

  it('keeps the class an app gives it', () => {
    const { container } = render(<Avatar name="Alex Rivera" className="mail-sender" />)
    expect(avatar(container).classList.contains('mail-sender')).toBe(true)
  })

  it('is a TokenField suggestion’s picture, small and hidden, the option named by its words alone', async () => {
    interface Person { readonly name: string; readonly address: string }
    const SAM: Person = { name: 'Sam Lee', address: 'sam@example.org' }
    function Field() {
      const [value, setValue] = useState<Person[]>([])
      return (
        <TokenField<Person>
          label="To"
          value={value}
          onChange={setValue}
          parse={text => [{ name: '', address: text }]}
          format={person => person.name || person.address}
          suggest={() => [SAM]}
          suggestionDetail={() => ''}
          suggestionIcon={person => <Avatar name={person.name} size="small" decorative />}
        />
      )
    }
    render(<Field />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await act(() => user.keyboard('sa'))
    const option = screen.getByRole('option', { name: 'Sam Lee' })
    expect(option.querySelector('.desk-avatar')?.getAttribute('data-size')).toBe('small')
    expect(option.querySelector('.desk-avatar-initials')?.textContent).toBe('SL')
  })
})

describe('Avatar’s stylesheet', () => {
  const RULES = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
  const mine = RULES.filter(rule => rule.selectors.some(selector => selector.includes('.desk-avatar')))
  const FORCED = 'forced-colors: active'
  /** A token's value on the root, light or dark. */
  const root = (name: string, dark = false) =>
    RULES.filter(rule => rule.part === 'tokens' && rule.decls.has(name) && rule.opened.some(s => (dark ? s === ':root[data-theme="dark"]' : s === ':root')) && !rule.at.length).at(-1)?.decls.get(name)
  const rootOr = (name: string, dark: boolean) => root(name, dark) ?? root(name)
  const decl = (selector: string, name: string) => mine.filter(rule => !rule.at.length && rule.selectors.includes(selector)).at(-1)?.decls.get(name)

  it('has rules', () => {
    expect(mine.length).toBeGreaterThan(0)
  })

  it('is laid out in logical properties, so it mirrors in right to left', () => {
    const PHYSICAL = /^(margin|padding|border|inset)-(left|right)|^(left|right)$|^text-align$|^float$|^(width|height|min-width|max-width|min-height|max-height)$/
    for (const rule of mine) for (const name of rule.decls.keys()) expect(name, `${rule.selectors.join(', ')} { ${name} }`).not.toMatch(PHYSICAL)
  })

  it('is 24, 32 and 44 at the default text size, times the text size, as a control that holds text is', () => {
    expect(decl('.desk-avatar[data-size="small"]', '--desk-avatar-size')).toBe('calc(24px * var(--desk-text-scale))')
    expect(decl('.desk-avatar', '--desk-avatar-size')).toBe('calc(32px * var(--desk-text-scale))')
    expect(decl('.desk-avatar[data-size="large"]', '--desk-avatar-size')).toBe('calc(44px * var(--desk-text-scale))')
    expect(decl('.desk-avatar', 'inline-size')).toBe('var(--desk-avatar-size)')
    expect(decl('.desk-avatar', 'block-size')).toBe('var(--desk-avatar-size)')
  })

  it('sets its initials in the system font, semibold, on one line, from the type scale: caption, small and title by size', () => {
    expect(decl('.desk-avatar', 'font-family')).toBe('var(--desk-font)')
    expect(decl('.desk-avatar', 'font-weight')).toBe('600')
    expect(decl('.desk-avatar', 'white-space')).toBe('nowrap')
    expect(decl('.desk-avatar[data-size="small"]', '--desk-avatar-text')).toBe('var(--desk-text-caption)')
    expect(decl('.desk-avatar', '--desk-avatar-text')).toBe('var(--desk-text-small)')
    expect(decl('.desk-avatar[data-size="large"]', '--desk-avatar-text')).toBe('var(--desk-text-title)')
  })

  it('keeps its initials inside the shape: the size’s step, or 0.41 of the avatar where the step would be cut (scripts/avatar-check.mjs measures it)', () => {
    // The step is redefined on the initials where it can be seen (HIG.md §2), so the size is still a type token's.
    expect(decl('.desk-avatar-initials', '--desk-text-caption')).toBe('min(var(--desk-avatar-text), calc(var(--desk-avatar-size) * var(--desk-avatar-share, 0.41)))')
    // The neutral tone's edge is drawn inside the shape, so its letters are held a little smaller, clear of the edge too.
    expect(decl('.desk-avatar[data-tone="neutral"]', '--desk-avatar-share')).toBe('0.38')
    expect(decl('.desk-avatar-initials', 'font-size')).toBe('var(--desk-text-caption)')
    // No size of its own on the avatar itself: an app's letters or mark take the initials'.
    expect(decl('.desk-avatar', 'font-size')).toBeUndefined()
  })

  it('is a circle for a person and a rounded square for an agent, the same in every look', () => {
    expect(decl('.desk-avatar', 'border-radius')).toBe('50%')
    expect(decl('.desk-avatar[data-kind="agent"]', 'border-radius')).toBe('22%')
    const looks = RULES.filter(rule => rule.part === 'looks' && rule.selectors.some(selector => selector.includes('.desk-avatar')))
    expect(looks).toEqual([])
  })

  it('is not drawn while hidden', () => {
    expect(decl('.desk-avatar[hidden]', 'display')).toBe('none')
  })

  it('covers the initials with the picture once it has loaded, cropped to the shape', () => {
    expect(decl('.desk-avatar', 'overflow')).toBe('hidden')
    expect(decl('.desk-avatar-picture', 'object-fit')).toBe('cover')
    expect(decl('.desk-avatar-picture', 'opacity')).toBe('0')
    expect(decl('.desk-avatar-picture[data-loaded]', 'opacity')).toBe('1')
  })

  it('paints the app’s colours first, then the tone’s or the hue’s', () => {
    expect(decl('.desk-avatar', 'background')).toBe('var(--desk-avatar-background, var(--desk-avatar-fill))')
    expect(decl('.desk-avatar', 'color')).toBe('var(--desk-avatar-foreground, var(--desk-avatar-ink))')
  })

  it('colours from tokens, not colours of its own', () => {
    const colours = mine.flatMap(rule => [...rule.decls].filter(([name]) => /color|background|border|fill|ink/.test(name)).map(([, value]) => value))
    for (const value of colours) expect(value, value).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i)
  })

  it('works the filled accent out on itself, so an accent set round an avatar is the one its accent tone takes', () => {
    const defining = RULES.filter(rule => rule.part === 'tokens' && rule.decls.has('--desk-accent-filled'))
    expect(defining.length).toBeGreaterThan(0)
    for (const rule of defining) expect(rule.opened.join(',')).toMatch(/[ (,]\.desk-avatar[,)]/)
  })

  it('keeps its shape in a forced palette, where its fill is dropped', () => {
    const forced = mine.filter(rule => inMedia(rule, FORCED) && rule.selectors.includes('.desk-avatar'))
    expect(forced.some(rule => rule.decls.get('outline') === '1px solid currentColor')).toBe(true)
  })

  describe('holds its initials at 4.5:1 on its fill', () => {
    const SURFACE = { light: hex(root('--desk-surface')!), dark: hex(root('--desk-surface', true)!) }
    const INK = { light: hex(root('--desk-ink')!), dark: hex(root('--desk-ink', true)!) }
    const share = (value: string) => Number(/(\d+)%/.exec(value)![1]) / 100

    it('in each of the palette’s eight hues, light and dark', () => {
      for (const dark of [false, true])
        for (let n = 1; n <= 8; n++) {
          const fill = hex(rootOr(`--desk-avatar-${n}`, dark)!)
          const ink = hex(rootOr('--desk-on-avatar', dark)!)
          expect(contrast(ink, fill), `hue ${n}${dark ? ', dark' : ''}`).toBeGreaterThanOrEqual(4.5)
          expect(decl(`.desk-avatar[data-hue="${n}"]`, '--desk-avatar-fill')).toBe(`var(--desk-avatar-${n})`)
          expect(decl(`.desk-avatar[data-hue="${n}"]`, '--desk-avatar-ink')).toBe('var(--desk-on-avatar)')
        }
    })

    it('neutral: a quiet fill of the ink, with the ink', () => {
      const fill = decl('.desk-avatar[data-tone="neutral"]', '--desk-avatar-fill')!
      expect(fill).toMatch(/^color-mix\(in srgb, var\(--desk-ink\) \d+%, var\(--desk-surface\)\)$/)
      expect(decl('.desk-avatar[data-tone="neutral"]', '--desk-avatar-ink')).toBe('var(--desk-ink)')
      for (const scheme of ['light', 'dark'] as const)
        expect(contrast(INK[scheme], mix(INK[scheme], SURFACE[scheme], share(fill))), scheme).toBeGreaterThanOrEqual(4.5)
    })

    it('accent: the accent under white, as the default button, in light; lightened with white under dark letters in dark', () => {
      expect(decl('.desk-avatar[data-tone="accent"]', '--desk-avatar-fill')).toBe('color-mix(in oklab, var(--desk-accent-filled), white var(--desk-avatar-accent-white))')
      expect(decl('.desk-avatar[data-tone="accent"]', '--desk-avatar-ink')).toBe('var(--desk-on-avatar-tone, var(--desk-on-accent))')
      // No white in light: the filled accent itself, under its on-accent.
      expect(root('--desk-avatar-accent-white')).toBe('0%')
      expect(root('--desk-on-avatar-tone')).toBeUndefined()
      // Desk's own accent, held at OKLCH lightness 0.53, under its on-accent.
      const [L, C, H] = oklch(hex(root('--desk-accent')!))
      const filled: Rgb = fromOklch(Math.min(L, 0.53), C, H)
      expect(contrast(hex(root('--desk-on-accent')!), filled)).toBeGreaterThanOrEqual(4.5)
      // Dark: Desk's accent, and the darkest an app can pick, black, each lightened under the dark letters.
      const white = share(root('--desk-avatar-accent-white', true)!)
      for (const accent of [filled, [0, 0, 0] as Rgb])
        expect(contrast(hex(root('--desk-on-avatar-tone', true)!), mixOklab(accent, [255, 255, 255], 1 - white)), `dark, ${accent}`).toBeGreaterThanOrEqual(4.5)
    })

    it('ok and bad: the status fills under their words in light, dark’s own light ones under dark letters', () => {
      for (const [tone, own, fill, ink] of [['ok', '--desk-avatar-ok', '--desk-ok-fill', '--desk-on-ok-fill'], ['bad', '--desk-avatar-bad', '--desk-bad-fill', '--desk-on-bad-fill']] as const) {
        expect(decl(`.desk-avatar[data-tone="${tone}"]`, '--desk-avatar-fill')).toBe(`var(${own}, var(${fill}))`)
        expect(decl(`.desk-avatar[data-tone="${tone}"]`, '--desk-avatar-ink')).toBe(`var(--desk-on-avatar-tone, var(${ink}))`)
        // Light keeps the status fill: a destructive button's, a theme's own.
        expect(root(own), tone).toBeUndefined()
        expect(contrast(hex(root(ink)!), hex(root(fill)!)), tone).toBeGreaterThanOrEqual(4.5)
        expect(contrast(hex(root('--desk-on-avatar-tone', true)!), hex(root(own, true)!)), `${tone}, dark`).toBeGreaterThanOrEqual(4.5)
      }
    })

    it('dark: light fills under dark letters, as Google Contacts draws them; light: deep fills under white', () => {
      const luminance = (rgb: Rgb) => contrast(rgb, [0, 0, 0])
      const fills = [...Array.from({ length: 8 }, (_, i) => `--desk-avatar-${i + 1}`), '--desk-avatar-ok', '--desk-avatar-bad']
      for (const fill of fills) {
        expect(luminance(hex(root(fill, true)!)), fill).toBeGreaterThan(luminance(hex(root('--desk-on-avatar-tone', true)!)))
        expect(luminance(hex(root(fill, true)!)), fill).toBeGreaterThan(luminance(SURFACE.dark) * 3)
      }
      expect(root('--desk-on-avatar', true)).toBe(root('--desk-on-avatar-tone', true))
      for (let n = 1; n <= 8; n++) expect(luminance(hex(root(`--desk-avatar-${n}`)!)), `hue ${n}`).toBeLessThan(luminance(hex(root('--desk-on-avatar')!)))
    })

    it('keeps the eight hues apart in dark, in light’s order round the wheel', () => {
      const lab = (rgb: Rgb) => { const [L, C, H] = oklch(rgb); return [L, C * Math.cos(H), C * Math.sin(H)] }
      const at = (n: number, dark: boolean) => hex(root(`--desk-avatar-${n}`, dark)!)
      for (let a = 1; a <= 8; a++)
        for (let b = a + 1; b <= 8; b++) {
          const [x, y] = [lab(at(a, true)), lab(at(b, true))]
          expect(Math.hypot(...x.map((v, i) => v - y[i]!)), `hues ${a} and ${b}`).toBeGreaterThan(0.05)
        }
      // Each dark hue within 8° of its light one (the grey, hue 8, aside): the same person, the same colour.
      for (let n = 1; n <= 7; n++) {
        const turn = Math.abs(oklch(at(n, true))[2] - oklch(at(n, false))[2]) * 180 / Math.PI
        expect(Math.min(turn, 360 - turn), `hue ${n}`).toBeLessThanOrEqual(8)
      }
    })
  })

  // Its shape says who is a person and who an agent (HIG.md §6 Lists and tables), so it is a mark that means something,
  // held at 3:1 on the window as one is (§2 Colour), light and dark.
  describe('holds its shape at 3:1 on the window', () => {
    const SURFACE = { light: hex(root('--desk-surface')!), dark: hex(root('--desk-surface', true)!) }
    const INK = { light: hex(root('--desk-ink')!), dark: hex(root('--desk-ink', true)!) }
    const share = (value: string) => Number(/(\d+)%/.exec(value)![1]) / 100

    it('by its fill, in each of the eight hues and the ok and bad tones', () => {
      const hues = Array.from({ length: 8 }, (_, i) => `--desk-avatar-${i + 1}`)
      for (const fill of [...hues, '--desk-ok-fill', '--desk-bad-fill']) expect(contrast(hex(root(fill)!), SURFACE.light), fill).toBeGreaterThanOrEqual(3)
      for (const fill of [...hues, '--desk-avatar-ok', '--desk-avatar-bad']) expect(contrast(hex(root(fill, true)!), SURFACE.dark), `${fill}, dark`).toBeGreaterThanOrEqual(3)
    })

    it('neutral, whose quiet fill is not, by an edge in an app’s control edge, else in muted, held at 4.5:1 on every layer', () => {
      const edge = decl('.desk-avatar[data-tone="neutral"]', 'box-shadow')
      expect(edge).toBe('inset 0 0 0 1px var(--desk-control-edge, var(--desk-muted))')
      for (const scheme of ['light', 'dark'] as const) expect(contrast(hex(rootOr('--desk-muted', scheme === 'dark')!), SURFACE[scheme]), scheme).toBeGreaterThanOrEqual(3)
    })

    // The catalog shows an app's own colours as a pair to copy: one look in both schemes, so it holds on both windows
    // and its letters on it, as the README asks of an app's colours.
    it('in the catalog’s app colours, on the light and the dark window, with their letters at 4.5:1', async () => {
      const page = ((await import('../../website/src/catalog/components/Avatar.js')) as { default: CatalogEntry }).default
      const views = Object.values(page.states).flatMap(state => (state && 'examples' in state ? state.examples : [])).map(example => example.view)
      const own: [string, string][] = []
      for (const view of views) {
        const { container, unmount } = render(<>{view()}</>)
        for (const element of container.querySelectorAll<HTMLElement>('.desk-avatar')) {
          const [fill, ink] = ['--desk-avatar-background', '--desk-avatar-foreground'].map(name => element.style.getPropertyValue(name))
          if (fill && ink) own.push([fill, ink])
        }
        unmount()
      }
      expect(own.length).toBeGreaterThan(0)
      for (const [fill, ink] of own) {
        expect(contrast(hex(ink), hex(fill)), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5)
        for (const scheme of ['light', 'dark'] as const) expect(contrast(hex(fill), SURFACE[scheme]), `${fill}, ${scheme}`).toBeGreaterThanOrEqual(3)
      }
    })

    // A dark fill held 3.2:1 on the window and dropped to 2.7 on a selected row's tint: dark's light fills hold on every
    // dark surface and on every row's selected, current, hovered and pressed tint over them, with no edge. Light's deep
    // fills hold on light's the same, and the neutral tone's edge, in muted, on both.
    for (const dark of [true, false])
    describe(dark ? 'in dark, on every dark surface and every tinted row' : 'in light, on every light surface and every tinted row', () => {
      const scheme = dark ? 'dark' : 'light'
      const every = parse([...PARTS, 'references'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
      const shell = (name: string) => every.filter(rule => rule.part === 'looks' && rule.opened.includes('[data-look="gnome"] .desk-menubar') && rule.decls.has(name)).at(-1)?.decls.get(name)
      const accent = hex(rootOr('--desk-accent', dark)!)
      /** A colour as drawn over what is under it: a hex, or an rgb() with an alpha. */
      const over = (value: string, under: Rgb): Rgb => {
        if (value.startsWith('#')) return hex(value)
        const [, r, g, b, a] = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(value)!
        return mix([Number(r), Number(g), Number(b)], under, Number(a) / 100)
      }
      const muted = rootOr('--desk-muted', dark)!
      /** The grounds a row or an avatar stands on: each with the ink, surface and muted of its scope. */
      const GROUNDS: Record<string, { ground: Rgb; ink: Rgb; surface: Rgb; muted: string }> = {
        window: { ground: SURFACE[scheme], ink: INK[scheme], surface: SURFACE[scheme], muted },
        'the desk’s ground': { ground: hex(rootOr('--desk-ground', dark)!), ink: INK[scheme], surface: SURFACE[scheme], muted },
        'the title bar': { ground: hex(rootOr('--desk-titlebar', dark)!), ink: INK[scheme], surface: SURFACE[scheme], muted },
        Page: { ground: mix(accent, hex(rootOr('--desk-page', dark)!), share(rootOr('--desk-page-tint', dark)!)), ink: INK[scheme], surface: SURFACE[scheme], muted },
        // GNOME's shell is a dark scope in either scheme, with dark's whole set (looks.css): measured in dark.
        ...(dark ? { 'GNOME’s shell': { ground: hex(shell('--desk-surface')!), ink: hex(shell('--desk-ink')!), surface: hex(shell('--desk-surface')!), muted: shell('--desk-muted')! } } : {}),
      }
      /** Every row state Desk tints: a table's, an outline's, a sidebar's, a list's, a tab bar's, a suggestion's, a reached menu item in GNOME and Windows. */
      const ROWS = [
        '.desk-table tbody tr:hover', '.desk-table tbody tr[data-selected]',
        '.desk-outline-row:hover:not(:disabled)', '.desk-outline-row[data-current]', '.desk-outline-row[data-showing]',
        '.desk-sidebar-item:hover:not(:disabled)', '.desk-sidebar-item[data-current]', '.desk-sidebar-fold[data-holds-current]',
        '.desk-list-row[data-opens]:hover:not([data-disabled], [data-selected])', '.desk-list-row[data-opens]:active:not([data-disabled])', '.desk-list-row[data-selected]',
        '.desk-tab-bar-item[aria-current="page"]', '.desk-tab-bar-item:hover:not([aria-current="page"])', '.desk-tab-bar-item:active:not([aria-current="page"])', '.desk-tab-bar-item[aria-current="page"]:active',
        '.desk-tab:hover:not(:disabled):not([aria-disabled="true"]):not([aria-selected="true"])',
        '.desk-token-suggestion:hover:not([data-active])', '.desk-reference-option:hover:not([data-active], [aria-disabled])',
        '[data-look="gnome"] .desk-menu-item[data-active]', '[data-look="windows"] .desk-menu-item[data-active]',
      ]
      const TINT = /^color-mix\(in srgb, var\(--desk-(ink|accent)\) (\d+)%, (transparent|var\(--desk-surface\))\)$/
      /** Each row's tint over each ground, as it is drawn: the ink or the accent mixed in, over the ground or the surface. */
      // Drawn so on a screen, a hover's media included; a forced palette's own colours aside.
      const backgroundOf = (row: string) => every.filter(rule => rule.selectors.includes(row) && rule.decls.has('background') && !rule.at.some(at => at.includes('forced-colors'))).at(-1)?.decls.get('background')
      const tinted = ROWS.flatMap(row => {
        const [, what, amount, under] = TINT.exec(backgroundOf(row) ?? '') ?? []
        if (!what) return []
        // A row is in a window, on the desk's ground, in a title bar or in GNOME's shell; never on a Page, which holds long text.
        return Object.entries(GROUNDS).filter(([name]) => name !== 'Page').map(([name, { ground, ink, surface }]) => ({
          where: `${row} on ${name}`,
          colour: mix(what === 'ink' ? ink : accent, under === 'transparent' ? ground : surface, Number(amount) / 100),
        }))
      })
      const grounds = [...Object.entries(GROUNDS).map(([where, { ground }]) => ({ where, colour: ground })), ...tinted]
      const filledAccent = (() => { const [L, C, H] = oklch(accent); return fromOklch(Math.min(L, 0.53), C, H) })()
      /** The fills an avatar takes: in dark, dark's own, else light's, as a dark set without them draws. */
      const fills = (): Record<string, Rgb> => ({
        ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`hue ${i + 1}`, hex(rootOr(`--desk-avatar-${i + 1}`, dark)!)])),
        ok: hex(rootOr(dark ? '--desk-avatar-ok' : '--desk-ok-fill', dark) ?? root('--desk-ok-fill')!),
        bad: hex(rootOr(dark ? '--desk-avatar-bad' : '--desk-bad-fill', dark) ?? root('--desk-bad-fill')!),
        accent: mixOklab(filledAccent, [255, 255, 255], 1 - share(rootOr('--desk-avatar-accent-white', dark) ?? '0%')),
      })

      it('finds every row’s tint', () => {
        for (const row of ROWS) expect(backgroundOf(row), row).toMatch(TINT)
        expect(tinted.length).toBe(ROWS.length * (Object.keys(GROUNDS).length - 1))
      })

      it('by its fill alone, in each hue and tone', () => {
        for (const [fill, colour] of Object.entries(fills()))
          for (const { where, colour: under } of grounds) expect(contrast(colour, under), `${fill} on ${where}`).toBeGreaterThanOrEqual(3)
      })

      // Light's accent tone is the filled accent itself, the default button's, whose edge is the button's own (HIG.md §2).
      if (dark)
        it('in the accent tone, for any app’s accent: the darkest, black, and a vivid one of every hue at the fill’s cap', () => {
          const white = 1 - share(rootOr('--desk-avatar-accent-white', true) ?? '0%')
          const letters = hex(root('--desk-on-avatar-tone', true)!)
          const accents: Record<string, Rgb> = { black: [0, 0, 0], white: [255, 255, 255] }
          for (let h = 0; h < 360; h += 30) accents[`hue ${h}°`] = fromOklch(0.53, 0.3, (h * Math.PI) / 180)
          for (const [name, filled] of Object.entries(accents)) {
            const colour = mixOklab(filled, [255, 255, 255], white)
            expect(contrast(letters, colour), `${name}: its letters`).toBeGreaterThanOrEqual(4.5)
            for (const { where, colour: under } of grounds) expect(contrast(colour, under), `${name} on ${where}`).toBeGreaterThanOrEqual(3)
          }
        })

      it('neutral, by its edge in its scope’s muted, drawn over its quiet fill', () => {
        const fill = decl('.desk-avatar[data-tone="neutral"]', '--desk-avatar-fill')!
        // The edge the stylesheet draws when an app sets no control edge: muted, or a share of the ink over the surface.
        const drawn = /^inset 0 0 0 1px var\(--desk-control-edge, (.*)\)$/.exec(decl('.desk-avatar[data-tone="neutral"]', 'box-shadow')!)![1]!
        for (const [name, { ground, ink, surface, muted }] of Object.entries(GROUNDS)) {
          const edge = drawn === 'var(--desk-muted)' ? over(muted, mix(ink, surface, share(fill))) : mix(ink, surface, share(drawn))
          expect(contrast(edge, ground), name).toBeGreaterThanOrEqual(3)
          for (const { where, colour } of tinted.filter(t => t.where.endsWith(` on ${name}`))) {
            expect(contrast(edge, colour), `neutral on ${where}`).toBeGreaterThanOrEqual(3)
          }
        }
      })
    })
  })

  // On a row filled with the accent (a suggestion reached, a menu item, a selected token) every fill is within 1.2:1 of
  // the accent, so the shape would dissolve: an edge in the row's words' colour, --desk-on-accent, keeps it (HIG.md §2,
  // §6), drawn as an outline so it shows over a picture too, and the letters are held clear of it as the neutral tone's are.
  describe('holds its shape on a row filled with the accent, by an edge in the row’s words’ colour', () => {
    const plain = RULES.filter(rule => !rule.at.length)
    /** Each part of Desk's filled with the accent under its words, and a place in it an avatar can be. */
    const FILLED: Record<string, string> = {
      '.desk-popup-option[data-active]': '<li class="desk-popup-option desk-token-suggestion" data-active><span class="desk-token-suggestion-icon">@</span></li>',
      '.desk-menu-item[data-active]': '<div class="desk-menu-item" data-active>@</div>',
      '.desk-reference-option[data-active]': '<div class="desk-reference-option" data-active>@</div>',
      '.desk-search-row[data-active]': '<div class="desk-search-row" data-active><span class="desk-search-icon">@</span></div>',
      '.desk-token[data-selected]': '<span class="desk-chip desk-token" data-selected>@</span>',
      '.desk-message[data-mine] .desk-bubble': '<div class="desk-message" data-mine><div class="desk-bubble">@</div></div>',
      '.desk-button[data-intent="default"]': '<button class="desk-button" data-intent="default">@</button>',
      '.desk-accent-filled': '<div class="desk-accent-filled">@</div>',
    }
    /** Filled, but only ever words: a count on an icon, an icon's name. */
    const WORDS_ONLY = ['.desk-icon-badge', '.desk-icon-cell[aria-selected="true"] .desk-icon-label']
    const AVATARS = ['data-hue="1"', 'data-hue="8"', 'data-tone="neutral"', 'data-tone="accent"', 'data-tone="ok"', 'data-tone="bad"']
    const place = (html: string, avatar: string, look = 'mac') => {
      document.body.innerHTML = `<div data-look="${look}">${html.replace('@', `<span class="desk-avatar" data-kind="agent" ${avatar}><span class="desk-avatar-initials">SL</span></span>`)}</div>`
      return document.querySelector('.desk-avatar')!
    }
    /** The edge the avatar's own outline draws (`var(--desk-avatar-edge, none)`, inside the shape), if any. */
    const edge = (element: Element) => winner(plain, element, '--desk-avatar-edge')?.decls.get('--desk-avatar-edge')
    it('draws the edge as its outline, inside the shape, none where no edge is set', () => {
      expect(decl('.desk-avatar', 'outline')).toBe('var(--desk-avatar-edge, none)')
      expect(decl('.desk-avatar', 'outline-offset')).toBe('-1px')
    })
    const share = (element: Element) => winner(plain, element, '--desk-avatar-share')?.decls.get('--desk-avatar-share')
    afterEach(() => { document.body.innerHTML = '' })

    it('knows every part Desk fills with the accent under its words, its separate stylesheets’ too', () => {
      const every = parse([...PARTS, 'shell', 'editor', 'references'].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
      const filled = every.filter(rule => !rule.at.length).filter(rule => rule.decls.get('background') === 'var(--desk-accent-filled)' && rule.decls.get('color') === 'var(--desk-on-accent)').flatMap(rule => rule.selectors)
      // .desk-accent-filled is no part of Desk's: an app's own part filled with the accent takes it (tokens.css).
      expect(new Set(filled)).toEqual(new Set([...Object.keys(FILLED).filter(where => where !== '.desk-accent-filled'), ...WORDS_ONLY]))
    })

    it('gives an avatar in each an edge in --desk-on-accent, inside the shape, in every fill and tone', () => {
      for (const [where, html] of Object.entries(FILLED))
        for (const avatar of AVATARS) {
          const element = place(html, avatar)
          expect(element.parentElement!.closest(where), where).not.toBeNull()
          expect(edge(element), `${where} ${avatar}`).toBe('1px solid var(--desk-on-accent)')
          expect(share(element), `${where} ${avatar}`).toBe('0.38')
        }
    })

    it('holds the edge at 3:1 or more on the filled accent, light and dark', () => {
      for (const dark of [false, true]) {
        const [L, C, H] = oklch(hex(rootOr('--desk-accent', dark)!))
        expect(contrast(hex(rootOr('--desk-on-accent', dark)!), fromOklch(Math.min(L, 0.53), C, H)), dark ? 'dark' : 'light').toBeGreaterThanOrEqual(3)
      }
    })

    it('leaves an avatar on the window as it was: no edge but the neutral tone’s', () => {
      for (const avatar of AVATARS) {
        const element = place('@', avatar)
        expect(edge(element), avatar).toBeUndefined()
        expect(share(element), avatar).toBe(avatar === 'data-tone="neutral"' ? '0.38' : undefined)
      }
    })

    it('leaves it as on the window in GNOME’s and Windows’s menus, whose reached item is a tint under the ink, not the accent', () => {
      for (const look of ['gnome', 'windows'])
        for (const avatar of AVATARS) {
          const element = place(FILLED['.desk-menu-item[data-active]']!, avatar, look)
          expect(edge(element), `${look} ${avatar}`).toBeUndefined()
          expect(share(element), `${look} ${avatar}`).toBe(avatar === 'data-tone="neutral"' ? '0.38' : undefined)
        }
    })

    it('drops its fill in a forced palette, where a highlighted row takes itself out of it and would keep the fill', () => {
      const forced = mine.filter(rule => inMedia(rule, FORCED) && rule.selectors.includes('.desk-avatar'))
      expect(forced.some(rule => rule.decls.get('background') === 'none' && rule.decls.get('box-shadow') === 'none')).toBe(true)
    })
  })

  // A forced palette's highlighted row draws its words in HighlightText on Highlight, out of the palette, and its icons
  // follow. An avatar back in the palette there took a Canvas disc under the row's HighlightText letters: Canvas on
  // Canvas, a blank disc (HIG.md §2, forced colours keep shape and state). A list of such rows beside the avatar missed
  // the controls a row puts back in the palette, a selected list row's button among them. So it keeps no list: it takes
  // its ground's ink and its ground's place in or out of the palette, by inheritance. scripts/avatar-check.mjs draws it
  // on each ground in a real forced palette, light and dark; here, that each ground says what the avatar will take.
  describe('in a forced palette, takes the ink of whatever it stands in', () => {
    // Every stylesheet there is, so a new one's highlighted part is found too.
    const sheets = readdirSync('src/css', { recursive: true }).filter(file => file.endsWith('.css'))
    const every = parse(sheets.map(file => ({ part: file.slice(0, -4), css: readFileSync(`src/css/${file}`, 'utf8') })))
    const forced = every.filter(rule => inMedia(rule, FORCED))
    /** Each part a forced palette fills in the highlight, and a place in it an avatar can be. */
    const HIGHLIGHTED: Record<string, string> = {
      list: '<div class="desk-list-row" data-selected><span class="desk-list-leading">@</span></div>',
      'list, opened': '<div class="desk-list-row" data-selected data-opens><span class="desk-list-leading">@</span></div>',
      table: '<table class="desk-table"><tbody><tr data-selected><td>@</td></tr></tbody></table>',
      'outline, current': '<div class="desk-outline-row" data-current>@</div>',
      'outline, showing': '<div class="desk-outline-row" data-showing>@</div>',
      sidebar: '<button class="desk-sidebar-item" data-current>@</button>',
      'sidebar fold': '<div class="desk-sidebar-fold" data-holds-current>@</div>',
      'pop-up option': '<li class="desk-popup-option desk-token-suggestion" data-active><span class="desk-token-suggestion-icon">@</span></li>',
      token: '<span class="desk-chip desk-token" data-selected>@</span>',
      'tab bar': '<a class="desk-tab-bar-item" aria-current="page">@</a>',
      menu: '<div class="desk-menu"><div class="desk-menu-item" data-active>@</div></div>',
      'menu bar title': '<button class="desk-menubar-title" aria-expanded="true">@</button>',
      search: '<div class="desk-search-row" data-active><span class="desk-search-icon">@</span></div>',
      reference: '<div class="desk-reference-option" data-active>@</div>',
      workspace: '<button class="desk-shell-workspace" aria-current="true">@</button>',
    }
    /** Filled in the highlight, but never holding an avatar: a dot, an icon's name. */
    const NO_AVATAR = ['.desk-page-dot[data-current]', '.desk-icon-cell[aria-selected="true"] .desk-icon-label']
    const AVATARS = ['data-hue="1"', 'data-tone="neutral"', 'data-tone="accent"', 'data-tone="ok"']
    const place = (html: string, avatar: string) => {
      document.body.innerHTML = html.replace('@', `<span class="desk-avatar" ${avatar}><span class="desk-avatar-initials">SL</span></span>`)
      return document.querySelector('.desk-avatar')!
    }
    const value = (element: Element, name: string) => winner(forced, element, name)?.decls.get(name)
    /** What an element takes for an inherited property: its own, else its nearest ancestor's set one; undefined, the palette's. */
    const taken = (element: Element, name: string) => {
      for (let at: Element | null = element; at; at = at.parentElement) {
        const set = value(at, name)
        if (set !== undefined && set !== 'inherit') return set
      }
      return undefined
    }
    afterEach(() => { document.body.innerHTML = '' })

    it('keeps no list of grounds: its line in its letters’ colour, and both its ground’s', () => {
      const own = forced.filter(rule => rule.selectors.some(selector => selector.includes('.desk-avatar')))
      for (const rule of own) for (const selector of rule.selectors) expect(selector, selector).toMatch(/^\.desk-avatar(\[data-tone="neutral"\])?$/)
      for (const avatar of AVATARS) {
        const element = place('@', avatar)
        expect(value(element, 'color'), avatar).toBe('inherit')
        expect(value(element, 'outline'), avatar).toBe('1px solid currentColor')
        expect(value(element, 'background'), avatar).toBe('none')
        // The neutral tone's edge, an author's colour drawn as written out of the palette, goes with the fill.
        expect(value(element, 'box-shadow'), avatar).toBe('none')
        // In or out of the palette as its ground is.
        expect(value(element, 'forced-color-adjust'), avatar).toBeUndefined()
      }
    })

    it('knows every part a forced palette fills in the highlight, its separate stylesheets’ too', () => {
      const parts = forced.filter(rule => rule.decls.get('background') === 'Highlight' && rule.decls.get('color') === 'HighlightText')
        .flatMap(rule => rule.selectors).filter(selector => !/:hover|:active/.test(selector) && !NO_AVATAR.includes(selector))
      for (const part of parts) {
        const found = Object.values(HIGHLIGHTED).some(html => { place(html, ''); return document.querySelector('.desk-avatar')!.parentElement!.closest(part) })
        expect(found, part).toBeTruthy()
      }
      for (const [where, html] of Object.entries(HIGHLIGHTED)) {
        const element = place(html, '')
        expect(parts.some(part => element.closest(part)), where).toBe(true)
      }
    })

    it('on each, takes HighlightText, out of the palette as the row is', () => {
      for (const [where, html] of Object.entries(HIGHLIGHTED))
        for (const avatar of AVATARS) {
          const element = place(html, avatar)
          const at = `${where} ${avatar}`
          expect(taken(element, 'forced-color-adjust'), at).toBe('none')
          expect(taken(element, 'color'), at).toBe('HighlightText')
          expect([undefined, 'HighlightText', 'inherit'], at).toContain(value(element.firstElementChild!, 'color'))
        }
    })

    it('off one, stays in the palette, in its own ink', () => {
      for (const html of ['@', '<div class="desk-list-row">@</div>', '<div class="desk-popup-option">@</div>', '<button class="desk-button" data-intent="default">@</button>'])
        for (const avatar of AVATARS) {
          const element = place(html, avatar)
          expect(taken(element, 'forced-color-adjust'), `${html} ${avatar}`).not.toBe('none')
          expect(taken(element, 'color'), `${html} ${avatar}`).toBeUndefined()
        }
    })

    // A chip, a button or a segmented control in a selected table cell or list row goes back to the palette: an avatar
    // in it is off the highlight. The list row put back only its buttons, and coloured them and what was in them in
    // HighlightText: a button's label and an avatar were blank on ButtonFace, a chip's on its own fill.
    it('in a control a selected row puts back in the palette, in the palette’s own ink', () => {
      const rows = ['<table class="desk-table"><tbody><tr data-selected><td>#</td></tr></tbody></table>', '<div class="desk-list-row" data-selected>#</div>']
      for (const row of rows)
        for (const control of ['<button>@</button>', '<span class="desk-chip">@</span>', '<div class="desk-segmented"><button>@</button></div>'])
          for (const avatar of AVATARS) {
            const element = place(row.replace('#', control), avatar)
            const at = `${row} ${control} ${avatar}`
            expect(taken(element, 'forced-color-adjust'), at).toBe('auto')
            // The control's own ink, the palette's (ButtonText, CanvasText): nothing from it to the avatar sets another.
            const holder = element.closest('button, .desk-chip')!
            for (let on: Element | null = element.firstElementChild; on && on !== holder.parentElement; on = on.parentElement)
              expect([undefined, 'inherit'], `${at} ${on.className || on.tagName}`).toContain(value(on, 'color'))
          }
    })

    // A selected token is in the highlight itself: put back in the palette with the other chips, its words and an
    // avatar's were HighlightText on the Canvas plate the palette draws behind text.
    it('on a selected token in a selected row, in the highlight as the token is', () => {
      for (const row of ['<table class="desk-table"><tbody><tr data-selected><td>#</td></tr></tbody></table>', '<div class="desk-list-row" data-selected>#</div>'])
        for (const avatar of AVATARS) {
          const element = place(row.replace('#', '<span class="desk-chip desk-token" data-selected>@</span>'), avatar)
          expect(taken(element, 'forced-color-adjust'), `${row} ${avatar}`).toBe('none')
          expect(taken(element, 'color'), `${row} ${avatar}`).toBe('HighlightText')
        }
    })

    it('in a disabled row, in GrayText as the row’s words are', () => {
      for (const html of ['<div class="desk-list-row" data-disabled><span class="desk-list-leading">@</span></div>', '<div class="desk-popup-option" aria-disabled="true">@</div>', '<div class="desk-menu-item" aria-disabled="true">@</div>'])
        expect(taken(place(html, 'data-hue="1"'), 'color'), html).toBe('GrayText')
    })
  })

  it('draws a TokenField suggestion’s small avatar whole in its slot, which grows with the text as the avatar does', () => {
    const slot = RULES.filter(rule => rule.selectors.includes('.desk-token-suggestion-icon') && !rule.at.length).at(-1)!
    // 24px at the default text size, as the small avatar is.
    expect(slot.decls.get('width')).toBe('calc(var(--desk-space-5) * var(--desk-text-scale))')
    expect(slot.decls.get('height')).toBe('calc(var(--desk-space-5) * var(--desk-text-scale))')
    render(<Avatar name="Sam Lee" size="small" decorative />)
    expect(winner(RULES, document.querySelector('.desk-avatar')!, '--desk-avatar-text')?.decls.get('--desk-avatar-text')).toBe('var(--desk-text-caption)')
  })
})
