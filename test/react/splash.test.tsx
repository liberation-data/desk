// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { SPLASH_CSS, splashMarkup } from '../../src/core/index.js'
import { Splash } from '../../src/react/index.js'

afterEach(cleanup)

/** An element as the browser holds it: tag, attributes in order of name (style as its parsed value), children. */
const tree = (element: Element): unknown => ({
  tag: element.tagName,
  attributes: [...element.attributes].filter((a) => a.name !== 'style').map((a) => [a.name, a.value]).sort(),
  ground: (element as HTMLElement).style.getPropertyValue('--desk-splash-ground').trim(),
  text: [...element.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(''),
  children: [...element.children].map(tree),
})

describe('Splash', () => {
  it.each([
    { title: 'My App' },
    { title: 'My <App> & "co"', background: '#160e0b', image: '/splash.webp', icon: '/icon.png' },
  ])('draws what the host drew, element for element: %j', (spec) => {
    const { container } = render(<Splash {...spec} />)
    const host = document.createElement('div')
    host.innerHTML = splashMarkup(spec)
    expect(tree(container.querySelector('.desk-splash') as Element)).toEqual(tree(host.firstElementChild as Element))
  })

  it('says the app is starting, to a screen reader', () => {
    const { getByRole } = render(<Splash title="My App" />)
    expect(getByRole('status').getAttribute('aria-label')).toBe('My App is starting')
  })

  it('renders on the server with its style sheet intact, once however many splashes there are', () => {
    const html = renderToString(<><Splash title="A" /><Splash title="B" /></>)
    expect(html.split(SPLASH_CSS)).toHaveLength(2)
  })

  it('adds its style sheet to the page once, however many times it renders', () => {
    const { rerender } = render(<><Splash title="A" /><Splash title="B" /></>)
    rerender(<><Splash title="A" /><Splash title="C" /></>)
    expect([...document.querySelectorAll('style')].filter((s) => s.textContent === SPLASH_CSS)).toHaveLength(1)
  })
})
