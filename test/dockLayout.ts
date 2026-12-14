import { vi } from 'vitest'

/*
 * A dock's layout, which jsdom does not have (desk#274): the dock's computed tokens, its room along its edge, and its
 * length as a host draws it, 9 px padding at each end, a 9 px rule (1 px with 4 px either side) and a 6 px gap
 * between neighbours, its buttons at the size set on it or else its largest. `resize` says what a ResizeObserver would.
 */
export function fakeDockLayout(tokens: { readonly largest: number; readonly least: number }, initialRoom: number) {
  let room = initialRoom
  const observers: (() => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly tell: () => void) {}
      observe() {
        observers.push(this.tell)
      }
      unobserve() {}
      disconnect() {
        observers.splice(observers.indexOf(this.tell), 1)
      }
    },
  )
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    const style = real(el, pseudo)
    return new Proxy(style, {
      get(target, key) {
        if (key === 'getPropertyValue')
          return (name: string) =>
            name === '--desk-dock-size' ? `${tokens.largest}px` : name === '--desk-dock-size-min' ? `${tokens.least}px` : target.getPropertyValue(name)
        if (key === 'rowGap' || key === 'columnGap') return '6px'
        const value: unknown = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  })
  const isDock = (el: HTMLElement) => el.classList.contains('desk-dock')
  const lengthOf = (el: HTMLElement) => {
    const children = [...el.children]
    const rules = children.filter(c => c.classList.contains('desk-dock-separator')).length
    const buttons = children.length - rules
    const size = Number.parseFloat(el.style.getPropertyValue('--desk-dock-size')) || tokens.largest
    return 18 + rules * 9 + buttons * size + Math.max(0, children.length - 1) * 6
  }
  const define = (name: string, value: (el: HTMLElement) => number) =>
    vi.spyOn(HTMLElement.prototype, name as 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return isDock(this) ? value(this) : 0
    })
  define('clientHeight', () => room)
  define('clientWidth', () => room)
  define('scrollHeight', lengthOf)
  define('scrollWidth', lengthOf)
  return {
    /** The room along the dock's edge is now [to]. */
    resize(to: number) {
      room = to
      for (const tell of [...observers]) tell()
    },
    /** The length a dock of [buttons] buttons and [rules] rules takes at [size]. */
    lengthOf: (buttons: number, rules: number, size: number) => 18 + rules * 9 + buttons * size + Math.max(0, buttons + rules - 1) * 6,
  }
}
