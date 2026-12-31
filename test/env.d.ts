/*
 * The pieces of Node tests use: reading a stylesheet's text, since Vitest hands a test an empty
 * string for any CSS it imports, `?raw` included; and listing a folder's sources, for a test about
 * what they import. Declared here rather than installing Node's types,
 * which would let a test reach the rest of Node without anyone deciding it should.
 */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readdirSync(path: string, options: { recursive: true }): string[]
  export function writeFileSync(path: string, text: string): void
  export function mkdtempSync(prefix: string): string
  export function mkdirSync(path: string, options: { recursive: true }): void
  export function chmodSync(path: string, mode: number): void
  export function rmSync(path: string, options: { recursive: true; force: true }): void
}

/*
 * And running a release script on a throwaway repository, with fake gh and npm put first on its PATH.
 */
declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { cwd: string; env: Record<string, string | undefined>; encoding: 'utf8'; stdio?: 'pipe' },
  ): string
}
declare module 'node:os' {
  export function tmpdir(): string
}
declare const process: { env: Record<string, string | undefined> }

/*
 * And a second HMAC implementation, Node's own, for the backend entry's tests to check Web Crypto's
 * against, with the bytes they compare.
 */
declare module 'node:crypto' {
  interface Hmac {
    update(text: string): Hmac
    digest(encoding: 'base64url'): string
  }
  export function createHmac(algorithm: 'sha256', key: Uint8Array): Hmac
  export function randomBytes(size: number): { toString(encoding: 'base64url'): string }

  /* And a key pair, for the release's bump script to sign its app's token with and its test to check it by. */
  interface KeyObject {
    export(options: { type: 'pkcs1'; format: 'pem' }): { toString(): string }
  }
  export function generateKeyPairSync(type: 'rsa', options: { modulusLength: number }): { privateKey: KeyObject; publicKey: KeyObject }
  interface Verify {
    update(text: string): Verify
    verify(key: KeyObject, signature: string, encoding: 'base64url'): boolean
  }
  export function createVerify(algorithm: 'RSA-SHA256'): Verify
}

declare class Buffer extends Uint8Array {
  static from(text: string, encoding?: 'base64url' | 'utf8'): Buffer
  static from(bytes: readonly number[]): Buffer
  static alloc(size: number, fill: number): Buffer
  toString(encoding?: 'base64url'): string
}
