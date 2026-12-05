/*
 * The pieces of Node tests use: reading a stylesheet's text, since Vitest hands a test an empty
 * string for any CSS it imports, `?raw` included; and listing a folder's sources, for a test about
 * what they import. Declared here rather than installing Node's types,
 * which would let a test reach the rest of Node without anyone deciding it should.
 */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readdirSync(path: string, options: { recursive: true }): string[]
}
