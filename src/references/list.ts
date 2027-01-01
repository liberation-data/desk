import type { Reference, Sought } from './text.js'

/*
 * The list of what the typed words may name, as one state that says what it is. Nothing else holds a part of it: the
 * field draws what is here, and tells it what happened.
 *
 *   closed      nothing is being named
 *   looking     words were typed and no answer to them has come. The last answer's choices are still shown, so the list
 *               doesn't blink at every letter, but none of them can be taken: they answer other words
 *   answered    the choices for the words typed. More may be on their way
 *   put away    the person closed it (Escape), or went on writing past a name nothing has. It stays away from that sign,
 *               unless they go back on the words nothing had
 */

/** One thing the list offers. */
export interface ReferenceChoice {
  /** Tells it from the others in the list, and finds it again in the next answer. */
  readonly id: string
  readonly name: string
  /** What it is, at the end of its row: "Task", "Person", "Command". */
  readonly kind?: string
  /** A second line, for telling it from one with the same name. */
  readonly detail?: string
  /**
   * What choosing it puts in the text: a reference, or plain words (`/focus`). Words that end in `:` are a part of a path,
   * `#memory:`, and the list goes on with what is in it.
   */
  readonly insert: Reference | string
}

export interface ReferenceAnswer {
  readonly choices: readonly ReferenceChoice[]
  /** Where the choices are from, said over them: `['Memories', 'Data']` for `#memory:data:`. */
  readonly within?: readonly string[]
  /** Said under the choices: why there are none, or what else to type. */
  readonly note?: string
  /** Another answer to the same words is on its way. */
  readonly more?: boolean
}

export type ListState =
  | { readonly is: 'closed' }
  | { readonly is: 'looking'; readonly sought: Sought; readonly choices: readonly ReferenceChoice[] }
  | { readonly is: 'answered'; readonly sought: Sought; readonly answer: ReferenceAnswer; readonly active: number; readonly moved: boolean }
  | { readonly is: 'put away'; readonly at: number; readonly none?: string }

export type ListEvent =
  /** The text changed, or the caret moved within the words: what they seek now, if anything. */
  | { readonly on: 'typed'; readonly sought: Sought | null }
  | { readonly on: 'answer'; readonly answer: ReferenceAnswer }
  /** An arrow: to the next choice, or the one before. */
  | { readonly on: 'step'; readonly by: 1 | -1 }
  /** Escape. */
  | { readonly on: 'dismiss' }
  /** The focus or the caret went elsewhere, or a choice was taken. */
  | { readonly on: 'leave' }

export const CLOSED: ListState = { is: 'closed' }

export function next(state: ListState, event: ListEvent): ListState {
  switch (event.on) {
    case 'typed':
      return event.sought ? typed(state, event.sought) : CLOSED
    case 'answer':
      return state.is === 'looking' || state.is === 'answered' ? answered(state, event.answer) : state
    case 'step': {
      if (state.is !== 'answered' || !state.answer.choices.length) return state
      const count = state.answer.choices.length
      return { ...state, active: (state.active + event.by + count) % count, moved: true }
    }
    case 'dismiss':
      return state.is === 'looking' || state.is === 'answered' ? { is: 'put away', at: state.sought.at } : state
    case 'leave':
      return CLOSED
  }
}

function typed(state: ListState, sought: Sought): ListState {
  if (state.is === 'put away') return state.at === sought.at && sought.words.startsWith(state.none ?? '') ? state : { is: 'looking', sought, choices: [] }
  if (state.is === 'closed') return { is: 'looking', sought, choices: [] }
  const { at, sign, words } = state.sought
  if (at === sought.at && sign === sought.sign && words === sought.words) return { ...state, sought }
  return { is: 'looking', sought, choices: sign === sought.sign ? shownIn(state) : [] }
}

function answered(state: ListState & { sought: Sought }, answer: ReferenceAnswer): ListState {
  const { sought } = state
  // Nothing has this name and the words go on: it is a sentence, and the list has no more part in it. Not where the
  // answer says something, such as why there are none.
  if (!answer.choices.length && !answer.more && !answer.note && /\s/u.test(sought.words)) return { is: 'put away', at: sought.at, none: sought.words }
  // The one the person moved to stays theirs as more arrive. Untouched, the first is.
  const was = state.is === 'answered' && state.moved ? state.answer.choices[state.active]?.id : undefined
  const active = was === undefined ? -1 : answer.choices.findIndex(({ id }) => id === was)
  return { is: 'answered', sought, answer, active: Math.max(active, 0), moved: active >= 0 }
}

/** The choices drawn now. */
export const shownIn = (state: ListState): readonly ReferenceChoice[] =>
  state.is === 'answered' ? state.answer.choices : state.is === 'looking' ? state.choices : []

/** The choice the keyboard is on. None while the words shown are another answer's. */
export const activeIn = (state: ListState): ReferenceChoice | undefined =>
  state.is === 'answered' ? state.answer.choices[state.active] : undefined

/**
 * Whose Return or Tab is: `take` the choice it is on; `wait`, as what the words name isn't known yet, and to send them or
 * take a row would be to guess; or `pass`, the field's own, as there is nothing to choose or it is typed in full already.
 * Tab takes a choice, and never waits for one: it goes on to the next field.
 */
export function returnIn(state: ListState, key: 'Enter' | 'Tab'): 'take' | 'wait' | 'pass' {
  if (state.is === 'closed' || state.is === 'put away') return 'pass'
  const choice = activeIn(state)
  if (state.is === 'looking' || !choice) return key === 'Enter' && (state.is === 'looking' || state.answer.more) ? 'wait' : 'pass'
  return typeof choice.insert === 'string' && choice.insert.trim() === state.sought.sign + state.sought.words ? 'pass' : 'take'
}
