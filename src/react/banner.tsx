import { Fragment, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { deskIcon } from './icons.js'
import { SpinnerRing } from './progress.js'

/*
 * A STATUS THAT STAYS WHERE IT APPLIES (desk#615).
 *
 * "Last read at 9:12. Trying again", above a list whose readings may be old. A toast would go away while the list is
 * still old, a lamp (`Led`) says it in colour alone, and a chip is something chosen: this is a line in the content,
 * beside what it qualifies, for as long as it is true.
 *
 * ITS WORDS ARE A LIVE REGION THAT STAYS. A screen reader reads a live region's changes, not what it held when it
 * arrived, so the region is one element for the banner's life, and a change of its words (or its tone) is read out.
 * It is a `status` in every tone, polite for info and warn and assertive for bad: a role changed in place is a new
 * element to a screen reader (ARIA asks authors never to do it), and the words that came with it may go unread, where
 * `aria-live` is a property, made to change. The mark, the spinner and the action are outside the region: a change
 * reads the news, not "Try again" each time.
 *
 * IT IS READ WHEN IT ARRIVES, TOO. A banner usually comes as its news becomes true (`{stale && <Banner …>}`), holding
 * its words from the start, which a live region alone would never read. So a moment after it is in the page (time for
 * the region to be known to a screen reader) it puts the same words in again, a change the region reads. The first
 * render, on the server too, holds the words: nothing differs to hydrate, and the page says it without script.
 *
 * THE TONE IS NEVER COLOUR ALONE (HIG.md §2). Info wears Desk's info icon; warn and bad the "!" a failed task wears
 * (Desk has no warning icon, and §2 Icons asks for none to be invented): warn in a ring, bad on a filled disc, so the
 * two differ in shape too. The words say what is wrong and what to do.
 */

/** What a banner says: something to know, something that may be out of date or needs attention, or something broken. */
export type BannerTone = 'info' | 'warn' | 'bad'

export interface BannerProps {
  /** Info unless asked: `warn` for what may be old or needs attention, `bad` for what has failed. Default `info`. */
  readonly tone?: BannerTone
  /**
   * Shows the spinner's ring after the words, while something is being done about it ("Trying again"). The words say
   * what; the ring is not read.
   */
  readonly busy?: boolean
  /** One button, usually `<Button size="small">Try again</Button>`: what the person can do about it (HIG.md §7). */
  readonly action?: ReactNode
  /** What is true, and what to do or what is being done: "Last read at 9:12. Trying again". */
  readonly children: ReactNode
  readonly className?: string
}

const INFO = deskIcon('info')

/** How long after it arrives a banner puts its words in again: long enough for the live region to be known. */
const ARRIVAL_MS = 150

/** A status line in the content, beside what it qualifies, for as long as it is true. */
export function Banner({ tone = 'info', busy = false, action, children, className }: BannerProps) {
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArrived(true), ARRIVAL_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div className={['desk-banner', className].filter(Boolean).join(' ')} data-tone={tone}>
      {/* The mark and the words together, so the mark sits on their first line however many they wrap to. */}
      <div className="desk-banner-body">
        <span className="desk-banner-mark" aria-hidden="true">
          {tone === 'info' ? INFO : '!'}
        </span>
        <div className="desk-banner-message" role="status" aria-live={tone === 'bad' ? 'assertive' : 'polite'}>
          {/* Keyed, so the words are put in again as it arrives, and read. */}
          <Fragment key={arrived ? 'arrived' : 'arriving'}>{children}</Fragment>
        </div>
      </div>
      {busy && <SpinnerRing size="regular" />}
      {action && <div className="desk-banner-action">{action}</div>}
    </div>
  )
}
