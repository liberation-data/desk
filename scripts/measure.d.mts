/** JavaScript without its comments, otherwise as written. */
export function stripJs(code: string, filename?: string): string
/** CSS without its comments, whitespace outside strings as single spaces, strings and unquoted url()s left alone. */
export function stripCss(css: string): string
/** The gzipped size in KiB of these sources, each stripped of comments by its kind. */
export function measure(sources: readonly { readonly name: string; readonly code: string }[]): number
/** Hard caps in KiB gzipped that no budget may pass (#550). */
export const CAPS: Readonly<Record<string, number>>
/** Each entry's line, and what fails: over its budget, over its cap whatever its budget, a budget above its cap, or a cap with no budget. */
export function checkSizes(
  measured: Readonly<Record<string, number>>,
  budgets: Readonly<Record<string, number>>,
  caps?: Readonly<Record<string, number>>,
): { lines: string[]; errors: string[] }
