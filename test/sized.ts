/** A payload taking `bytes` as JSON: a string, with its two quotes. */
export const sized = (bytes: number) => 'x'.repeat(bytes - 2)
