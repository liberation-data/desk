import { vi } from 'vitest'

/*
 * A dock's layout, which jsdom does not have (desk#274): the dock's sizes, as its probe resolves them, its room along its edge, and its
 * buttons laid along it as a host draws them, 9 px padding at each end, a 9 px rule (1 px with 4 px either side) and a 6 px gap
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
  const computed = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    const style = computed(el, pseudo)
    return new Proxy(style, {
      get(target, key) {
        if (key === 'getPropertyValue')
          return (name: string) =>
            name === '--desk-dock-size' ? `${tokens.largest}px` : name === '--desk-dock-size-min' ? `${tokens.least}px` : target.getPropertyValue(name)
        // The probe the dock reads its sizes through, drawn at --desk-dock-size by --desk-dock-size-min.
        if (el.classList.contains('desk-dock-probe') && (key === 'width' || key === 'height')) return `${key === 'width' ? tokens.largest : tokens.least}px`
        if (key === 'rowGap' || key === 'columnGap') return '6px'
        if (typeof key === 'string' && key.startsWith('padding') && el.classList.contains('desk-dock')) return '9px'
        if (typeof key === 'string' && key.startsWith('margin') && el.classList.contains('desk-dock-separator')) return '4px'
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
  // What a browser's scroll length takes in besides the buttons: an open stack's panel, hanging past the dock's end.
  const scrolled = (el: HTMLElement) => lengthOf(el) + (el.querySelector('.desk-stack') ? 300 : 0)
  define('scrollHeight', scrolled)
  define('scrollWidth', scrolled)
  // A button or rule, laid along the dock from its 9 px padding: a rule is 1 px with 4 px either side.
  const real = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const dock = this.parentElement
    if (!dock || !isDock(dock)) return real.call(this)
    const size = Number.parseFloat(dock.style.getPropertyValue('--desk-dock-size')) || tokens.largest
    const span = (c: Element) => (c.classList.contains('desk-dock-separator') ? 9 : size)
    const before = [...dock.children].slice(0, [...dock.children].indexOf(this))
    const rule = this.classList.contains('desk-dock-separator')
    const start = before.reduce((at, c) => at + span(c) + 6, 9) + (rule ? 4 : 0)
    const end = start + (rule ? 1 : size)
    return { top: start, left: start, bottom: end, right: end, x: start, y: start, width: end - start, height: end - start, toJSON: () => ({}) } as DOMRect
  })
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
