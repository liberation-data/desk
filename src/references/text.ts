/*
 * Text with references in it: `Ask about @Fix the bug` where "@Fix the bug" stands for one task, person or file, and
 * still does once that is renamed. Two forms of the same text:
 *
 *   - the VALUE an app keeps and sends, Markdown, each reference a link in it: `Ask about [#Fix the bug](ref:task/k3J…)`
 *   - the DRAFT a person sees and edits, with the name alone, and where each reference stands in it
 *
 * Pure functions over both. What a key means, and whether its reader may see what it names, is the app's to say: a
 * reference is words, and carries no access. Nothing is read out of the signs themselves: `@Ada`, `#tag` and `/path` that
 * nobody chose from the list are the words they are.
 */

/** `@` addresses somebody: a person, an agent. `#` names a thing: a task, a file. `/` names what can be done: a command, a tool. */
export type ReferenceSign = '@' | '#' | '/'

export interface Reference {
  readonly sign: ReferenceSign
  /** What kind of thing it is, to the app: small letters and `-`, 24 at most (`task`, `shared-file`). */
  readonly kind: string
  /** Its name when it was chosen. For the person reading: the key says which one it is. */
  readonly name: string
  /** Which one it is, to the app: an id of its own, 200 characters at most. */
  readonly key: string
}

/** A reference where it stands in a text, from `at` up to `end`. */
export interface PlacedReference extends Reference {
  readonly at: number
  readonly end: number
}

/** One in a draft. */
export interface Standing extends PlacedReference {
  /** Found by its name in the words, not chosen or brought: words again where they come to be a link's of the text's own. */
  readonly named?: true
}

/** The text a person sees, and the references standing in it, in order. */
export interface Draft {
  readonly text: string
  readonly references: readonly Standing[]
}

/** A link's words hold any character of Markdown's own only behind a `\`. */
const WRITTEN = /\[([@#/])((?:\\[!-/:-@[-`{-~]|[^\\[\]\n]){1,360})\]\(ref:([a-z][a-z-]{0,23})\/((?:[\w.~-]|%[\dA-F]{2}){1,1800})\)/gu
const LONGEST_NAME = 180
const LONGEST_KEY = 200

/** An id as a link's address holds it, where a bracket of its own would end the link; and back, null for no id. */
const addressOf = (key: string) => encodeURIComponent(key).replace(/[!'()*]/g, mark => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`)
const keyAt = (address: string): string | null => {
  try {
    const key = decodeURIComponent(address)
    return key.length <= LONGEST_KEY && !/\p{Cc}/u.test(key) ? key : null
  } catch {
    return null
  }
}

/** A name a reference can hold: on one line, no longer than the longest. */
const plainName = (name: string) =>
  name.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, LONGEST_NAME).replace(/[\uD800-\uDBFF]$/, '').trim()

/** A reference written out, or null for one no value can hold: no name, a kind or a key that isn't one. */
function writtenOut({ sign, kind, name, key }: Reference): string | null {
  try {
    const written = `[${sign}${plainName(name).replace(/[\\[\]*_`<]/g, '\\$&')}](ref:${kind}/${addressOf(key)})`
    const [read] = referencesIn(written)
    return read?.end === written.length && read.at === 0 ? written : null
  } catch (error) {
    // Half of a character, which no address holds.
    if (error instanceof URIError) return null
    throw error
  }
}

/** Whether a value can hold a reference: what an app offers may not be one. */
export const canWrite = (reference: Reference) => writtenOut(reference) !== null

/** A reference written out, as a value holds it: a Markdown link, so any other reader of the text shows the name. */
export function writeReference(reference: Reference): string {
  const written = writtenOut(reference)
  if (written === null) throw new RangeError(`not a reference that can be written: ${reference.kind} ${reference.key}`)
  return written
}

/**
 * The references in a value, each where it is written out there. In code one is only an example of itself, as it is to any
 * Markdown reader, and one no reference could be written as (a blank name, one too long) is the words it is.
 */
export function referencesIn(value: string): PlacedReference[] {
  // Any line end is one, and a place in the text is the same place whichever it has.
  const code = value.includes('](ref:') ? codeIn(value.replace(/\r\n/g, ' \n').replace(/\r/g, '\n')).ranges : []
  return Array.from(value.matchAll(WRITTEN)).flatMap(found => {
    const { index } = found
    const key = keyAt(found[4]!)
    const name = found[2]!.replace(/\\(.)/gu, '$1')
    if (key === null || !name || plainName(name) !== name || isMarked(value, index) || within(code, index)) return []
    return [{ sign: found[1] as ReferenceSign, kind: found[3]!, name, key, at: index, end: index + found[0].length }]
  })
}

/** Whether what stands before the bracket at `at` makes it no link: a `\`, or the `!` of a picture. */
function isMarked(text: string, at: number): boolean {
  const escaped = (to: number) => {
    let from = to
    while (text[from - 1] === '\\') from--
    return (to - from) % 2 === 1
  }
  return escaped(at) || (text[at - 1] === '!' && !escaped(at - 1))
}

/** A value as a person sees it. A text field has one kind of line end, so the draft has too. */
export function draftOf(value: string): Draft {
  const lines = value.replace(/\r\n?/g, '\n')
  let text = ''
  let from = 0
  const references = referencesIn(lines).map(({ at, end, ...reference }) => {
    text += lines.slice(from, at)
    from = end
    const start = text.length
    text += reference.sign + reference.name
    return { ...reference, at: start, end: text.length }
  })
  return { text: text + lines.slice(from), references }
}

/** What a draft stands for: the value to keep and send. */
export const valueOf = (draft: Draft): string => laidOut(draft).value

/** A draft's value, and where each of its references is written in it. */
function laidOut({ text, references }: Draft): { readonly value: string; readonly places: readonly Span[] } {
  let value = ''
  let from = 0
  const places = references.map(({ at, end, ...reference }) => {
    value += text.slice(from, at)
    from = end
    const start = value.length
    value += writeReference(reference)
    return { from: start, to: value.length }
  })
  return { value: value + text.slice(from), places }
}

/** A value as plain words, for a title, a notification or a search: each reference as its sign and name. */
export const plainText = (value: string) => draftOf(value).text

/** A part of a text, from `from` up to `to`. */
export interface Span {
  readonly from: number
  readonly to: number
}

/** A draft after a change, and where the caret stands in it. */
export interface Edited {
  readonly draft: Draft
  readonly caret: number
  /** Where the change begins. */
  readonly from: number
}

const sharedStart = (a: string, b: string) => {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

const sharedEnd = (a: string, b: string) => {
  let i = 0
  while (i < a.length && i < b.length && a.at(-1 - i) === b.at(-1 - i)) i++
  return i
}

/** `text` in place of what stood from `from` up to `to`: references it touches are plain words from then on, others move with their text. */
function replaced({ text, references }: Draft, from: number, to: number, put: string): Draft {
  const by = put.length - (to - from)
  return {
    text: text.slice(0, from) + put + text.slice(to),
    references: references
      .filter(({ at, end }) => end <= from || at >= to)
      .map(reference => (reference.at >= to ? { ...reference, at: reference.at + by, end: reference.end + by } : reference)),
  }
}

/** What of `was` the change to `text` took the place of: `over`, what was selected as it was made, where that explains it. */
function changed(was: string, text: string, caret: number, over: Span | undefined): Span {
  if (over && caret >= over.from && text.length - caret === was.length - over.to
    && text.startsWith(was.slice(0, over.from)) && text.endsWith(was.slice(over.to))) return over
  // Typing, deleting and pasting change what ends at the caret, and leave all after it. Anything else (a spelling put
  // right elsewhere, by a script that leaves the caret) is found from both ends, which then finds less of it changed.
  const before = (after: number): Span => ({ from: sharedStart(was.slice(0, was.length - after), text.slice(0, text.length - after)), to: was.length - after })
  const ends = before(sharedEnd(was, text))
  const left = text.length - caret
  if (left > was.length || !was.endsWith(text.slice(caret))) return ends
  const typed = before(left)
  return ends.to - ends.from < typed.to - typed.from ? ends : typed
}

/** What a deletion from `from` up to `to` takes: all of each reference it touches. */
export const wholeOf = ({ references }: Draft, { from, to }: Span): Span =>
  references.filter(({ at, end }) => at < to && end > from).reduce((all, { at, end }) => ({ from: Math.min(all.from, at), to: Math.max(all.to, end) }), { from, to })

/**
 * A draft after the person changed its text to `text`, their caret now at `caret`. `over` is what they had selected.
 *
 * A reference is whole: deleting any of it deletes it all, and typing inside it leaves plain words. One written out in
 * text that is pasted, or typed by hand, is a reference when it only names a thing (`#`). `@` and `/` come in as the
 * words they show: whom text from elsewhere addresses is for `addressedIn` to find by name, never the key it brought.
 * `whole` is false for an Undo, which puts back what stood there before, and never less.
 */
export function edited(draft: Draft, text: string, caret: number, over?: Span, whole = true): Edited {
  const { from, to } = changed(draft.text, text, caret, over)
  const put = text.slice(from, text.length - (draft.text.length - to))
  if (from === to && !put) return { draft, caret, from }
  if (whole && !put) {
    const all = wholeOf(draft, { from, to })
    return settled({ draft: replaced(draft, all.from, all.to, ''), caret: all.from, from: all.from })
  }
  return settled({ draft: replaced(draft, from, to, put), caret, from })
}

/**
 * A draft made to say what its value will say to whoever reads that, so that nobody is addressed without a mark over them,
 * and none is marked who isn't: a reference that now stands in code is words, as is one found by name in the words of a
 * link, and one written out among the words is what a person sees of it. Again until nothing changes, as what one leaves can read as another.
 */
function settled(edit: Edited): Edited {
  let { draft, caret, from } = edit
  for (;;) {
    const { text, references } = draft
    const { value, places } = laidOut(draft)
    const read = referencesIn(value)
    const starts = new Set(read.map(({ at }) => at))
    const kept = references.filter(({ at, named }, i) => starts.has(places[i]!.from) && !(named && inLink(draft, at)))
    if (kept.length < references.length) {
      draft = { text, references: kept }
      continue
    }
    const own = new Set(places.map(place => place.from))
    const brought = read.filter(({ at }) => !own.has(at))
    if (!brought.length) return { draft, caret, from }
    // From the last, so those before keep their places. The draft's own are longer in the value than in the text.
    let before = places.length
    let longer = value.length - text.length
    for (const { at: start, end: stop, ...reference } of brought.toReversed()) {
      while (before && places[before - 1]!.from > start) {
        before--
        longer -= places[before]!.to - places[before]!.from - (references[before]!.end - references[before]!.at)
      }
      const [at, end] = [start - longer, stop - longer]
      const words = reference.sign + reference.name
      draft = replaced(draft, at, end, words)
      if (reference.sign === '#') draft = withReferences(draft, [{ ...reference, at, end: at + words.length }])
      // A caret in the link stays by its letter: past the bracket, and with no `\\` before a mark.
      const inName = (to: number) => Math.min(text.slice(at + 1, Math.max(to, at + 1)).replace(/\\(.)/gu, '$1').length, words.length)
      caret = caret >= end ? caret + words.length - (end - at) : caret > at ? at + inName(caret) : caret
    }
  }
}

const inOrder = (references: readonly Standing[]) => [...references].sort((a, b) => a.at - b.at)

/** A draft with `choice`, words or a reference, in place of what stood from `from` up to `to`, and a space after it. */
export function inserted(draft: Draft, from: number, to: number, choice: string | Reference): Edited {
  // One no value can hold is the words it shows.
  const put = typeof choice === 'string' || canWrite(choice) ? choice : choice.sign + plainName(choice.name)
  const words = typeof put === 'string' ? put.trim() : put.sign + plainName(put.name)
  // A part of a path (`#memory:`) goes on: what is in it comes next.
  const space = words.endsWith(':') || /^\s/u.test(draft.text.slice(to)) ? '' : ' '
  const next = replaced(draft, from, to, words + space)
  const end = from + words.length
  const references = typeof put === 'string' ? next.references
    : inOrder([...next.references, { ...put, name: plainName(put.name), at: from, end }])
  return settled({ draft: { text: next.text, references }, caret: words.endsWith(':') ? end : end + 1, from })
}

/** What is being typed after a sign: the start of a name to look for. */
export interface Sought {
  readonly sign: ReferenceSign
  /** The words after the sign, as typed. */
  readonly words: string
  /** Where the sign stands, and where the words end: the caret. */
  readonly at: number
  readonly end: number
  /** How much of the text is after all that was typed for it: more words may stand between, where the caret went back. */
  readonly rest: number
}

/*
 * A sign counts where a word can start: "me@example.org" and "and/or" name nothing. A space after it is
 * none either, so "# Title" is a heading, nor is a number after `#`: "#640". A name may hold spaces, so `@` and `#` are
 * followed over a few words, up to a `/` that starts one of its own; what can be done is one word (`/focus`), and a second `/` makes it a path.
 */
const SOUGHT = /(?:^|[\s([“‘"'])(?:(@)(?!\s)((?:(?!\s\/(?:\S|$))[^@#\n]){0,60})|(#)((?:\p{L}(?:(?!\s\/(?:\S|$))[^@#\n]){0,60})?)|(\/)([^\s/@]{0,60}))$/u
const MOST_SPACES = 4

const LONGEST_SOUGHT = 64

/** Whether a place is in one of `ranges`, which are in order. */
const within = (ranges: readonly Span[], at: number) => ranges.some(({ from, to }) => from <= at && at < to)

/** A line with its tabs as the spaces they stand for, so that a place in it is a column: only its start is asked how far in it is. */
function columnsOf(line: string): string {
  let from = 0
  let columns = ''
  for (let tab = line.indexOf('\t'); tab >= 0; tab = line.indexOf('\t', from)) {
    columns += line.slice(from, tab)
    columns += ' '.repeat(4 - (columns.length % 4))
    from = tab + 1
  }
  return columns + line.slice(from)
}

const FENCE = /^(?:`{3,}(?!.*`)|~{3,})/
const ITEM = /^(?:[-+*]|(\d{1,9})[.)])(?= |$)/
const HEADING = /^#{1,6}(?: |$)/
const RULE = /^(?:(?:\* *){3}|(?:_ *){3}|(?:- *){3})/

/** Where a line's end begins that is one mark again and again: a rule, from any three of them on. */
function ruledFrom(line: string): number {
  const mark = line.trimEnd().at(-1)
  let from = line.length
  while (from && (line[from - 1] === ' ' || line[from - 1] === mark)) from--
  return from
}
/** What makes a heading of the paragraph over it. */
const UNDERLINE = /^(?:=+|-+) *$/

/** What a line stands in: a quotation, or a list item whose text begins `inside` columns further in. `bare` while the item holds nothing. */
type Container = { readonly inside?: undefined; readonly bare?: undefined } | { readonly inside: number; bare: boolean }

/**
 * Where a Markdown text is code: a block between fences or set in by four spaces, and what stands between runs of as many
 * backticks in one paragraph. `loose` are the runs that nothing closes yet. Its blocks are found as CommonMark finds them
 * (https://spec.commonmark.org/0.31.2/#phase-1-block-structure): which quotations and items a line goes on in, what
 * starts in it, and then its text.
 */
function codeIn(text: string): { readonly ranges: readonly Span[]; readonly loose: readonly number[] } {
  const ranges: Span[] = []
  const loose: number[] = []
  const open: Container[] = []
  /** The first quotation of those. */
  let quote: number | undefined
  let fence: { readonly mark: string; readonly from: number } | undefined
  let paragraph: number | undefined
  const endParagraph = (to: number) => {
    if (paragraph !== undefined) spansIn(text, paragraph, to, ranges, loose)
    paragraph = undefined
  }
  let next = 0
  for (const written of text.split('\n')) {
    const from = next
    const to = from + written.length
    next = to + 1
    const line = columnsOf(written)
    /** Where its words end. Only spaces and tabs are empty here: a no-break space is a word. */
    let ended = line.length
    while (line[ended - 1] === ' ') ended--
    let at = 0
    let set = 0
    /** Where the next words are. Each place in a line is looked at once, however much it is nested. */
    let words = 0
    const look = () => {
      words = Math.max(words, at)
      while (line[words] === ' ') words++
      set = words - at
    }
    const ruled = ruledFrom(line)
    /** A line that is a heading or a rule, whole: no paragraph goes on through it. */
    const alone = () => HEADING.test(rest()) || (at + set >= ruled && RULE.test(rest()))
    const rest = () => line.slice(at + set)
    const quoted = () => set < 4 && line[at + set] === '>'
    const intoQuote = () => {
      at += set + 1
      if (line[at] === ' ') at++
    }

    let goesOn = 0
    if (!ended) {
      // An empty line ends a quotation, and an item that holds nothing. No other is asked: there can be thousands of either.
      goesOn = open.length - (open.at(-1)?.bare ? 1 : 0)
      if (quote !== undefined) goesOn = Math.min(goesOn, quote)
      at = line.length
    } else for (const one of open) {
      look()
      if (one.inside === undefined) {
        if (!quoted()) break
        intoQuote()
      } else if (rest() ? set < one.inside : one.bare) break
      else at += Math.min(one.inside, set)
      goesOn++
    }
    look()
    if (fence) {
      // One ends with a line of as many of its marks, or with what it stands in.
      const inIt = goesOn === open.length
      const [marks] = /^(?:`+|~+|)/.exec(rest())!
      const ends = inIt && set < 4 && marks[0] === fence.mark[0] && marks.length >= fence.mark.length && words + marks.length >= ended
      if (inIt && !ends) continue
      ranges.push({ from: fence.from, to: ends ? to : from })
      fence = undefined
      if (ends) continue
    }

    const close = () => {
      open.length = goesOn
      if (quote !== undefined && quote >= goesOn) quote = undefined
    }
    /** Something starts in this line: what it doesn't go on in ends before it. */
    const start = () => {
      endParagraph(from)
      close()
      // Whatever is in an item was the first in it, but for the last.
      const last = open.at(-1)
      if (last?.bare) last.bare = false
    }
    const enter = (one: Container) => {
      start()
      if (one.inside === undefined) quote ??= open.length
      open.push(one)
      goesOn = open.length
      look()
    }
    for (;;) {
      if (quoted()) {
        intoQuote()
        enter({})
        continue
      }
      const item = set < 4 && !alone() && !(paragraph !== undefined && goesOn === open.length && UNDERLINE.test(rest())) && ITEM.exec(rest())
      if (!item) break
      const after = words + item[0].length
      const empty = after >= ended
      let space = 0
      while (space < 5 && line[after + space] === ' ') space++
      // Only a list that begins at 1, and with words, ends the paragraph before it.
      if (paragraph !== undefined && goesOn === open.length && (empty || (item[1] !== undefined && Number(item[1]) !== 1))) break
      const wide = item[0].length + (!empty && space < 5 ? space : 1)
      const inside = set + wide
      at += inside
      enter({ inside, bare: true })
    }

    const said = rest()
    if (!said) {
      endParagraph(from)
      close()
    } else if (set >= 4) {
      if (paragraph !== undefined) continue
      start()
      ranges.push({ from, to: next })
    } else {
      const [mark] = FENCE.exec(said) ?? []
      if (mark) {
        start()
        fence = { mark, from }
      } else if (alone()) {
        start()
        spansIn(text, from, to, ranges, loose)
      } else if (paragraph === undefined) {
        start()
        paragraph = from
      } else if (goesOn === open.length && UNDERLINE.test(said)) endParagraph(from)
      // Any other line goes on with the paragraph, also one short of the quotation or the item that is in.
    }
  }
  if (fence) ranges.push({ from: fence.from, to: Infinity })
  endParagraph(text.length)
  return { ranges, loose }
}

/** The code between backticks from `from` up to `to`, a paragraph. */
function spansIn(text: string, from: number, to: number, ranges: Span[], loose: number[]) {
  const runs = Array.from(text.slice(from, to).matchAll(/`+/g), ({ 0: { length }, index }) => ({ at: from + index, length }))
  // The last of each length: past it, one that opens is closed by none, and needn't be looked for.
  const last = new Map(runs.map(({ length }, i) => [length, i]))
  for (let i = 0; i < runs.length; i++) {
    let { at, length } = runs[i]!
    // A backtick after a `\` opens nothing, though one can close there: in code a `\` is only itself.
    let slashes = 0
    while (at - slashes > from && text[at - slashes - 1] === '\\') slashes++
    if (slashes % 2) {
      at++
      length--
    }
    if (!length) continue
    let close = i + 1
    if ((last.get(length) ?? -1) <= i) close = runs.length
    while (close < runs.length && runs[close]!.length !== length) close++
    if (close === runs.length) {
      loose.push(at)
      continue
    }
    ranges.push({ from: at, to: runs[close]!.at + length })
    i = close
  }
}

/** A link of the text's own, its words and its address: a name in it is that link's. */
const LINK = /\[(?:\\.|\n(?!\s*\n)|[^\\[\]\n]|\[(?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]]){0,200}\]){0,1000}\]){0,1000}\](?:\((?:\\.|[^\\()\n]|\([^()\n]*\)){0,2000}\)|\[[^\]\n]{0,1000}\])/gu

interface Markdown {
  readonly text: string
  readonly code: ReturnType<typeof codeIn>
  readonly links: readonly Span[]
}

/** What each draft is as Markdown, read once: a paste asks it for every name. */
const readings = new WeakMap<Draft, Markdown>()

function markdownOf(draft: Draft): Markdown {
  let read = readings.get(draft)
  if (!read) {
    // Each reference is one word: its name is no Markdown of the text's.
    let from = 0
    const text = draft.references.map(({ at, end }) => {
      const before = draft.text.slice(from, at)
      from = end
      return before + 'x'.repeat(end - at)
    }).join('') + draft.text.slice(from)
    read = { text, code: codeIn(text), links: Array.from(text.matchAll(LINK), ({ 0: { length }, index }) => ({ from: index + 1, to: index + length })) }
    readings.set(draft, read)
  }
  return read
}

/** Whether any of what is written from `from` up to `to` is code, or will be once a backtick before it on its line is closed. */
function inCode(draft: Draft, from: number, to: number): boolean {
  const { text, code } = markdownOf(draft)
  const line = text.lastIndexOf('\n', to - 1) + 1
  return code.ranges.some(range => range.from < to && range.to > from) || code.loose.some(run => run >= line && run < to)
}

const inLink = (draft: Draft, at: number) => within(markdownOf(draft).links, at)

const NAME_GOES_ON = /^[\p{L}\p{N}_-]/u
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Everyone by their name in small letters, and how long names are, the longest first: looked up once for each `@` in a paste. */
const books = new WeakMap<readonly Reference[], { readonly names: Map<string, Reference[]>; readonly lengths: number[] }>()

function bookOf(everyone: readonly Reference[]) {
  let book = books.get(everyone)
  if (!book) {
    const names = new Map<string, Reference[]>()
    for (const one of everyone) {
      const name = one.name.toLowerCase()
      const others = names.get(name)
      if (others) others.push(one)
      else names.set(name, [one])
    }
    book = { names, lengths: [...new Set(everyone.map(({ name }) => name.length))].filter(Boolean).sort((a, b) => b - a) }
    books.set(everyone, book)
  }
  return book
}

/** Whom the text addresses with the `@` at `at`, their name in full, the longest there; null for nobody, or two of one name. */
export function addressedAt(draft: Draft, at: number, everyone: readonly Reference[]): Standing | null {
  const { text, references } = draft
  if (text[at] !== '@' || !/^$|[\s([“‘"']/u.test(text.slice(Math.max(at - 1, 0), at))) return null
  const { names, lengths } = bookOf(everyone)
  for (const length of lengths) {
    const end = at + 1 + length
    const who = names.get(text.slice(at + 1, end).toLowerCase())?.filter(({ name }) => name.length === length)
    if (!who?.length || NAME_GOES_ON.test(text.slice(end, end + 2)) || references.some(reference => reference.at < end && reference.end > at)) continue
    if (who.length > 1) return null
    const found = { ...who[0]!, name: text.slice(at + 1, end), at, end, named: true as const }
    return canWrite(found) && !inCode(draft, at, at + 1) && !inLink(draft, at) ? found : null
  }
  return null
}

/** Whether a draft holds words beside its references and `who`, being named in it. */
export const saysMore = ({ text, references }: Draft, who: Standing) =>
  /[\p{L}\p{N}]/u.test([...references, who].reduce((left, { at, end }) => left.slice(0, at) + ' '.repeat(end - at) + left.slice(end), text))

/** Whether what is typed from the `@` at `at` up to the caret may yet become a longer name. */
export const goesOn = ({ text }: Draft, at: number, caret: number, everyone: readonly Reference[]) =>
  everyone.some(({ name }) => name.length > caret - at - 1 && same(name.slice(0, caret - at - 1), text.slice(at + 1, caret)))

/** What an edit left, with everyone addressed by name from `from` up to `to` as references: what a paste brought. */
export function addressedIn(edit: Edited, from: number, to: number, everyone: readonly Reference[]): Edited {
  const { draft } = edit
  const found: Standing[] = []
  for (let at = draft.text.indexOf('@', from); at >= 0 && at < to; at = draft.text.indexOf('@', Math.max(at + 1, found.at(-1)?.end ?? 0))) {
    const who = addressedAt(draft, at, everyone)
    if (who) found.push(who)
  }
  return withNames(edit, found)
}

/** What an edit left, with `found` as references too: one more of them can end what was code, or start it. */
export const withNames = (edit: Edited, found: readonly Standing[]): Edited =>
  found.length ? settled({ ...edit, draft: withReferences(edit.draft, found) }) : edit

const withReferences = ({ text, references }: Draft, found: readonly Standing[]): Draft => ({ text, references: inOrder([...references, ...found]) })

/** What is being typed after a sign, with the caret at `caret`; null when it is after none. `was` is what was, before the caret moved or another letter. */
export function soughtAt(draft: Draft, caret: number, was?: Sought): Sought | null {
  const { text, references } = draft
  if (references.some(({ at, end }) => at < caret && caret < end)) return null
  // A reference is finished: its own sign seeks nothing, and a sign before it isn't followed across it.
  const from = references.reduce((last, { end }) => (end <= caret ? end : last), 0)
  const [, ...found] = SOUGHT.exec(text.slice(Math.max(from, caret - LONGEST_SOUGHT), caret)) ?? []
  const [sign, words] = found.filter(part => part !== undefined)
  if (words === undefined || words.split(/\s/u).length > MOST_SPACES + 1) return null
  const at = caret - words.length - 1
  if (inCode(draft, at, caret)) return null
  const rest = text.length - caret
  return { sign: sign as ReferenceSign, words, at, end: caret, rest: was?.at === at && was.sign === sign ? Math.min(was.rest, rest) : rest }
}

/** A part of a draft, with the references that stand whole in it. */
export const partOf = ({ text, references }: Draft, { from, to }: Span): Draft => ({
  text: text.slice(from, to),
  references: references.filter(({ at, end }) => at >= from && end <= to).map(reference => ({ ...reference, at: reference.at - from, end: reference.end - from })),
})
