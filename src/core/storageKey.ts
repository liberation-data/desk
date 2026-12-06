/**
 * Every key Desk keeps an app's own remembered state under: `desk.<kind>.<name>`, or with the desk's
 * `storageScope`, `desk.<scope>.<kind>.<name>`. Apps sharing an origin share localStorage, so a split called
 * `main` in one would otherwise open at the other's size. Built in one place, so no key forgets the scope.
 * A person's own choices (scheme, look, text size, theme) are theirs across the origin, and stay unscoped.
 */
export const deskStorageKey = (scope: string | undefined, kind: string, name: string): string => `desk.${scope ? `${scope}.` : ''}${kind}.${name}`
