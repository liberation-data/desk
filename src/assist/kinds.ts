import type { AssistFormat, AssistKind, AssistValue } from '../core/assist.js'

/*
 * What a field may be, shared by the page reader and the host's check, without the page reader's weight.
 */

/** Every kind of field, and every format a text field may have: the host checks a listing against the same lists. */
export const ASSIST_KINDS: readonly AssistKind[] = ['text', 'search', 'number', 'range', 'toggle', 'choice']
export const ASSIST_FORMATS: readonly AssistFormat[] = ['email', 'url', 'tel', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'multiline']

/** Whether `value` is one a field of this kind could hold, by its type alone: what a set must be, and a shared value too. */
export function fitsAssistKind(kind: AssistKind, value: AssistValue, multiple: boolean): boolean {
  if (kind === 'toggle') return typeof value === 'boolean'
  if (kind === 'number' || kind === 'range') return typeof value === 'number'
  if (kind === 'choice') return multiple ? Array.isArray(value) : typeof value === 'string'
  return typeof value === 'string'
}
