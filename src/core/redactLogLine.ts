import { cutLogText } from './hostLogs.js'

/*
 * HIDING SECRETS IN A LOG LINE.
 *
 * A host's log can hold what the logged program wrote, keys and tokens among it. The host hides them before a line
 * crosses the bridge to an app (hostLogs.ts), with this: the one list, so every host hides the same things.
 * `hostLogs`, on the app's side, never calls it: by then the line has crossed.
 *
 * Each pattern keeps what names the secret and hides the rest: `hf_[hidden]`, `Bearer [hidden]`, `HF_TOKEN=[hidden]`.
 * So a line still says what was there, and `[hidden]` finds every place something was. Every pattern runs in time
 * linear in the line: no quantifier inside another, and a token starts only where the one before it can't continue.
 */

const HIDDEN = '[hidden]'

/** A name ending in KEY, TOKEN, SECRET or PASSWORD as a whole part: `API_KEY`, `x-fornax-studio-secret`, `token`, not `MONKEY` or `tokens`. */
const NAME = '(?:key|token|secret|password)'
/** A named value, unquoted: up to a space, a quote, or what ends it in a URL's query, a list or JSON. */
const VALUE = `[^\\s"'&,;}]+`

/** Each keeps `$1` and hides the rest. Tokens first, so a name whose value is a token (`HF_TOKEN=hf_…`) hides it all. */
const PATTERNS: readonly RegExp[] = [
  /\b((?:Bearer|Basic)\s+)[\w.~+/=-]{8,}/gi,
  /\b(hf_)[A-Za-z0-9]{8,}/g,
  // OpenAI's and Anthropic's keys; `risk-free` and `sk-learn` stay.
  /(?<![\w-])(sk-(?:ant-)?)[\w-]{20,}/g,
  /\b(gh[opsur]_|github_pat_)\w{20,}/g,
  // A JWT: three base64url parts, the first a JSON object's.
  /(?<![\w-])(eyJ)[\w-]+\.[\w-]+\.[\w-]+/g,
  // An AWS access key id.
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/g,
  // A name in JSON, or a Python dict: `"api_key": "…"`. The value is the quoted string, spaces and all.
  new RegExp(`(?<![A-Za-z0-9])(${NAME}["'][ \\t]*:[ \\t]*["'])(?:\\\\.|[^"'\\\\])+`, 'gi'),
  // A header or YAML: `HF_TOKEN: …`, `x-fornax-studio-secret: …`, for a name of parts only, so `Missing key: …` stays.
  new RegExp(`(?<=[_.-])(${NAME}["']?[ \\t]*:[ \\t]*["']?)${VALUE}`, 'gi'),
  // `API_KEY=…`, `--password=…`, and a URL's query: `?token=…&`.
  new RegExp(`(?<![A-Za-z0-9])(${NAME}["']?[ \\t]*=[ \\t]*["']?)${VALUE}`, 'gi'),
]

/**
 * `text` with the secrets in it hidden, for a host to call on each line before it crosses the bridge. `known` are
 * secrets the host holds (its own token, a key the user entered): each is hidden wherever it appears, as `[hidden]`,
 * the longest first; those under 8 characters are left, as they would hide ordinary words. Then what looks like a
 * secret: `hf_…`, `sk-…` and `sk-ant-…`, GitHub's `ghp_…`, `gho_…` and `github_pat_…`, JWTs, AWS access key ids,
 * `Bearer` and `Basic` credentials, and the value of a name ending in KEY, TOKEN, SECRET or PASSWORD, as `NAME=…`, in
 * a URL's query and in JSON. Those keep their prefix: `hf_[hidden]`. Text past MAX_LOG_TEXT is cut first, as
 * `hostLogs` would. Pure: hiding a line twice is hiding it once.
 */
export function redactLogLine(text: string, known: readonly string[] = []): string {
  let out = cutLogText(text)
  const secrets = [...new Set(known)].filter(secret => typeof secret === 'string' && secret.length >= 8).sort((a, b) => b.length - a.length)
  if (secrets.length) out = out.replace(new RegExp(secrets.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), HIDDEN)
  for (const pattern of PATTERNS) out = out.replace(pattern, `$1${HIDDEN}`)
  return cutLogText(out)
}
