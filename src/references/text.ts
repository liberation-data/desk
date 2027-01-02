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
  /** Found by its name in the words, not chosen or brought: words again where they come to be an address's, or a link's of the text's own. */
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
 * The references in a value, each where it is written out there: in code too, as what a person put there is theirs wherever
 * it stands. One behind a `\` is the words it is, as is one no reference could be written as (a blank name, one too long).
 */
export function referencesIn(value: string): PlacedReference[] {
  return Array.from(value.matchAll(WRITTEN)).flatMap(found => {
    const { index } = found
    const key = keyAt(found[4]!)
    const name = found[2]!.replace(/\\(.)/gu, '$1')
    if (key === null || !name || plainName(name) !== name || escaped(value, index)) return []
    return [{ sign: found[1] as ReferenceSign, kind: found[3]!, name, key, at: index, end: index + found[0].length }]
  })
}

/** Whether the mark at `at`, a bracket or a backtick, has a `\` of its own before it, which makes it a word's. */
function escaped(text: string, at: number): boolean {
  let from = at
  while (text[from - 1] === '\\') from--
  return (at - from) % 2 === 1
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

/**
 * What a draft stands for: the value to keep and send. Words that read as a link there are words behind a `\`, as in any
 * Markdown, and so are those that one put there makes a link of.
 */
export function valueOf(draft: Draft): string {
  let { value, places } = laidOut(draft)
  for (;;) {
    const own = new Set(places.map(({ from }) => from))
    const words = referencesIn(value).filter(({ at }) => !own.has(at))
    if (!words.length) return value
    for (const { at } of words.toReversed()) {
      value = `${value.slice(0, at)}\\${value.slice(at)}`
      places = places.map(({ from, to }) => (from > at ? { from: from + 1, to: to + 1 } : { from, to }))
    }
  }
}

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
 * what is pasted or typed, by hand too, is a reference when it only names a thing (`#`). `@` and `/` come in as the
 * words they show: whom text from elsewhere addresses is for `addressedIn` to find by name, never the key it brought.
 * Nothing else is read as a link: what a deletion leaves is its words. `whole` is false for an Undo, which puts back
 * what stood there before, and never less nor more.
 */
export function edited(draft: Draft, text: string, caret: number, over?: Span, whole = true): Edited {
  const { from, to } = changed(draft.text, text, caret, over)
  const put = text.slice(from, text.length - (draft.text.length - to))
  if (from === to && !put) return { draft, caret, from }
  if (whole && !put) {
    const all = wholeOf(draft, { from, to })
    return settled({ draft: replaced(draft, all.from, all.to, ''), caret: all.from, from: all.from })
  }
  return settled({ draft: replaced(draft, from, to, put), caret, from }, whole ? { from, to: from + put.length } : undefined)
}

/** A draft with `piece`, a part of one, in place of what stood from `from` up to `to`: its words as words, its references as they are. */
export const carriedIn = (draft: Draft, { from, to }: Span, { text, references }: Draft): Edited =>
  settled({ draft: withReferences(replaced(draft, from, to, text), references.map(({ named, ...one }) => ({ ...one, at: one.at + from, end: one.end + from }))), caret: from + text.length, from })

/**
 * A draft made to say what its value will say to whoever reads that, so that nobody is addressed without a mark over them,
 * and none is marked who isn't: one with a `\` before it is words, as is one found by name in the words of a link, or in
 * an address. One written out in what was just typed or pasted, `fresh`, is what a person sees of it; any other is words,
 * as the value writes them. Not one pass: what one leaves can read as another, as the words of
 * `[#a[@b](ref:x/y)](ref:task/k)` are a link once the one inside is its words, and the `\` a name ends in makes words of
 * the next. So again until nothing changes.
 */
function settled(edit: Edited, fresh?: Span): Edited {
  let { draft, caret, from } = edit
  let typed = fresh
  for (;;) {
    const { text, references } = draft
    const { value, places } = laidOut(draft)
    const read = referencesIn(value)
    const starts = new Set(read.map(({ at }) => at))
    const kept = references.filter(({ at, end, named }, i) => starts.has(places[i]!.from) && !(named && (inLink(draft, at) || inAddress(text, end))))
    if (kept.length < references.length) {
      draft = { text, references: kept }
      continue
    }
    const own = new Set(places.map(place => place.from))
    const brought = read.filter(({ at }) => !own.has(at))
    let taken = false
    // From the last, so those before keep their places. The draft's own are longer in the value than in the text.
    let before = places.length
    let longer = value.length - text.length
    for (const { at: start, end: stop, ...reference } of brought.toReversed()) {
      while (before && places[before - 1]!.from > start) {
        before--
        longer -= places[before]!.to - places[before]!.from - (references[before]!.end - references[before]!.at)
      }
      const [at, end] = [start - longer, stop - longer]
      if (!typed || at >= typed.to || end <= typed.from) continue
      taken = true
      const words = reference.sign + reference.name
      draft = replaced(draft, at, end, words)
      if (reference.sign === '#') draft = withReferences(draft, [{ ...reference, at, end: at + words.length }])
      // A caret in the link stays by its letter: past the bracket, and with no `\\` before a mark.
      const inName = (to: number) => Math.min(text.slice(at + 1, Math.max(to, at + 1)).replace(/\\(.)/gu, '$1').length, words.length)
      const by = words.length - (end - at)
      caret = caret >= end ? caret + by : caret > at ? at + inName(caret) : caret
      typed = { from: Math.min(typed.from, at), to: typed.to >= end ? typed.to + by : at + words.length }
    }
    if (!taken) return { draft, caret, from }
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
 * Where a word starts, for the list and for a name in full alike: at the start of the text, after white space, an opening
 * bracket or quote, or a full-width mark that ends a clause ("你好，@"), which is a space to the scripts that use it. `@`
 * and `#` start one after a `:` or `：` too ("cc:@Ada"), and after a letter of a script written without spaces between its words
 * ("请问@", "こんにちは、#タ"); `/` not, as there it is what it is anywhere, a separator: "https:/", "和/或". Anywhere else
 * a sign is in a word: "me@example.org", "and/or", "C#", "~/dev", "и/или".
 */
const SPACE = String.raw`\s\p{Ps}\p{Pi}"'，。、！？；｡､`
const WORD_START = String.raw`(?<=^|[${SPACE}:：\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}])`
const PATH_START = String.raw`(?<=^|[${SPACE}])`
const STARTS_WORD = new RegExp(`${WORD_START}@`, 'uy')
const startsWord = (text: string, at: number) => ((STARTS_WORD.lastIndex = at), STARTS_WORD.test(text))
/*
 * A space after a sign is none, so "# Title" is a heading, nor is a number after `#`: "#640". A name may hold spaces, so
 * `@` and `#` are followed over a few words, up to a `/` that starts one of its own; what can be done is one word
 * (`/focus`), and a second `/` makes it a path.
 */
const SOUGHT = new RegExp(String.raw`(?:${WORD_START}(?:(@)(?!\s)((?:(?!\s\/(?:\S|$))[^@#\n]){0,60})|(#)((?:\p{L}(?:(?!\s\/(?:\S|$))[^@#\n]){0,60})?))|${PATH_START}(\/)([^\s/@]{0,60}))$`, 'gu')
const MOST_SPACES = 4

const LONGEST_SOUGHT = 64

/** Whether a place is in one of `ranges`, which are in order. */
const within = (ranges: readonly Span[], at: number) => ranges.some(({ from, to }) => from <= at && at < to)

/** A link of the text's own, its words and its address: a name in it is that link's. */
const LINK = /\[(?:\\.|\n(?!\s*\n)|[^\\[\]\n]|\[(?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]]){0,200}\]){0,1000}\]){0,1000}\](?:\((?:\\.|[^\\()\n]|\([^()\n]*\)){0,2000}\)|\[[^\]\n]{0,1000}\])/gu

/** What a line reader finds in a draft's text, each reference in it one word: its name is no Markdown of the text's. */
interface Reading {
  readonly links: readonly Span[]
  /** Where each line starts, and what it is: in a fence, set in by four spaces or a tab, or words. */
  readonly lines: readonly number[]
  readonly kinds: readonly ('fenced' | 'set in' | '')[]
  /** Where code between backticks opens, and where each is closed: by as many again, or by the end of its line. */
  readonly opens: readonly number[]
  readonly closes: readonly number[]
}

/** What each draft's text is, read once: a paste asks for every name. */
const readings = new WeakMap<Draft, Reading>()

const QUOTE = / {0,3}> ?/y
const OPENS = /^ {0,3}(`{3,}(?!.*`)|~{3,})/
const CLOSES = /^ {0,3}(`+|~+)[ \t]*$/

/** A line without the marks of the quotations it is in, `most` of them, and how many it had. */
function unquoted(line: string, most = Infinity): { readonly rest: string; readonly depth: number } {
  let [from, depth] = [0, 0]
  for (QUOTE.lastIndex = 0; depth < most && QUOTE.test(line); depth++) from = QUOTE.lastIndex
  QUOTE.lastIndex = 0
  return { rest: line.slice(from), depth }
}

function readingOf(draft: Draft): Reading {
  let read = readings.get(draft)
  if (read) return read
  let from = 0
  const text = draft.references.map(({ at, end }) => {
    const before = draft.text.slice(from, at)
    from = end
    return before + 'x'.repeat(end - at)
  }).join('') + draft.text.slice(from)
  const lines: number[] = []
  const kinds: Reading['kinds'][number][] = []
  const opens: number[] = []
  const closes: number[] = []
  // A fence is closed by a line of its own mark, as long or longer, or where the quotation it opened in ends, as CommonMark has it.
  let fence: { readonly mark: string; readonly depth: number } | undefined
  let at = 0
  for (const line of text.split('\n')) {
    lines.push(at)
    // As many backticks as opened it close it, so others are in it; one behind a `\` opens nothing.
    let ticks = 0
    for (const { 0: { length }, index } of line.matchAll(/`+/g)) {
      const behind = !ticks && escaped(line, index) ? 1 : 0
      if (length === ticks) closes.push(at + index + length)
      else if (!ticks && length > behind) opens.push(at + index + behind)
      ticks = length === ticks ? 0 : ticks || length - behind
    }
    at += line.length + 1
    if (ticks) closes.push(at)
    if (fence) {
      // Only the quotation it stands in is not its own: a `>` more is a line of it.
      const { rest, depth } = unquoted(line, fence.depth)
      if (depth === fence.depth) {
        const close = CLOSES.exec(rest)?.[1]
        if (close && close[0] === fence.mark[0] && close.length >= fence.mark.length) fence = undefined
        kinds.push('fenced')
        continue
      }
      fence = undefined
    }
    const { rest, depth } = unquoted(line)
    const open = OPENS.exec(rest)?.[1]
    if (open) fence = { mark: open, depth }
    kinds.push(open ? 'fenced' : /^(?: {0,3}\t| {4})/.test(rest) ? 'set in' : '')
  }
  read = { links: Array.from(text.matchAll(LINK), ({ 0: { length }, index }) => ({ from: index + 1, to: index + length })), lines, kinds, opens, closes }
  readings.set(draft, read)
  return read
}

/** Whether the place `at` is in the words of a link of the text's own: a name there is that link's. */
const inLink = (draft: Draft, at: number) => within(readingOf(draft).links, at)

/**
 * Whether code is open at `at`, where a sign is only a sign: in a fence, or between backticks on its line, closed or not yet;
 * with `setIn`, in a line set in by four spaces or a tab too, as a pasted log is. The list asks without it, as people set in
 * lines they write, and a name nobody chose asks with it. A line reader, not Markdown's: where nesting makes it wrong, all
 * it costs is a list that opens or stays shut, or a name that stays words. What is already a reference stays one in code.
 */
function inCode(draft: Draft, at: number, setIn: boolean): boolean {
  const { lines, kinds, opens, closes } = readingOf(draft)
  const kind = kinds[countBelow(lines, at + 1) - 1]
  return kind === 'fenced' || (setIn && kind === 'set in') || at < (closes[countBelow(opens, at) - 1] ?? 0)
}

/** How many of `places`, in order, are before `at`. */
function countBelow(places: readonly number[], at: number): number {
  let [low, high] = [0, places.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (places[middle]! < at) low = middle + 1
    else high = middle
  }
  return low
}

const NAME_GOES_ON = /^[\p{L}\p{N}_-]/u
/** Whether the name that ends at `end` is the start of an address: "cc:@sam.cn" is nobody called Sam. A full stop alone is the sentence's. */
const inAddress = (text: string, end: number) => /^\.[\p{L}\p{N}]/u.test(text.slice(end, end + 3))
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
  if (!startsWord(text, at)) return null
  const { names, lengths } = bookOf(everyone)
  for (const length of lengths) {
    const end = at + 1 + length
    const who = names.get(text.slice(at + 1, end).toLowerCase())?.filter(({ name }) => name.length === length)
    if (!who?.length || NAME_GOES_ON.test(text.slice(end, end + 2)) || inAddress(text, end) || references.some(reference => reference.at < end && reference.end > at)) continue
    if (who.length > 1) return null
    const found = { ...who[0]!, name: text.slice(at + 1, end), at, end, named: true as const }
    return canWrite(found) && !inLink(draft, at) && !inCode(draft, at, true) ? found : null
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

/** What an edit left, with `found` as references too, where they can stand: a `\` before one makes it words. */
export const withNames = (edit: Edited, found: readonly Standing[]): Edited =>
  found.length ? settled({ ...edit, draft: withReferences(edit.draft, found) }) : edit

const withReferences = ({ text, references }: Draft, found: readonly Standing[]): Draft => ({ text, references: inOrder([...references, ...found]) })

/** What is being typed after a sign, with the caret at `caret`; null when it is after none. `was` is what was, before the caret moved or another letter. */
export function soughtAt(draft: Draft, caret: number, was?: Sought): Sought | null {
  const { text, references } = draft
  if (references.some(({ at, end }) => at < caret && caret < end)) return null
  // A reference is finished: its own sign seeks nothing, and a sign before it isn't followed across it.
  const from = references.reduce((last, { end }) => (end <= caret ? end : last), 0)
  // Found from where it can begin, with all before it to say whether a word starts there.
  SOUGHT.lastIndex = Math.max(from, caret - LONGEST_SOUGHT)
  const [, ...found] = SOUGHT.exec(text.slice(0, caret)) ?? []
  const [sign, words] = found.filter(part => part !== undefined)
  if (words === undefined || words.split(/\s/u).length > MOST_SPACES + 1) return null
  const at = caret - words.length - 1
  if (inCode(draft, at, false) || inCode(draft, caret, false)) return null
  const rest = text.length - caret
  return { sign: sign as ReferenceSign, words, at, end: caret, rest: was?.at === at && was.sign === sign ? Math.min(was.rest, rest) : rest }
}

/** A part of a draft, with the references that stand whole in it. */
export const partOf = ({ text, references }: Draft, { from, to }: Span): Draft => ({
  text: text.slice(from, to),
  references: references.filter(({ at, end }) => at >= from && end <= to).map(reference => ({ ...reference, at: reference.at - from, end: reference.end - from })),
})
