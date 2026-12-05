/** JavaScript without its comments, otherwise as written. */
export function stripJs(code: string, filename?: string): string
/** CSS without its comments, whitespace outside strings as single spaces, strings and unquoted url()s left alone. */
export function stripCss(css: string): string
/** The gzipped size in KiB of these sources, each stripped of comments by its kind. */
export function measure(sources: readonly { readonly name: string; readonly code: string }[]): number
