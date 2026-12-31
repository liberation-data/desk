/**
 * TYPING A NAME FINDS IT, in a list a person moves through with the keys (PopUpButton, IconView, a menu): letters typed
 * within `TYPED_MS` of each other build one search, found from the row the keys are on, so a word narrows to it;
 * the same letter again, however fast, moves on to the next row it starts, wrapping, as a macOS menu or a native
 * select does (desk#474). A row that can't be chosen is `null`, and passed over.
 */
export interface Typed {
  readonly text: string
  readonly at: number
}

/** How long after a letter the next one still adds to the search. */
export const TYPED_MS = 800

export const NOTHING_TYPED: Typed = { text: '', at: 0 }

/**
 * Where [key], typed at [now] after [typed], takes the keys from row [from] (-1 for none) of [labels]: the row's
 * index, or -1 when no row starts with what was typed; and what has been typed, to hand back next time.
 */
export function typeahead(labels: readonly (string | null)[], from: number, typed: Typed, key: string, now: number): { index: number; typed: Typed } {
  const letter = key.toLowerCase()
  const text = (now - typed.at < TYPED_MS ? typed.text : '') + letter
  // One letter, or one letter again and again: the next row it starts. A word: the first from here that it starts.
  // Whole letters are compared, not code units: İ's lower case is two.
  const cycling = text.replaceAll(letter, '') === ''
  const search = cycling ? letter : text
  const start = cycling ? from + 1 : Math.max(from, 0)
  for (let i = 0; i < labels.length; i++) {
    const index = (start + i) % labels.length
    if (labels[index]?.toLowerCase().startsWith(search)) return { index, typed: { text, at: now } }
  }
  return { index: -1, typed: { text, at: now } }
}
