export const DESK: string
export const SECTIONS: readonly string[]
/** A package.json's text with Desk pinned at the version in each section that pins it; null when nothing would change. */
export function bumpManifest(text: string, version: string): string | null
/** A package-lock.json's text with Desk at the published version, its package at `dir` pinned as `manifest` says. */
export function bumpLock(text: string, dir: string, manifest: Record<string, unknown>, published: Record<string, unknown>): string
/** A JWT for the app's own endpoints, signed with its private key. */
export function appJwt(appId: string | number, privateKey: string, now?: number): string
/** The branch of the one rolling bump pull request in each repository. */
export const BRANCH: string
/** The label a sweep puts on a bump pull request whose checks failed. */
export const FAILED_LABEL: string
