/*
 * PLAIN TEXT, READ AS THE STRUCTURE ITS WRITER TYPED: paragraphs, quotes ("> " lines, nested as ">> ") and lists
 * ("- ", "* ", "• ", "1. ", "1) "), as plain-text mail has written them for decades. The editor reads text in
 * through this, and a reader can draw these blocks without the editor: a bar per quote level, lists as lists.
 * Nothing here guesses beyond what the characters say; anything unclear stays a paragraph. No dependencies.
 */

export type Block =
  | { readonly kind: 'para'; readonly text: string }
  | { readonly kind: 'quote'; readonly blocks: readonly Block[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly items: readonly string[] }

/** A quoted line: one ">" (a space before it is allowed), then the rest. */
const QUOTED = /^ ?>/
/** A list item's marker and the text after it. */
const BULLET = /^\s{0,3}[-*•+]\s+(\S.*)$/
const NUMBERED = /^\s{0,3}(\d{1,3})[.)]\s+(\S.*)$/

/** Parse a plain-text body into blocks. */
export function parsePlain(body: string): Block[] {
  return blocks(body.replace(/\r\n?/g, '\n').split('\n'))
}

function blocks(lines: readonly string[]): Block[] {
  const out: Block[] = []
  let plain: string[] = []
  let quoted: string[] = []
  const flushPlain = () => {
    out.push(...unquoted(plain))
    plain = []
  }
  const flushQuoted = () => {
    // One level off; what is left may be quoted again, and nests.
    const inner = blocks(quoted.map(l => l.replace(/^ ?> ?/, '')))
    if (inner.length > 0) out.push({ kind: 'quote', blocks: inner })
    quoted = []
  }
  for (const line of lines) {
    if (QUOTED.test(line)) {
      if (plain.length) flushPlain()
      quoted.push(line)
    } else if (line.trim() === '' && quoted.length) {
      // A blank line inside a quote's run is the writer's gap, not the quote's end: wait for what follows.
      quoted.push('>')
    } else {
      if (quoted.length) flushQuoted()
      plain.push(line)
    }
  }
  if (quoted.length) flushQuoted()
  if (plain.length) flushPlain()
  return out
}

/** Lines with no quote marks: paragraphs split by blank lines, and lists within them. */
function unquoted(lines: readonly string[]): Block[] {
  const out: Block[] = []
  let para: string[] = []
  const flush = () => {
    out.push(...withLists(para))
    para = []
  }
  for (const line of lines) {
    if (line.trim() === '') {
      if (para.length) flush()
    } else para.push(line.trimEnd())
  }
  if (para.length) flush()
  return out
}

type Marker = { readonly ordered: boolean; readonly n: number; readonly text: string }

function marker(line: string): Marker | null {
  const b = BULLET.exec(line)
  if (b) return { ordered: false, n: 0, text: b[1]! }
  const n = NUMBERED.exec(line)
  if (n) return { ordered: true, n: Number(n[1]), text: n[2]! }
  return null
}

/**
 * One paragraph's lines, split where lists start and end. A list item runs on over indented lines; a line that
 * is neither a marker nor indented ends the list. A list of one numbered line is only a list if it starts at 1,
 * so "2026. A year" stays text.
 */
function withLists(lines: readonly string[]): Block[] {
  const out: Block[] = []
  let text: string[] = []
  let list: { ordered: boolean; start: number; items: string[]; raw: string[] } | null = null
  const flushText = () => {
    if (text.length) out.push({ kind: 'para', text: text.join('\n') })
    text = []
  }
  const flushList = () => {
    if (!list) return
    const { ordered, start, items, raw } = list
    if (ordered && items.length === 1 && start !== 1) text.unshift(...raw)
    else out.push({ kind: 'list', ordered, start, items })
    list = null
  }
  for (const line of lines) {
    const m = marker(line)
    if (m && (!list || list.ordered === m.ordered)) {
      if (!list) {
        flushText()
        list = { ordered: m.ordered, start: m.ordered ? m.n : 1, items: [], raw: [] }
      }
      list.items.push(m.text)
      list.raw.push(line)
    } else if (m) {
      // The other kind of list starts: a new list.
      flushList()
      flushText()
      list = { ordered: m.ordered, start: m.ordered ? m.n : 1, items: [m.text], raw: [line] }
    } else if (list && /^\s+\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`
      list.raw.push(line)
    } else {
      flushList()
      text.push(line)
    }
  }
  flushList()
  flushText()
  return out
}

/** Text quoted for a reply or Paste as Quotation, as plain text: each line gets "> ", and quoted lines one more ">". */
export const quote = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
    .split('\n')
    .map(l => (l === '' ? '>' : QUOTED.test(l) ? `>${l.trimStart()}` : `> ${l}`))
    .join('\n')
