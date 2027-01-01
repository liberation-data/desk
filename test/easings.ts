/*
 * Easing values for every check of a plain value (#637): `isPlainValue`, `checkTheme` and the themes head
 * script must agree on each, so they read one list.
 *
 * `cubic-bezier()` crosses with exactly four plain numbers: x1 and x2 from 0 to 1, y1 and y2 any. Nothing else
 * inside it, and no other easing function.
 */

export const EASINGS_TAKEN = [
  'cubic-bezier(.2, 0, 0, 1)',
  'cubic-bezier(0.25,0.1,0.25,1)',
  'cubic-bezier(.32, .72, 0, 1)',
  'cubic-bezier(0.68, -0.55, 0.27, 1.55)',
  'cubic-bezier(1, -2, 0, 10)',
  'cubic-bezier( 0 , 0 , 1 , 1 )',
  'cubic-bezier(+.5, +1.5, 1.0, -.25)',
  // x at its bounds, however written
  'cubic-bezier(1.0000, 0, +0, 1)',
  'cubic-bezier(01, 0, 00.5, 1)',
  // The screen reads function names in any case, as CSS does.
  'CUBIC-BEZIER(0, 0, 1, 1)',
  'var(--ease, cubic-bezier(0, 0, 1, 1))',
  // An easing keyword is plain already, and crosses too.
  'ease-in-out',
  'linear',
]

export const EASINGS_REFUSED = [
  // x out of [0, 1]
  'cubic-bezier(1.1, 0, 0, 1)',
  'cubic-bezier(0, 0, -0.1, 1)',
  'cubic-bezier(2, 0, 0, 1)',
  'cubic-bezier(1.0001, 0, 0, 1)',
  'cubic-bezier(0, 0, +1.01, 1)',
  'cubic-bezier(10, 0, 0, 1)',
  // three or five arguments, or none
  'cubic-bezier(0, 0, 1)',
  'cubic-bezier(0, 0, 1, 1, 0)',
  'cubic-bezier()',
  'cubic-bezier(0 0 1 1)',
  'cubic-bezier(0,, 0, 1, 1)',
  // anything but a number inside
  'cubic-bezier(var(--x), 0, 0, 1)',
  'cubic-bezier(0, calc(1 + 1), 0, 1)',
  'cubic-bezier(0, 0, 0, max(1, 2))',
  'cubic-bezier(0, url(x), 0, 1)',
  'cubic-bezier(0, (1), 0, 1)',
  'cubic-bezier(0.2s, 0, 0, 1)',
  'cubic-bezier(0, 1px, 0, 1)',
  'cubic-bezier(0, 50%, 0, 1)',
  'cubic-bezier(0, 1e2, 0, 1)',
  'cubic-bezier(0, 1., 0, 1)',
  'cubic-bezier(0, a, 0, 1)',
  'CUBIC-BEZIER(var(--x), 0, 0, 1)',
  // trailing content that loads, or the function left open
  'cubic-bezier(1,2,3,4) url(x)',
  'cubic-bezier(0, 0, 1, 1) url(x)',
  'cubic-bezier(',
  'cubic-bezier(0, 0, 1, 1',
  // a plain easing first, then one that isn't: every cubic-bezier( is read, not only the first
  'cubic-bezier(0, 0, 1, 1) cubic-bezier(var(--x), 0, 1, 1)',
  'var(--a, cubic-bezier(0, 0, 1, 1)) cubic-bezier(0, 0, 1, 1) cubic-bezier(0, 0, 1)',
  'cubic-bezier(0, 0, 1, 1)cubic-bezier(',
  'cubic-bezier(0, 0, 1, cubic-bezier(0, 0, 1, 1))',
  // the name read whole: cubic-bezier inside a longer name is another function
  'acubic-bezier(0, 0, 1, 1)',
  'x-cubic-bezier(0, 0, 1, 1)',
  'cubic-bezier-x(0, 0, 1, 1)',
  '1cubic-bezier(0, 0, 1, 1)',
  '_cubic-bezier(0, 0, 1, 1)',
  // odd spellings, and the other easing functions
  'cubic_bezier(0, 0, 1, 1)',
  'cubicbezier(0, 0, 1, 1)',
  '-cubic-bezier(0, 0, 1, 1)',
  'steps(4)',
  'steps(4, end)',
  'linear(0, 1)',
]
