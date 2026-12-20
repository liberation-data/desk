import { Schema } from 'prosemirror-model'
import type { Mark, Node as PMNode } from 'prosemirror-model'

/*
 * WHAT A DESK EDITOR HOLDS, AND NOTHING ELSE: paragraphs, quotes (nested), bulleted and numbered lists, line
 * breaks, and text that is bold, italic, struck through or a link. That is what mail and notes are written in, and each part has
 * a plain-text form (plain.ts), so nothing typed here is lost when it is sent as plain text.
 *
 * The schema is also the paste filter. HTML coming in (pasted, or a message being replied to) is read through
 * it, so a table, a script, a style or a font becomes the text it held and no more: what isn't listed here
 * can't get in.
 */

/** Where a link may go: the web and mail. A `javascript:` link, or a `data:` one, is kept as its text. */
export const safeHref = (href: string): boolean => /^(https?:|mailto:)/i.test(href.trim())

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }, { tag: 'div', priority: 0 }],
      toDOM: () => ['p', 0],
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    bullet_list: {
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
    },
    ordered_list: {
      content: 'list_item+',
      group: 'block',
      attrs: { order: { default: 1, validate: 'number' } },
      parseDOM: [
        {
          tag: 'ol',
          getAttrs: dom => {
            // Digits only, as a browser reads it: "" or "1e9" isn't a start, and the list counts from 1.
            const start = (dom as HTMLElement).getAttribute('start')?.trim() ?? ''
            return { order: /^-?\d{1,9}$/.test(start) ? Number(start) : 1 }
          },
        },
      ],
      toDOM: node => (node.attrs.order === 1 ? ['ol', 0] : ['ol', { start: node.attrs.order }, 0]),
    },
    list_item: {
      content: 'paragraph block*',
      defining: true,
      parseDOM: [{ tag: 'li' }],
      toDOM: () => ['li', 0],
    },
    text: { group: 'inline' },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
  },
  marks: {
    link: {
      attrs: { href: { validate: 'string' } },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs: dom => {
            // As a browser reads it: no tabs or line breaks, which would start a line of its own in the plain text.
            const href = ((dom as HTMLElement).getAttribute('href') ?? '').replace(/[\t\n\r]/g, '').trim()
            return safeHref(href) ? { href } : false
          },
        },
      ],
      // A link opens elsewhere, never in this page, and tells the place it goes nothing about where it came from.
      toDOM: (mark: Mark) => ['a', { href: mark.attrs.href, rel: 'noopener noreferrer nofollow', target: '_blank' }, 0],
    },
    em: {
      parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
      toDOM: () => ['em', 0],
    },
    strong: {
      parseDOM: [
        { tag: 'strong' },
        // Google Docs wraps everything in <b style="font-weight:normal">: that isn't bold.
        { tag: 'b', getAttrs: dom => (dom as HTMLElement).style.fontWeight !== 'normal' && null },
        // ...and sets text inside bold back to a normal weight with a style.
        { style: 'font-weight=400', clearMark: mark => mark.type.name === 'strong' },
        { style: 'font-weight', getAttrs: value => /^(bold(er)?|[5-9]\d{2,})$/.test(value as string) && null },
      ],
      toDOM: () => ['strong', 0],
    },
    // Struck through, as an edit that shows what changed: "the meeting is ~~Monday~~ Tuesday". Dropped, the sentence
    // would say the opposite (desk#359). <del> marking a tracked change is read as struck too: there are no changes.
    strike: {
      parseDOM: [
        { tag: 's' },
        { tag: 'del' },
        { tag: 'strike' },
        { style: 'text-decoration', getAttrs: value => /\bline-through\b/.test(value as string) && null },
        { style: 'text-decoration-line', getAttrs: value => /\bline-through\b/.test(value as string) && null },
      ],
      // <s>, which assistive technology is told is a deletion, so a screen reader can say so where it reads formatting.
      toDOM: () => ['s', 0],
    },
  },
})

export type EditorNode = PMNode
