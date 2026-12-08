// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { splashMarkup } from '../../src/core/index.js'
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
})
