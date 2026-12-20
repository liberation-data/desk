import { DOMParser as PMDOMParser, Fragment } from 'prosemirror-model'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { parsePlain, quote } from './plain.js'
import type { Block } from './plain.js'
import { safeHref, schema } from './schema.js'

/*
 * IN AND OUT, AS HTML AND AS PLAIN TEXT. Mail goes out in both (most readers show the HTML; some, and every
 * quote of it, use the text), and comes in as either. Both directions keep only what the schema holds.
 *
 * The HTML is written here by hand rather than through the DOM, so it can be made where there is no document
 * (a service, a test) and every character in it is escaped by one function.
 */

/** A document from plain text: quotes from "> " lines, lists from "- " and "1. " lines (see plain.ts). */
export function fromPlainText(text: string): PMNode {
  const blocks = toNodes(parsePlain(text))
  return schema.node('doc', null, blocks.length ? blocks : [schema.node('paragraph')])
}

function toNodes(blocks: readonly Block[]): PMNode[] {
  return blocks.map(b => {
    if (b.kind === 'para') return schema.node('paragraph', null, inline(b.text))
    if (b.kind === 'quote') return schema.node('blockquote', null, toNodes(b.blocks))
    const items = b.items.map(item => schema.node('list_item', null, [schema.node('paragraph', null, inline(item))]))
    return b.ordered ? schema.node('ordered_list', { order: b.start }, items) : schema.node('bullet_list', null, items)
  })
}

/** A paragraph's text, its line breaks as breaks, and ~~text~~ struck through (desk#359). */
function inline(text: string): PMNode[] {
  return text.split('\n').flatMap((line, i) => [...(i > 0 ? [schema.node('hard_break')] : []), ...struck(line)])
}

// Markdown's strikethrough, as the plain text writes it (toPlainText): two tildes each side, no space just inside.
const STRUCK = /~~(?=\S)(.*?\S)~~/g

function struck(line: string): PMNode[] {
  const out: PMNode[] = []
  let at = 0
  for (const match of line.matchAll(STRUCK)) {
    if (match.index > at) out.push(schema.text(line.slice(at, match.index)))
    out.push(schema.text(match[1]!, [schema.marks.strike.create()]))
    at = match.index + match[0].length
  }
  if (at < line.length) out.push(schema.text(line.slice(at)))
  return out
}

/**
 * A document from HTML, keeping only what the schema holds (schema.ts): no scripts, styles, images or tables'
 * layout, and links only to the web and mail. What it drops is rewritten so the text says the same (`readable`): a
 * table's rows as lines, its cells apart; 10<sup>6</sup> as 10⁶. Needs a DOM (a page, or jsdom in tests).
 *
 * Safe on any HTML, faithful on most: every mail client writes its own (Gmail's wrapper divs, Outlook's <o:p>),
 * and an odd blank line can come through. To quote a received message in a reply, prefer its plain text through
 * `fromPlainText`, which every message has and reads exactly.
 */
export function fromHTML(html: string): PMNode {
  const body = readable(html)
  for (const br of body.querySelectorAll('br')) if (endsBlock(br)) br.remove()
  const doc = PMDOMParser.fromSchema(schema).parse(body)
  return doc.childCount ? doc : schema.node('doc', null, [schema.node('paragraph')])
}

/**
 * Pasted HTML, made to say what it said once the schema has dropped what it doesn't hold: the editor's paste reads
 * it, as `fromHTML` reads a draft.
 */
export const readablePastedHTML = (html: string): string => readable(html).innerHTML

/**
 * HTML in an inert document (nothing in it runs or loads), with what the schema can't hold rewritten so the text
 * still says the same: a <pre>'s lines as breaks, a table's rows as paragraphs, a raised or lowered number as one.
 */
function readable(html: string): HTMLElement {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  for (const pre of body.querySelectorAll('pre')) breakLines(pre)
  // The innermost first, so a table in a cell is rows before its own row is.
  for (const table of [...body.querySelectorAll('table')].reverse()) flattenTable(table)
  for (const raised of body.querySelectorAll('sup, sub')) shiftedDigits(raised)
  return body
}

/**
 * A table as a paragraph a row, a tab between its cells: the schema has no tables, and a cell's text run into the
 * next one changes what it says (10 and 20 read 1020). Its caption goes first, a paragraph of its own.
 */
function flattenTable(table: Element): void {
  const doc = table.ownerDocument
  const lines = [...table.querySelectorAll('caption, tr')]
    .filter(part => part.closest('table') === table)
    .flatMap(part => {
      const cells = part.nodeName === 'CAPTION' ? [part] : [...part.children].filter(cell => cell.nodeName === 'TD' || cell.nodeName === 'TH')
      const content = cells.flatMap((cell, i) => [...(i ? ['\t'] : []), ...cell.childNodes])
      // A row whose cells hold blocks (a list, a table made rows) is those blocks: a paragraph around them would
      // leave an empty line before them.
      if (cells.some(cell => cell.querySelector(BLOCKS))) return content
      const p = doc.createElement('p')
      p.append(...content)
      return [p]
    })
  table.replaceWith(...lines)
}

const BLOCKS = 'p, div, ul, ol, li, blockquote, pre, h1, h2, h3, h4, h5, h6'

// Digits and signs: minus as the hyphen-minus, the minus sign and the hyphen (- − ‐), and as the en dash a word
// processor puts for one (10<sup>–3</sup>).
const SIGNS = '0123456789+-−‐–=()'
const shifted = (to: string): Readonly<Record<string, string>> => Object.fromEntries([...SIGNS].map((char, i) => [char, to.charAt(i)]))
const RAISED = shifted('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻⁻⁼⁽⁾')
const LOWERED = shifted('₀₁₂₃₄₅₆₇₈₉₊₋₋₋₋₌₍₎')

/**
 * A <sup> or <sub> of digits and signs as the characters that are raised or lowered themselves: the schema keeps no
 * position, and 10<sup>6</sup> read as 106 changes the number. Anything else (1<sup>st</sup>, a footnote's letter)
 * reads the same on the line and is left as it is. Its text changes where it is, so a link or bold around the number
 * (a footnote's <sup><a>1</a></sup>) stays, and the spaces around it (<sup> 2 </sup>) go.
 */
function shiftedDigits(element: Element): void {
  const map = element.nodeName === 'SUP' ? RAISED : LOWERED
  const chars = [...(element.textContent ?? '').trim()]
  if (!chars.length || !chars.every(char => map[char])) return
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode as Text
    text.data = [...text.data].map(char => map[char] ?? '').join('')
  }
}

/**
 * A <pre>'s line ends as breaks: they are its lines (a plain-text message shown as HTML), which the schema, having
 * no <pre>, would otherwise run together as spaces.
 */
function breakLines(pre: Element): void {
  const walker = pre.ownerDocument.createTreeWalker(pre, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const node of texts) {
    const lines = node.data.split(/\r\n?|\n/)
    if (lines.length < 2) continue
    node.replaceWith(...lines.flatMap((line, i) => [...(i ? [pre.ownerDocument.createElement('br')] : []), ...(line ? [line] : [])]))
  }
}

/**
 * A <br> that ends a block draws no line in a browser (Gmail ends every line's <div> with one), so it is dropped
 * rather than kept as a break that would: the rule ProseMirror's own paste uses.
 */
const endsBlock = (br: Element): boolean => !br.nextSibling && !!br.parentNode && !INLINE.test(br.parentNode.nodeName)

const INLINE = /^(a|abbr|b|cite|code|del|em|i|q|s|small|span|strike|strong|sub|sup|u)$/i

/**
 * The document as plain text, as Apple Mail sends it: "> " quotes, "- " and "1. " lists, a link's address after it,
 * and struck text between ~~, as Markdown writes it, so the plain form still says what was struck out.
 */
export function toPlainText(doc: PMNode): string {
  return blocksText(doc.content)
}

function blocksText(content: Fragment): string {
  const out: string[] = []
  content.forEach(node => out.push(blockText(node)))
  return out.join('\n\n')
}

function blockText(node: PMNode): string {
  switch (node.type.name) {
    case 'blockquote':
      return quote(blocksText(node.content))
    case 'bullet_list':
    case 'ordered_list': {
      const items: string[] = []
      const ordered = node.type.name === 'ordered_list'
      node.forEach((item, _, i) => {
        const marker = ordered ? `${(node.attrs.order as number) + i}. ` : '- '
        // An item's later lines sit under its first word, so they read back as the same item.
        const lines = blocksText(item.content).split('\n').filter(l => l !== '')
        items.push(lines.map((l, j) => (j === 0 ? marker : ' '.repeat(marker.length)) + l).join('\n'))
      })
      return items.join('\n')
    }
    default:
      return inlineText(node)
  }
}

function inlineText(node: PMNode): string {
  let text = ''
  // A struck run, between ~~ with its own spaces outside them, as Markdown needs to read it back.
  let run: string | undefined
  const endRun = () => {
    if (run === undefined) return
    const [, before, core, after] = /^(\s*)(.*?)(\s*)$/s.exec(run)!
    text += core ? `${before}~~${core}~~${after}` : run
    run = undefined
  }
  // A link's address goes once after all its text, though part of that text is bold: "the <b>new</b> docs <…>".
  let href: string | undefined
  let shown = ''
  const endLink = () => {
    if (href && href !== shown && href !== `mailto:${shown}`) text += ` <${href}>`
    href = undefined
    shown = ''
  }
  node.forEach(child => {
    const next = linkOf(child)
    const strike = child.isText && child.marks.some(m => m.type.name === 'strike')
    if (!strike || next !== href) endRun()
    if (next !== href) endLink()
    href = next
    const part = child.type.name === 'hard_break' ? '\n' : child.isText ? (child.text ?? '') : ''
    if (strike) run = (run ?? '') + part
    else text += part
    if (href) shown += part
  })
  endRun()
  endLink()
  return text
}

/** The address of the link an inline node is in, if it is one that may be followed. */
function linkOf(node: PMNode): string | undefined {
  const href = node.marks.find(m => m.type.name === 'link')?.attrs.href as string | undefined
  return href && safeHref(href) ? href : undefined
}

/** The document as HTML: p, blockquote, ul, ol, li, br, strong, em, s and a, every character escaped. */
export function toHTML(doc: PMNode): string {
  return htmlOf(doc.content)
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const TAGS: Record<string, string> = { paragraph: 'p', blockquote: 'blockquote', bullet_list: 'ul', list_item: 'li' }

function htmlOf(content: Fragment): string {
  let out = ''
  // One <a> around all of a link's text, though part of it is bold or italic.
  let href: string | undefined
  content.forEach(node => {
    const next = node.isInline ? linkOf(node) : undefined
    if (next !== href) {
      if (href) out += '</a>'
      if (next) out += `<a href="${escape(next)}" rel="noopener noreferrer nofollow">`
      href = next
    }
    out += nodeHTML(node)
  })
  if (href) out += '</a>'
  return out
}

function nodeHTML(node: PMNode): string {
  if (node.isText) return marked(node.marks, escape(node.text ?? ''))
  if (node.type.name === 'hard_break') return '<br>'
  if (node.type.name === 'ordered_list') {
    const order = node.attrs.order as number
    return `<ol${order === 1 ? '' : ` start="${order}"`}>${htmlOf(node.content)}</ol>`
  }
  const tag = TAGS[node.type.name]!
  // An empty line, or a break that ends one, draws no line in a browser: one more <br>, as the editor draws it.
  const end = node.isTextblock && (!node.lastChild || node.lastChild.type.name === 'hard_break') ? '<br>' : ''
  return `<${tag}>${htmlOf(node.content)}${end}</${tag}>`
}

/** Text inside its marks: bold, italic, then struck, so the same text always makes the same HTML. A link is outermost (htmlOf). */
function marked(marks: readonly Mark[], html: string): string {
  let out = html
  if (marks.some(m => m.type.name === 'strike')) out = `<s>${out}</s>`
  if (marks.some(m => m.type.name === 'em')) out = `<em>${out}</em>`
  if (marks.some(m => m.type.name === 'strong')) out = `<strong>${out}</strong>`
  return out
}

/** A document with nothing typed in it: one empty paragraph, or none. */
export const isEmptyDoc = (doc: PMNode): boolean =>
  doc.childCount === 0 || (doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph' && doc.firstChild!.content.size === 0)
