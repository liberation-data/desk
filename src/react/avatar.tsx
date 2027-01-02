import { useCallback, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

/*
 * WHO, AT A GLANCE (desk#614): a person's circle or an agent's rounded square, with their initials, the app's own mark,
 * or a picture. A picture of someone, never a control: put it in a Button or a row for something to press.
 *
 * NAMED BY THE NAME. It is an image named by `name`, and what is drawn in it (the initials, the app's mark, the picture)
 * is hidden from the reader, which would only spell the letters out. Where the name is written beside it (a row, a
 * suggestion), `decorative` hides it altogether, so the name isn't read twice.
 *
 * THE FILL. A tone asked for (neutral, the accent, ok, bad), or else one of eight hues chosen by a stable hash of the
 * seed (the name unless given), so two people called Alex with different ids differ. Each holds its initials at 4.5:1,
 * light and dark. An app's own colours (`background`, `foreground`) come first: their contrast is the app's to keep.
 * State ("needs you", "working") is never the avatar's tone alone: colour alone says nothing (HIG.md §2).
 *
 * THE PICTURE. The initials (or the app's `children`) show until it loads, and for good if it fails, so there is never
 * a broken image; a new `src` starts again. Once loaded it covers `children` too.
 */

export type AvatarKind = 'person' | 'agent'
export type AvatarTone = 'neutral' | 'accent' | 'ok' | 'bad'
export type AvatarSize = 'small' | 'regular' | 'large'

export interface AvatarProps {
  /** Who: the avatar's accessible name, and where its initials come from ("Alex Rivera" gives "AR"). */
  readonly name: string
  /** A person is a circle, an agent a rounded square. Default `person`. */
  readonly kind?: AvatarKind
  /** A picture's URL (a data: URL too); empty is none. The initials, or `children`, show until it loads, and if it fails. */
  readonly src?: string
  /** The fill, by meaning. Unset, one of eight hues chosen by `seed`. */
  readonly tone?: AvatarTone
  /** What chooses the hue when no tone is given: the person's id, so two of one name differ. Default `name`. */
  readonly seed?: string
  /** The app's own fill, any CSS colour, over the tone and the hue. The initials' contrast on it is then the app's. */
  readonly background?: string
  /** The app's own colour for the initials or its mark, any CSS colour. */
  readonly foreground?: string
  /** 24, 32 or 44 px at the default text size, times the text size. Default `regular`; `small` fits TokenField's suggestions. */
  readonly size?: AvatarSize
  /** The name is written beside it (a row, a suggestion): hidden from assistive technology. */
  readonly decorative?: boolean
  /** The app's own mark or letters, in place of the initials: drawn in the shape at the initials' size, never read, so nothing focusable. */
  readonly children?: ReactNode
  readonly className?: string
}

/** How many hues the seed chooses from: `--desk-avatar-1` … `--desk-avatar-8`. */
const HUES = 8

const EMAIL = /^([^\s@]*)@[^\s@]+$/
/** A part in brackets, round, square or curly, full-width too: a note on the name ("Sam (ops)"), not a part of it. */
const BRACKETED = /\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|（[^）]*）|［[^］]*］|｛[^｝]*｝/g
/** A letter and the marks that combine with it: one letter as it is drawn. */
const WORD = /\p{L}[\p{L}\p{M}]*/gu
const LETTER = /^\p{L}\p{M}*/u
/** Scripts whose names are not spelled in initials: one character stands for the name. */
const ONE_CHARACTER = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
/** Scripts whose letters join their neighbours: two initials side by side would be drawn as one joined word. */
const JOINING = /^[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u
/** Drawn between two letters of a joining script, it keeps them apart as two letters, each in its own form. */
const ZWNJ = '\u200c'

/**
 * Upper case, unless that makes one letter two (ß to SS), which would read as two initials. In no locale, so a server and
 * a browser in different ones (Turkish: i to İ) draw the same initials.
 */
function upper(letter: string): string {
  const up = letter.toUpperCase()
  return [...up].length === [...letter].length ? up : letter
}

/** The initials as one or two letters, each with its combining marks. */
function initialLetters(name: string): readonly string[] {
  const trimmed = name.trim()
  const text = EMAIL.exec(trimmed)?.[1] ?? trimmed
  // What is in brackets is skipped, unless nothing else is left: then it is the name ("(ops)" gives "O").
  const words = text.replace(BRACKETED, ' ').match(WORD) ?? text.match(WORD) ?? []
  if (words.length === 0) return ['?']
  const first = LETTER.exec(words[0]!)![0]
  if (ONE_CHARACTER.test(first)) return [first]
  const second = words[1] === undefined ? '' : LETTER.exec(words[1])![0]
  return second && !ONE_CHARACTER.test(second) ? [upper(first), upper(second)] : [upper(first)]
}

/**
 * A name's initials: the first letter of each of its first two words, split on anything that isn't a letter, upper-cased.
 * What is in brackets is skipped ("Sam (ops)" gives "S"), unless nothing else is left. One word gives one letter; an
 * address is read by its part before the @ ("alex.rivera@example.org" gives "AR"); a Chinese, Japanese or Korean name
 * gives its first character. Never empty: "?" where no letter is left. The letters alone: `Avatar` draws two of a joining
 * script (Arabic) with a zero-width non-joiner between them, so they aren't drawn as one joined word.
 */
export function avatarInitials(name: string): string {
  return initialLetters(name).join('')
}

/** The initials as drawn: two letters of a joining script kept apart. */
function drawnInitials(name: string): string {
  const letters = initialLetters(name)
  return letters.length === 2 && JOINING.test(letters[0]!) && JOINING.test(letters[1]!) ? letters.join(ZWNJ) : letters.join('')
}

/**
 * One of the eight hues, 1 to 8, from a 32-bit FNV-1a hash of the seed's UTF-16 code units, mixed (MurmurHash3's
 * finish) so every bit of the seed counts: the same seed, the same hue, anywhere and in every version of Desk
 * (test/react/avatar.test.tsx pins some).
 */
export function avatarHue(seed: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16
  return ((hash >>> 0) % HUES) + 1
}

type Loading = { readonly src: string; readonly state: 'loading' | 'loaded' | 'failed' }

/** A person's circle or an agent's rounded square: their initials, the app's own mark, or a picture. */
export function Avatar({
  name,
  kind = 'person',
  src: given,
  tone,
  seed,
  background,
  foreground,
  size = 'regular',
  decorative = false,
  children,
  className,
}: AvatarProps) {
  // An empty src is no picture (a contact with no photo): an img with it would fetch the page again.
  const src = given || undefined
  const [picture, setPicture] = useState<Loading | null>(null)
  // A new src starts again: what was known was about the old one, and is forgotten, so one that comes back is tried again.
  if (picture !== null && picture.src !== src) setPicture(null)
  const state = src !== undefined && picture?.src === src ? picture.state : 'loading'
  const settle = useCallback((of: string, next: Loading['state']) => setPicture({ src: of, state: next }), [])
  // A picture that loaded or failed before React watched it (hydrated from the server's page) fires no event for it:
  // complete, it has a width if it loaded.
  const watch = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && src !== undefined && img.complete) settle(src, img.naturalWidth > 0 ? 'loaded' : 'failed')
    },
    [src, settle],
  )

  const colours: Record<string, string> = {}
  if (background !== undefined) colours['--desk-avatar-background'] = background
  if (foreground !== undefined) colours['--desk-avatar-foreground'] = foreground

  return (
    <span
      className={['desk-avatar', className].filter(Boolean).join(' ')}
      data-kind={kind}
      data-size={size}
      data-tone={tone}
      data-hue={tone === undefined ? avatarHue(seed ?? name) : undefined}
      style={Object.keys(colours).length ? (colours as CSSProperties) : undefined}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
    >
      <span className="desk-avatar-initials" aria-hidden="true" dir="auto">
        {children ?? drawnInitials(name)}
      </span>
      {src !== undefined && state !== 'failed' && (
        <img
          key={src}
          ref={watch}
          className="desk-avatar-picture"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          data-loaded={state === 'loaded' || undefined}
          onLoad={() => settle(src, 'loaded')}
          onError={() => settle(src, 'failed')}
        />
      )}
    </span>
  )
}
