/** desk.css's parts, in its order (scripts/css.mjs). */
export const PARTS = ['tokens', 'windows', 'dock', 'menus', 'controls', 'overlays', 'conversation', 'search', 'setup', 'apps', 'looks']
/** Shipped beside desk.css, never in it (scripts/css.mjs): read after it, held to the same rules. */
export const SEPARATE = ['shell']

/** A rule of a stylesheet, as the tests that read the CSS itself see it. */
export interface Rule {
  part: string
  /** Its place among the rules read, for which of two equal selectors comes later. */
  order: number
  selectors: string[]
  /** Its selectors with a :where() round the whole of one opened: what a rule at no specificity is for (desk#410). */
  opened: string[]
  /** The at-rules it sits in, outermost first. */
  at: string[]
  decls: Map<string, string>
}

/** Splits at top-level commas, leaving those inside :is() and the like. */
export function splitTop(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean)
}

/**
 * A selector's subject: its last compound, after the last top-level combinator (a space, >, + or ~), leaving those
 * inside :is(), :has() and the like, and inside [attribute] values.
 */
export function subject(selector: string): string {
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i]
    if (quote) { if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) start = i + 1
  }
  return selector.slice(start)
}

/** The list inside a :where() that is the whole selector, else the selector itself. */
export function open(selector: string): string[] {
  if (!selector.startsWith(':where(')) return [selector]
  let depth = 0
  for (let i = 6; i < selector.length; i++) {
    if (selector[i] === '(') depth++
    else if (selector[i] === ')' && --depth === 0) return i === selector.length - 1 ? splitTop(selector.slice(7, -1)) : [selector]
  }
  return [selector]
}

/**
 * Splits a rule's body at its semicolons, leaving those in a quoted string or inside brackets, as a data: URL's
 * `;base64` in `url("…")` or in an unquoted `url(…)`.
 */
function splitDecls(text: string): string[] {
  const decls: string[] = []
  let quote = ''
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ';' && depth === 0) {
      decls.push(text.slice(start, i))
      start = i + 1
    }
  }
  return [...decls, text.slice(start)]
}

/** The rules of each part, in order: enough of CSS for these stylesheets, which nest only in at-rules. */
export function parse(from: readonly { part: string; css: string }[]): Rule[] {
  const rules: Rule[] = []
  for (const { part, css } of from) {
    const stack: string[] = []
    let text = ''
    for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
      if (ch === '{') {
        stack.push(text.trim())
        text = ''
      } else if (ch === '}') {
        const prelude = stack.pop() ?? ''
        if (!prelude.startsWith('@')) {
          const decls = new Map<string, string>()
          for (const decl of splitDecls(text)) {
            const colon = decl.indexOf(':')
            if (colon > 0) decls.set(decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' '))
          }
          const selectors = splitTop(prelude)
          rules.push({ part, order: rules.length, selectors, opened: selectors.flatMap(open), at: [...stack], decls })
        }
        text = ''
      } else text += ch
    }
  }
  return rules
}

const higher = (x: [number, number], y: [number, number]) => (x[0] !== y[0] ? x[0] > y[0] : x[1] > y[1])

/**
 * Specificity as [classes, types]: :is(), :not() and :has() as their most specific choice, :where() as nothing, a
 * pseudo-element as a type. Enough for these selectors, which use no ids.
 */
export function specificity(selector: string): [number, number] {
  let plain = selector
  for (let at = plain.indexOf(':where('); at >= 0; at = plain.indexOf(':where(')) {
    let end = at + 7
    for (let depth = 1; depth > 0; end++) depth += plain[end] === '(' ? 1 : plain[end] === ')' ? -1 : 0
    plain = plain.slice(0, at) + plain.slice(end)
  }
  const counted: [number, number] = [0, 0]
  for (let inner = plain.match(/:(?:is|not|has)\(([^()]*)\)/); inner; inner = plain.match(/:(?:is|not|has)\(([^()]*)\)/)) {
    const most = splitTop(inner[1] ?? '').map(specificity).reduce((a, b) => (higher(b, a) ? b : a), [0, 0])
    counted[0] += most[0]
    counted[1] += most[1]
    plain = plain.replace(inner[0], '')
  }
  const classes = (plain.match(/\.[\w-]+|\[[^\]]+\]|(?<!:):(?!:)[\w-]+/g) ?? []).length
  const types = (plain.match(/(^|[\s>+~])[a-z][\w-]*|::[\w-]+/g) ?? []).length
  return [counted[0] + classes, counted[1] + types]
}
/** Whether rule a's selector wins over rule b's: more specific, or as specific and later. */
export const beats = (a: { selector: string; order: number }, b: { selector: string; order: number }) => {
  const [x, y] = [specificity(a.selector), specificity(b.selector)]
  return higher(x, y) || (!higher(y, x) && a.order > b.order)
}

/** Of these rules, the one whose `name` the cascade gives this element (pseudo-elements left out), if any sets it. */
export function winner(rules: readonly Rule[], element: Element, name: string): Rule | undefined {
  const set = rules.filter(rule => rule.decls.has(name))
    .flatMap(rule => rule.selectors.filter(selector => !selector.includes('::') && element.matches(selector)).map(selector => ({ selector, order: rule.order, rule })))
  return set.reduce<(typeof set)[number] | undefined>((won, next) => (!won || beats(next, won) ? next : won), undefined)?.rule
}

/** Whether a rule sits in a media query that says this. */
export const inMedia = (rule: Rule, query: string) => rule.at.some(at => at.startsWith('@media') && at.includes(query))
