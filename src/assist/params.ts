import { MAX_ASSIST_NAME, MAX_ASSIST_OPTIONS, MAX_ASSIST_PARAMS, MAX_ASSIST_RESULT, MAX_ASSIST_VALUE } from '../core/assist.js'
import type { AssistArgs, AssistParam, AssistParamSpec, AssistQueryInfo, AssistRefusal } from '../core/assist.js'
import { isAssistParamName, isAssistQueryName, isFiniteNumber, isRecord, isText } from '../core/hosted.js'

/*
 * What a query and its arguments may be (desk#371), shared by the app's runner (query.ts) and the host's check
 * (host/assist.ts), without the runner's weight: the host checks what an app lists, and the arguments it sends, by
 * the same rules the app checks them by again before `run`.
 */

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

/** ISO 8601 weeks, days, hours, minutes and seconds (`P1W`, `P7D`, `PT1H30M`, `PT0.5S`): never years or months, which have no fixed length. */
const DURATION = /^P(?!$)(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?=\d)(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i
const UNITS = [604_800, 86_400, 3600, 60, 1]

/** A duration as seconds: ISO 8601 (`PT1H`, `P7D`; no years or months) or a number of seconds, at least 0; null for neither. */
export function parseAssistDuration(value: unknown): number | null {
  if (typeof value === 'number') return isFiniteNumber(value) && value >= 0 ? value : null
  const parts = typeof value === 'string' && value.length <= 64 ? DURATION.exec(value) : null
  if (!parts) return null
  const seconds = UNITS.reduce((sum, unit, i) => sum + Number(parts[i + 1] ?? 0) * unit, 0)
  return Number.isFinite(seconds) ? seconds : null
}

/** How many bytes `json` takes as UTF-8: what a result's size is counted in, on both sides. */
export const utf8Bytes = (json: string): number => new TextEncoder().encode(json).length

/**
 * A copy of `raw` as a param, holding only what a param may, or null when it isn't one: what the host checks an app's
 * listing by. Its bounds must be of their kind (a number's `min` no more than its `max`); `required` and `integer`
 * count only as `true`.
 */
export function checkAssistParam(raw: unknown): AssistParam | null {
  if (!isRecord(raw)) return null
  const required = raw.required === true ? { required: true as const } : {}
  const { min, max } = raw
  switch (raw.kind) {
    case 'string':
      if (max !== undefined && !(isCount(max) && max <= MAX_ASSIST_VALUE)) return null
      return { kind: 'string', ...(max !== undefined ? { max } : {}), ...required }
    case 'number':
      if ((min !== undefined && !isFiniteNumber(min)) || (max !== undefined && !isFiniteNumber(max)) || (isFiniteNumber(min) && isFiniteNumber(max) && min > max)) return null
      return { kind: 'number', ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(raw.integer === true ? { integer: true as const } : {}), ...required }
    case 'boolean':
      return { kind: 'boolean', ...required }
    case 'duration':
      if (max !== undefined && !(isFiniteNumber(max) && max >= 0)) return null
      return { kind: 'duration', ...(max !== undefined ? { max } : {}), ...required }
    case 'choice': {
      const options = raw.options
      if (!Array.isArray(options) || options.length < 1 || options.length > MAX_ASSIST_OPTIONS) return null
      if (!options.every(o => isText(o, MAX_ASSIST_NAME)) || new Set(options).size !== options.length) return null
      return { kind: 'choice', options: [...(options as string[])], ...required }
    }
    default:
      return null
  }
}

/** A param as the app wrote it, as it is listed: a kind alone made a param, a duration's `max` made seconds. Null when it isn't one. */
export function normalizeAssistParam(spec: AssistParamSpec): AssistParam | null {
  if (typeof spec === 'string') return checkAssistParam({ kind: spec })
  if (!isRecord(spec)) return null
  if (spec.kind !== 'duration' || spec.max === undefined) return checkAssistParam(spec)
  const max = parseAssistDuration(spec.max)
  return max === null ? null : checkAssistParam({ ...spec, max })
}

/**
 * A copy of `raw` as a listed query, or null when it isn't one: its name a token, its description one plain line,
 * at most `MAX_ASSIST_PARAMS` params each named as a param and each one (`checkAssistParam`), its `maxBytes` within
 * `MAX_ASSIST_RESULT`. A query with any part that fails is dropped whole: half its params would ask the wrong question.
 */
export function checkAssistQueryInfo(raw: unknown): AssistQueryInfo | null {
  if (!isRecord(raw) || !isAssistQueryName(raw.name) || !isText(raw.description, MAX_ASSIST_NAME)) return null
  const given = raw.params ?? {}
  if (!isRecord(given) || Array.isArray(given)) return null
  const entries = Object.entries(given)
  if (entries.length > MAX_ASSIST_PARAMS) return null
  const params: Record<string, AssistParam> = {}
  for (const [key, value] of entries) {
    const param = isAssistParamName(key) ? checkAssistParam(value) : null
    if (!param) return null
    params[key] = param
  }
  const maxBytes = raw.maxBytes
  if (maxBytes !== undefined && !(isCount(maxBytes) && maxBytes <= MAX_ASSIST_RESULT)) return null
  return { name: raw.name, description: raw.description, params, ...(maxBytes !== undefined ? { maxBytes } : {}) }
}

/** Why arguments were refused: the refusal, and the param at fault when one is (an unknown one, by the name sent). */
export interface AssistArgsRefusal {
  readonly refusal: AssistRefusal
  readonly param?: string
}

/** One argument against its param: its checked value (a duration in seconds), or why not. */
function fitParam(param: AssistParam, value: unknown): AssistRefusal | { readonly value: string | number | boolean } {
  switch (param.kind) {
    case 'string':
      if (typeof value !== 'string') return 'not a valid value'
      return value.length > (param.max ?? MAX_ASSIST_VALUE) ? 'too long' : { value }
    case 'number':
      if (!isFiniteNumber(value) || (param.integer && !Number.isInteger(value))) return 'not a valid value'
      return (param.min !== undefined && value < param.min) || (param.max !== undefined && value > param.max) ? 'out of range' : { value }
    case 'boolean':
      return typeof value === 'boolean' ? { value } : 'not a valid value'
    case 'duration': {
      const seconds = parseAssistDuration(value)
      if (seconds === null) return 'not a valid value'
      return param.max !== undefined && seconds > param.max ? 'out of range' : { value: seconds }
    }
    case 'choice':
      if (typeof value !== 'string') return 'not a valid value'
      return param.options.includes(value) ? { value } : 'not an option'
  }
}

/**
 * Arguments checked against a query's params, both sides' rule: only declared params (an unknown one is `'not a
 * valid value'`), each of its kind (`'not a valid value'`), a string within its `max` (`'too long'`), a number or
 * duration within its bounds (`'out of range'`, an `integer` a whole number), a choice among its options (`'not an
 * option'`), and every `required` one there. An argument left `undefined` is left out. The copy has a duration in
 * seconds.
 */
export function checkAssistArgs(params: Readonly<Record<string, AssistParam>>, args: unknown): { readonly args: AssistArgs } | AssistArgsRefusal {
  if (!isRecord(args) || Array.isArray(args)) return { refusal: 'not a valid value' }
  const checked: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue
    const param = Object.hasOwn(params, key) ? params[key] : undefined
    // An unknown name is named back only when it is a name at all: it goes to the host as the app's word.
    if (!param) return { refusal: 'not a valid value', ...(isAssistParamName(key) ? { param: key } : {}) }
    const fit = fitParam(param, value)
    if (typeof fit === 'string') return { refusal: fit, param: key }
    checked[key] = fit.value
  }
  for (const [key, param] of Object.entries(params)) if (param.required && !Object.hasOwn(checked, key)) return { refusal: 'not a valid value', param: key }
  return { args: checked }
}
